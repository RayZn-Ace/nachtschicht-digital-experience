import { clientOrigin, DAY, dedupe, guard, hashKey, HOUR, isServiceCall, limited, MIN, origin, readJson, service, target, tooLarge } from "../_shared/costGuard.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { notifyBookingMail } from "../_shared/bookingMailNotify.ts";
import { loungePaymentMatches, ticketPaymentMatches } from "../_shared/paymentVerification.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const mollieApiKey = Deno.env.get("MOLLIE_API_KEY");
    if (!mollieApiKey) {
      return new Response("MOLLIE_API_KEY not configured", { status: 500 });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    // Mollie sends payment ID as form-encoded body
    const formData = await req.formData();
    const paymentId = formData.get("id") as string;

    if (!paymentId || !/^tr_[A-Za-z0-9]{4,40}$/.test(paymentId)) {
      return new Response("Missing payment id", { status: 400 });
    }

    // Kostenschutz vor dem Anbieterabruf: je Zahlung und insgesamt. 429 lässt Mollie den Aufruf später wiederholen;
    // bei Zählerstörung wird normal verarbeitet, damit keine bezahlte Bestellung liegen bleibt.
    const g = await guard(adminClient, "webhook_mollie", [
      target(paymentId, 40, 10 * MIN), service(3000, 10 * MIN), service(60000, DAY),
    ], { failOpen: true });
    if (!g.ok) return new Response("Too many requests", { status: 429, headers: { "Retry-After": String(g.retryAfter) } });

    // Fetch payment status from Mollie
    const mollieRes = await fetch(`https://api.mollie.com/v2/payments/${paymentId}`, {
      headers: { Authorization: `Bearer ${mollieApiKey}` },
    });

    if (!mollieRes.ok) {
      console.error("Failed to fetch Mollie payment:", await mollieRes.text());
      return new Response("Failed to fetch payment", { status: 500 });
    }

    const payment = await mollieRes.json();
    const paymentType = payment.metadata?.type || "ticket";

    // ─── LOUNGE BOOKING PAYMENTS ───
    if (paymentType === "lounge_booking") {
      const bookingId: string = payment.metadata?.booking_id;
      if (!bookingId) {
        console.error("No booking_id in lounge payment metadata");
        return new Response("OK", { status: 200 });
      }

      if (payment.status === "paid") {
        const { data: bk } = await adminClient.from("lounge_bookings")
          .select("id, booking_type").eq("id", bookingId).maybeSingle();
        if (!bk || !loungePaymentMatches(payment, bk.booking_type)) {
          console.error("RECONCILIATION: lounge payment does not match booking", { paymentId });
          return new Response("OK", { status: 200 });
        }
        const { data: changed, error: updateErr } = await adminClient
          .from("lounge_bookings")
          .update({ deposit_paid: true, status: "confirmed" })
          .eq("id", bookingId)
          .eq("status", "pending")
          .select("id");

        if (updateErr) {
          console.error("Failed to confirm lounge booking:", updateErr.code);
          return new Response("DB error", { status: 500 });
        }
        // Duplicate/late webhook: booking already settled → no second email/invoice.
        if (!changed?.length) {
          console.log("lounge webhook: no pending booking to confirm", { paymentId });
          return new Response("OK", { status: 200 });
        }

        // Fire-and-forget: send booking email + create invoice
        fetch(`${supabaseUrl}/functions/v1/send-booking-email`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceRoleKey}` },
          body: JSON.stringify({ booking_id: bookingId }),
        }).catch(console.error);

        fetch(`${supabaseUrl}/functions/v1/create-lounge-invoice`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceRoleKey}` },
          body: JSON.stringify({ booking_id: bookingId }),
        }).catch(console.error);

        console.log(`Lounge payment ${paymentId} confirmed for booking ${bookingId}`);
      } else if (payment.status === "failed" || payment.status === "canceled" || payment.status === "expired") {
        const { data: cancelledRows } = await adminClient
          .from("lounge_bookings")
          .update({ status: "cancelled" })
          .eq("id", bookingId)
          .eq("status", "pending")
          .select("id");

        // Zusätzliche Gastmail bei fehlgeschlagener Lounge-Zahlung ist nicht beauftragt: standardmäßig AUS.
        // Nur mit LOUNGE_PAYMENT_FAILED_MAIL=on aktiv (und erst nach Bereitstellung des passenden send-booking-email).
        // Only notify once: when this webhook call actually cancelled the booking
        if (Deno.env.get("LOUNGE_PAYMENT_FAILED_MAIL") === "on" && cancelledRows && cancelledRows.length > 0) {
          // Awaited, single attempt; failures are logged redacted (status/error class + booking id only).
          const mail = await notifyBookingMail(fetch, supabaseUrl, serviceRoleKey, { booking_id: bookingId, payment_failed: true });
          if (!mail.ok) console.error(`payment_failed mail not sent for booking ${bookingId}: ${mail.error}${mail.status ? ` (${mail.status})` : ""}`);
        }

        console.log(`Lounge payment ${paymentId} ${payment.status} – booking cancelled`);
      }

      return new Response("OK", { status: 200 });
    }

    // ─── TICKET PAYMENTS (existing logic) ───
    const ticketIds: string[] = payment.metadata?.ticket_ids || [];
    const discountCodeId: string | null = payment.metadata?.discount_code_id || null;

    if (ticketIds.length === 0) {
      console.error("No ticket_ids in payment metadata");
      return new Response("OK", { status: 200 });
    }

    if (payment.status === "paid") {
      if (ticketIds.length > 50) return new Response("OK", { status: 200 });
      const { data: rows, error: rowsErr } = await adminClient.from("tickets")
        .select("id, status, total_price, fee_amount").in("id", ticketIds);
      if (rowsErr) return new Response("DB error", { status: 500 });
      if (!ticketPaymentMatches(payment, rows || [], ticketIds.length)) {
        console.error("RECONCILIATION: ticket payment does not match order", { paymentId });
        return new Response("OK", { status: 200 });
      }
      const { data: linked } = await adminClient.from("ticket_payments")
        .select("ticket_id, mollie_payment_id").in("ticket_id", ticketIds);
      if ((linked || []).some((l: any) => l.mollie_payment_id !== paymentId)) {
        console.error("RECONCILIATION: tickets already linked to another payment", { paymentId });
        return new Response("OK", { status: 200 });
      }
      // Remember payment link for later refunds (non-blocking)
      try {
        await adminClient.from("ticket_payments").upsert(
          ticketIds.map((id) => ({ ticket_id: id, mollie_payment_id: paymentId })),
          { onConflict: "ticket_id", ignoreDuplicates: true },
        );
      } catch (e) { console.error("ticket_payments link failed", e); }

      // Confirm atomically; an expired hold is only confirmed if capacity is still free,
      // otherwise it stays pending with hold_conflict_at set (visible reconciliation case).
      const { data: outcome, error: updateErr } = await adminClient.rpc("confirm_ticket_hold", { p_ids: ticketIds });
      if (updateErr) {
        console.error("Failed to confirm tickets:", updateErr.code);
        return new Response("DB error", { status: 500 });
      }
      if (outcome === "conflict") {
        console.error("RECONCILIATION: paid after hold expiry, no capacity left", { paymentId });
        return new Response("OK", { status: 200 });
      }
      // Idempotent: a duplicate/late webhook changes nothing and sends nothing again.
      // Paid but no longer pending (e.g. cancelled, refunded) is never re-opened.
      if (outcome !== "confirmed") {
        if ((rows || []).some((r: any) => r.status !== "confirmed" && r.status !== "paid")) {
          console.error("RECONCILIATION: paid payment for non-pending tickets", { paymentId });
        }
        return new Response("OK", { status: 200 });
      }

      // Increment discount uses
      if (discountCodeId) {
        const { data: dc } = await adminClient
          .from("discount_codes")
          .select("uses")
          .eq("id", discountCodeId)
          .single();
        if (dc) {
          await adminClient
            .from("discount_codes")
            .update({ uses: (dc as any).uses + 1 })
            .eq("id", discountCodeId);
        }
      }

      // Create invoice + send email (fire-and-forget)
      fetch(`${supabaseUrl}/functions/v1/create-invoice`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceRoleKey}` },
        body: JSON.stringify({ ticket_ids: ticketIds }),
      }).catch(console.error);

      fetch(`${supabaseUrl}/functions/v1/send-ticket-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceRoleKey}` },
        body: JSON.stringify({ ticket_ids: ticketIds }),
      }).catch(console.error);

      console.log(`Payment ${paymentId} confirmed for ${ticketIds.length} tickets`);
    } else if (payment.status === "failed" || payment.status === "canceled" || payment.status === "expired") {
      // Mark tickets as cancelled
      await adminClient
        .from("tickets")
        .update({ status: "cancelled" })
        .in("id", ticketIds)
        .eq("status", "pending");

      console.log(`Payment ${paymentId} ${payment.status} – tickets cancelled`);
    }

    // Mollie expects 200 OK
    return new Response("OK", { status: 200 });
  } catch (err) {
    console.error("Webhook error:", err);
    return new Response("Error", { status: 500 });
  }
});
