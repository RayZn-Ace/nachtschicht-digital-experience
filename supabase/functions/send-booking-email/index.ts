import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface BookingEmailRequest {
  to: string;
  userName: string;
  status: "confirmed" | "rejected" | "payment_failed";
  loungeName: string;
  eventName: string;
  guestCount: number;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Admin-only: prevents use as an open mail relay
    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const token = (req.headers.get("authorization") || "").replace("Bearer ", "");
    const isService = !!token && token === Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const { data: { user: caller } } = token && !isService ? await admin.auth.getUser(token) : { data: { user: null } };
    const { data: isAdmin } = caller ? await admin.rpc("has_role", { _user_id: caller.id, _role: "admin" }) : { data: false };
    if (!isAdmin && !isService) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    let { to, userName, status, loungeName, eventName, guestCount } = body as BookingEmailRequest;
    if (body.booking_id) {
      // Called from mollie-webhook: load booking data server-side
      const { data: b } = await admin.from("lounge_bookings")
        .select("user_email, user_name, guest_count, status, lounges(name), events(title)")
        .eq("id", body.booking_id).single();
      if (!b) {
        return new Response(JSON.stringify({ error: "Booking not found" }), {
          status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      to = b.user_email; userName = b.user_name; guestCount = b.guest_count;
      status = b.status === "confirmed" ? "confirmed" : (body.payment_failed && isService ? "payment_failed" : "rejected");
      loungeName = (b as any).lounges?.name || "Lounge";
      eventName = (b as any).events?.title || "Event";
    }

    const resendApiKey = Deno.env.get("RESEND_API_KEY");

    if (!resendApiKey) {
      console.warn("RESEND_API_KEY not set – skipping email send.");
      return new Response(
        JSON.stringify({ success: false, reason: "no_api_key" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
    const isConfirmed = status === "confirmed";
    const isPaymentFailed = status === "payment_failed";
    const color = isConfirmed ? "#22c55e" : "#ef4444";

    const subject = isConfirmed
      ? `✅ Deine Lounge-Reservierung wurde bestätigt – ${eventName}`
      : isPaymentFailed
        ? `⚠️ Zahlung nicht abgeschlossen – deine Lounge-Reservierung für ${eventName}`
        : `❌ Deine Lounge-Reservierung wurde abgelehnt – ${eventName}`;

    const heading = isConfirmed ? "Reservierung bestätigt! 🎉" : isPaymentFailed ? "Zahlung fehlgeschlagen" : "Reservierung abgelehnt";
    const text = isConfirmed
      ? `<p>deine Lounge-Reservierung wurde bestätigt. Wir freuen uns auf dich!</p>`
      : isPaymentFailed
        ? `<p>deine Zahlung für die Lounge-Reservierung wurde nicht abgeschlossen (abgebrochen, abgelaufen oder fehlgeschlagen). Die Reservierung ist deshalb <strong>nicht gültig</strong> und die Lounge wurde wieder freigegeben.</p>
           <p>Du kannst jederzeit erneut buchen, solange die Lounge noch verfügbar ist:</p>
           <p><a href="https://nachtschicht-kaiserslautern.app/lounges" style="display:inline-block;background:#ef4444;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold;">Erneut buchen</a></p>`
        : `<p>leider konnten wir deine Lounge-Reservierung nicht bestätigen. Bitte kontaktiere uns bei Fragen.</p>`;
    const statusLabel = isConfirmed ? "Bestätigt" : isPaymentFailed ? "Zahlung fehlgeschlagen" : "Abgelehnt";

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #111; color: #eee; padding: 32px; border-radius: 12px;">
        <h1 style="font-size: 24px; color: ${color};">${heading}</h1>
        <p>Hallo <strong>${esc(userName)}</strong>,</p>
        ${text}
        <table style="width: 100%; margin: 24px 0; border-collapse: collapse;">
          <tr><td style="padding: 8px 0; color: #aaa;">Event</td><td style="padding: 8px 0;">${esc(eventName)}</td></tr>
          <tr><td style="padding: 8px 0; color: #aaa;">Lounge</td><td style="padding: 8px 0;">${esc(loungeName)}</td></tr>
          <tr><td style="padding: 8px 0; color: #aaa;">Gäste</td><td style="padding: 8px 0;">${esc(guestCount)}</td></tr>
          <tr><td style="padding: 8px 0; color: #aaa;">Status</td><td style="padding: 8px 0; color: ${color};">${statusLabel}</td></tr>
        </table>
        <p style="color: #888; font-size: 12px;">Nachtschicht Kaiserslautern</p>
      </div>
    `;

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${resendApiKey}`,
      },
      body: JSON.stringify({
        from: "Nachtschicht <noreply@nachtschicht-kaiserslautern.app>",
        to: [to],
        subject,
        html,
      }),
    });

    const data = await res.json();

    if (!res.ok) {
      console.error("Resend error:", data);
      return new Response(JSON.stringify({ success: false, error: data }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ success: true, id: data.id }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("Edge function error:", err);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
