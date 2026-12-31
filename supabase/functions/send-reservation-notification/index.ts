import { clientOrigin, DAY, EMAIL_RE, escapeHtml, guard, hashKey, HOUR, limited, origin, readJson, service, target, tooLarge } from "../_shared/costGuard.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface ReservationNotification {
  name: string;
  email: string;
  phone?: string;
  date: string;
  guest_count: number;
  lounge_type: string;
  message?: string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    if (req.method !== "POST") return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    const parsed = await readJson(req, 12_000);
    if (!parsed.ok) return tooLarge(parsed.status, corsHeaders);
    const clean = (v: unknown, max: number) => typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : "";
    const rawEmail = typeof parsed.body.email === "string" ? parsed.body.email : "";
    const rawName = clean(parsed.body.name, 200), rawDate = clean(parsed.body.date, 10), guests = Number(parsed.body.guest_count);
    if (!rawName || rawEmail.length > 255 || !EMAIL_RE.test(rawEmail) || !/^\d{4}-\d{2}-\d{2}$/.test(rawDate) || Number.isNaN(Date.parse(rawDate))
      || !Number.isInteger(guests) || guests < 1 || guests > 100) {
      return new Response(JSON.stringify({ error: "Ungültige Angaben" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    // Maskierte Werte für den Mailtext; Betreff und Empfänger nutzen die geprüften Rohwerte.
    const body: ReservationNotification = {
      name: escapeHtml(rawName), email: escapeHtml(rawEmail), phone: escapeHtml(clean(parsed.body.phone, 40)) || undefined, date: rawDate,
      guest_count: guests, lounge_type: escapeHtml(clean(parsed.body.lounge_type, 60)), message: escapeHtml(clean(parsed.body.message, 2000)) || undefined,
    };

    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    if (!resendApiKey) {
      console.warn("RESEND_API_KEY not set – skipping reservation notification.");
      return new Response(
        JSON.stringify({ success: false, reason: "no_api_key" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Fetch admin email from invoice_config
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    // Vor jedem Versand: Ziel, Herkunft und Dienstkontingent atomar reservieren.
    const ip = await clientOrigin(req), mailKey = await hashKey(rawEmail.toLowerCase());
    const g = await guard(supabase, "mail_reservation", [
      target(mailKey, 3, HOUR), target(mailKey, 6, DAY), origin(ip, 10, HOUR),
      service(40, HOUR), service(200, DAY),
    ]);
    if (!g.ok) return limited(g, corsHeaders);

    // Mails nur zu einer soeben gespeicherten Reservierung: verhindert Versand an beliebige fremde Adressen.
    const { data: recent, error: recentErr } = await supabase.from("reservations").select("id")
      .eq("email", rawEmail).eq("date", rawDate).gte("created_at", new Date(Date.now() - 15 * 60_000).toISOString()).limit(1);
    if (recentErr || !recent?.length) {
      return new Response(JSON.stringify({ success: false, reason: "no_reservation" }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const { data: config } = await supabase
      .from("invoice_config")
      .select("email, company_name")
      .limit(1)
      .single();

    const adminEmail = config?.email;
    if (!adminEmail) {
      console.warn("No admin email configured in invoice_config – skipping.");
      return new Response(
        JSON.stringify({ success: false, reason: "no_admin_email" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const loungeLabels: Record<string, string> = {
      vip_classic: "VIP Lounge Classic (bis 10 Pers.)",
      vip_premium: "VIP Lounge Premium (bis 20 Pers.)",
      vip_table: "VIP Tisch (bis 6 Pers.)",
    };

    const formattedDate = new Date(body.date).toLocaleDateString("de-DE", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });

    const subject = `🆕 Neue VIP-Reservierung von ${rawName.slice(0, 80)} – ${formattedDate}`;

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #111; color: #eee; padding: 32px; border-radius: 12px;">
        <h1 style="font-size: 22px; color: #a78bfa;">Neue Reservierung eingegangen 🎉</h1>
        <p>Es ist eine neue VIP-Reservierung über die Website eingegangen:</p>
        <table style="width: 100%; margin: 24px 0; border-collapse: collapse;">
          <tr><td style="padding: 8px 0; color: #aaa;">Name</td><td style="padding: 8px 0;">${body.name}</td></tr>
          <tr><td style="padding: 8px 0; color: #aaa;">E-Mail</td><td style="padding: 8px 0;"><a href="mailto:${body.email}" style="color: #a78bfa;">${body.email}</a></td></tr>
          ${body.phone ? `<tr><td style="padding: 8px 0; color: #aaa;">Telefon</td><td style="padding: 8px 0;">${body.phone}</td></tr>` : ""}
          <tr><td style="padding: 8px 0; color: #aaa;">Datum</td><td style="padding: 8px 0;">${formattedDate}</td></tr>
          <tr><td style="padding: 8px 0; color: #aaa;">Gäste</td><td style="padding: 8px 0;">${body.guest_count}</td></tr>
          <tr><td style="padding: 8px 0; color: #aaa;">Lounge</td><td style="padding: 8px 0;">${loungeLabels[body.lounge_type] || body.lounge_type}</td></tr>
          ${body.message ? `<tr><td style="padding: 8px 0; color: #aaa;">Nachricht</td><td style="padding: 8px 0;">${body.message}</td></tr>` : ""}
        </table>
        <p style="color: #888; font-size: 12px;">${config?.company_name || "Nachtschicht Kaiserslautern"}</p>
      </div>
    `;

    // 1) Admin notification
    const adminRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${resendApiKey}`,
      },
      body: JSON.stringify({
        from: `${config?.company_name || "Nachtschicht"} <noreply@nachtschicht-kaiserslautern.app>`,
        to: [adminEmail],
        subject,
        html,
      }),
    });

    const adminData = await adminRes.json();
    if (!adminRes.ok) {
      console.error("Resend admin error:", adminRes.status);
    }

    // 2) Guest confirmation email
    const clubName = config?.company_name || "Nachtschicht Kaiserslautern";
    const guestSubject = `Deine VIP-Reservierung am ${formattedDate} – ${clubName}`;

    const guestHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #111; color: #eee; padding: 32px; border-radius: 12px;">
        <h1 style="font-size: 22px; color: #a78bfa;">Reservierung bestätigt 🎉</h1>
        <p>Hallo ${body.name},</p>
        <p>vielen Dank für deine VIP-Reservierung! Wir haben deine Anfrage erhalten und melden uns in Kürze bei dir.</p>
        <table style="width: 100%; margin: 24px 0; border-collapse: collapse;">
          <tr><td style="padding: 8px 0; color: #aaa;">Datum</td><td style="padding: 8px 0;">${formattedDate}</td></tr>
          <tr><td style="padding: 8px 0; color: #aaa;">Gäste</td><td style="padding: 8px 0;">${body.guest_count}</td></tr>
          <tr><td style="padding: 8px 0; color: #aaa;">Lounge</td><td style="padding: 8px 0;">${loungeLabels[body.lounge_type] || body.lounge_type}</td></tr>
          ${body.message ? `<tr><td style="padding: 8px 0; color: #aaa;">Nachricht</td><td style="padding: 8px 0;">${body.message}</td></tr>` : ""}
        </table>
        <p style="color: #aaa;">Falls du Fragen hast, antworte einfach auf diese E-Mail oder kontaktiere uns direkt.</p>
        <p style="margin-top: 24px;">Wir freuen uns auf dich! 🥂</p>
        <p style="color: #888; font-size: 12px; margin-top: 24px;">${clubName}</p>
      </div>
    `;

    const guestRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${resendApiKey}`,
      },
      body: JSON.stringify({
        from: `${clubName} <noreply@nachtschicht-kaiserslautern.app>`,
        to: [rawEmail],
        subject: guestSubject,
        html: guestHtml,
      }),
    });

    const guestData = await guestRes.json();
    if (!guestRes.ok) {
      console.error("Resend guest error:", guestRes.status);
    }

    return new Response(
      JSON.stringify({
        success: adminRes.ok || guestRes.ok,
        admin_id: adminData?.id,
        guest_id: guestData?.id,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("Edge function error:", err instanceof Error ? err.name : "error");
    return new Response(JSON.stringify({ error: "Failed" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
