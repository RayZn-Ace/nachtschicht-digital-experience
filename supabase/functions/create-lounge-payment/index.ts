import { clientOrigin, DAY, dedupe, guard, hashKey, HOUR, isServiceCall, limited, MIN, origin, readJson, service, target, tooLarge } from "../_shared/costGuard.ts";
import { loungeCharge } from "../_shared/paymentVerification.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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
      return new Response(JSON.stringify({ error: "MOLLIE_API_KEY not configured" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    const parsed = await readJson(req, 16_000);
    if (!parsed.ok) return tooLarge(parsed.status, corsHeaders);
    const {
      lounge_id,
      event_id,
      user_id,
      user_name,
      user_email,
      user_phone,
      guest_count,
      arrival_time,
      booking_type,
      deposit_amount,
      service_fee,
      total_amount,
      notes,
      redirect_url,
    } = parsed.body;
    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    const charge = loungeCharge(booking_type);
    if (!charge) {
      return new Response(JSON.stringify({ error: "Invalid booking type" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // Amounts are fixed server-side; browser deposit/fee/total values are ignored.
    const deposit_amount_server = charge.deposit;
    const total_amount_server = charge.total;
    if (!lounge_id || !event_id || !user_email || !user_name) {
      return new Response(JSON.stringify({ error: "Missing required fields" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!UUID.test(String(lounge_id)) || !UUID.test(String(event_id)) || typeof user_email !== "string" || user_email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user_email)
      || typeof user_name !== "string" || user_name.length > 200 || (notes != null && String(notes).length > 2000)) {
      return new Response(JSON.stringify({ error: "Missing required fields" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    // Kostenschutz vor Buchungsanlage und Zahlungsanbieter: je Ziel, Herkunft und Dienst. Bei Zählerstörung bleibt die Buchung möglich.
    const ip = await clientOrigin(req);
    const g = await guard(adminClient, "checkout_lounge", [
      dedupe(await hashKey(`${lounge_id}|${event_id}|${user_email.toLowerCase()}`), 5),
      target(await hashKey(user_email.toLowerCase()), 6, HOUR), origin(ip, 30, HOUR),
      service(200, HOUR), service(1000, DAY),
    ], { failOpen: true });
    if (!g.ok) return limited(g, corsHeaders);

    // Clean up stale bookings (aborted/cancelled/expired) so the unique (lounge_id,event_id) constraint doesn't block a new attempt.
    // Keep only confirmed or deposit-paid bookings.
    await adminClient.from("lounge_bookings")
      .delete()
      .eq("lounge_id", lounge_id)
      .eq("event_id", event_id)
      .in("status", ["pending", "cancelled", "expired", "failed"])
      .eq("deposit_paid", false);

    // Create booking record as pending
    const { data: booking, error: insertErr } = await adminClient.from("lounge_bookings").insert({
      lounge_id,
      event_id,
      user_id: user_id || null,
      user_name,
      user_email,
      user_phone: user_phone || null,
      guest_count,
      arrival_time,
      booking_type,
      deposit_amount: deposit_amount_server,
      deposit_paid: false,
      notes: notes || null,
      message: notes || null,
      agreed_terms: true,
      status: "pending",
    }).select("id").single();

    if (insertErr) {
      console.error("Insert error:", insertErr.code);
      return new Response(JSON.stringify({ error: "Buchung konnte nicht angelegt werden" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const bookingId = booking.id;

    // Non-binding bookings don't need payment
    if (booking_type === "non_binding" || total_amount_server <= 0) {
      return new Response(JSON.stringify({ success: true, free: true, booking_id: bookingId }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Fetch event + lounge names for description
    const [eventRes, loungeRes] = await Promise.all([
      adminClient.from("events").select("title").eq("id", event_id).single(),
      adminClient.from("lounges").select("name").eq("id", lounge_id).single(),
    ]);
    const eventTitle = eventRes.data?.title || "Event";
    const loungeName = loungeRes.data?.name || "Lounge";

    // Create Mollie payment
    const webhookUrl = `${supabaseUrl}/functions/v1/mollie-webhook`;
    const mollieRes = await fetch("https://api.mollie.com/v2/payments", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${mollieApiKey}`,
      },
      body: JSON.stringify({
        amount: {
          currency: "EUR",
          value: total_amount_server.toFixed(2),
        },
        description: `Lounge ${loungeName} – ${eventTitle}`.substring(0, 255),
        redirectUrl: `${redirect_url}?payment=success&booking_id=${bookingId}`,
        webhookUrl,
        metadata: {
          type: "lounge_booking",
          booking_id: bookingId,
        },
      }),
    });

    if (!mollieRes.ok) {
      await mollieRes.body?.cancel().catch(() => {});
      console.error("Mollie error:", mollieRes.status);
      await adminClient.from("lounge_bookings").delete().eq("id", bookingId);
      return new Response(JSON.stringify({ error: "Payment creation failed" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const molliePayment = await mollieRes.json();
    const checkoutUrl = molliePayment._links?.checkout?.href;

    if (!checkoutUrl) {
      await adminClient.from("lounge_bookings").delete().eq("id", bookingId);
      return new Response(JSON.stringify({ error: "No checkout URL returned" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ checkoutUrl, booking_id: bookingId }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("Error:", err instanceof Error ? err.name : "error");
    return new Response(JSON.stringify({ error: "Failed" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
