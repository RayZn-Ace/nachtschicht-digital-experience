// BetterPark cancellation mail. Recipient, sender and reply-to are fixed here; guest data only ever reaches
// the subject (allow-listed Aktenzeichen) and the escaped body, never a mail header.
// deno-lint-ignore-file no-explicit-any
import { addDays, formatBerlin, formatDate } from "./parkingRules.ts";

export const BETTERPARK_RECIPIENT = "support@betterpark.de";
export const PARKING_SENDER = "Nachtschicht Kaiserslautern <noreply@nachtschicht-kaiserslautern.app>";
export const PARKING_REPLY_TO = "info@nachtschicht-kaiserslautern.de";
export const MAIL_PROVIDER = "Resend";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const oneLine = (s: unknown) => String(s ?? "").replace(/[\r\n\u0000-\u001f\u007f]+/g, " ").trim();

export function buildParkingMail(r: any): { subject: string; text: string; html: string } {
  const caseNo = String(r.case_number ?? "").toUpperCase().replace(/[^A-Z0-9\-\/.]/g, "").slice(0, 40);
  const entry = Date.parse(r.entry_at), exit = Date.parse(r.exit_at);
  const dur = r.duration_minutes != null ? `${String(Math.floor(r.duration_minutes / 60)).padStart(2, "0")}:${String(r.duration_minutes % 60).padStart(2, "0")}` : null;
  const rows: [string, string][] = [
    ["Aktenzeichen", caseNo],
    ["Name", oneLine(`${r.first_name} ${r.last_name}`)],
    ["Kennzeichen", oneLine(`${r.license_plate} (${r.plate_country})`)],
    ["Standort", oneLine(r.location_label)],
    ["Besuchsabend Nachtschicht", formatDate(String(r.visit_date))],
    ["Einfahrt", formatBerlin(entry)],
    ["Ausfahrt", formatBerlin(exit) + (dur && r.exit_source === "duration" ? ` (berechnet aus Parkdauer ${dur} laut Schreiben)` : dur ? ` (Parkdauer ${dur})` : "")],
  ];
  if (r.violation_at) rows.push(["Parkverstoß laut Schreiben", formatBerlin(Date.parse(r.violation_at))]);
  if (r.guest_note) rows.push(["Hinweis des Gastes", oneLine(r.guest_note)]);
  rows.push(["E-Mail des Gastes (Fallzuordnung)", oneLine(r.email)]);
  const intro = [
    "Sehr geehrte Damen und Herren,",
    `wir bitten um Stornierung der Zahlungsaufforderung mit dem Aktenzeichen ${caseNo}.`,
    `Das Fahrzeug gehört zu einem Gast der Nachtschicht Kaiserslautern. Der Parkvorgang lag vollständig im Parkfenster unseres Öffnungsabends vom ${formatDate(String(r.visit_date))} (ab 19:00 Uhr bis vor 12:00 Uhr am ${formatDate(addDays(String(r.visit_date), 1))}).`,
  ];
  const outro = ["Bitte bestätigen Sie uns die Stornierung kurz per Antwort auf diese E-Mail.", "Vielen Dank und freundliche Grüße", "Nachtschicht Kaiserslautern\nZollamtstraße 28, 67663 Kaiserslautern"];
  const text = [...intro, rows.map(([k, v]) => `${k}: ${v}`).join("\n"), ...outro].join("\n\n");
  const html = `<div style="font-family:Arial,sans-serif;max-width:600px;color:#222;font-size:15px;line-height:1.5">${intro.map((p) => `<p>${esc(p)}</p>`).join("")}` +
    `<table style="border-collapse:collapse;margin:16px 0">${rows.map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:#666;vertical-align:top">${esc(k)}</td><td style="padding:4px 0">${esc(v)}</td></tr>`).join("")}</table>` +
    `${outro.map((p) => `<p>${esc(p).replace(/\n/g, "<br/>")}</p>`).join("")}</div>`;
  return { subject: `Bitte um Stornierung – Aktenzeichen ${caseNo} – Nachtschicht Kaiserslautern`, text, html };
}

export type DeliverResult =
  | { outcome: "sent"; sent_at: string }
  | { outcome: "failed"; error: string }      // provider did not confirm; row is 'failed'
  | { outcome: "unconfirmed" }                 // provider accepted but the state could not be stored; row stays 'sending'
  | { outcome: "not_claimed" };                // not eligible, already sent, in progress, or no longer safely repeatable

/** Claims the row atomically, sends exactly one provider request and records the result. No automatic retry. */
export async function deliverParkingMail(admin: any, id: string, resend: boolean, key: string | undefined, timeoutMs = 10_000): Promise<DeliverResult> {
  const { data, error } = await admin.rpc("claim_parking_mail", { p_id: id, p_resend: resend });
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row) { if (error) console.error("parking mail claim failed", id, error.code ?? "error"); return { outcome: "not_claimed" }; }

  // definite = the provider certainly did not accept the mail; anything else may have been accepted.
  let failure: { error: string; definite: boolean } | null = null, providerId = "";
  if (!key) failure = { error: "config_missing_mail_key", definite: true };
  else {
    try {
      const mail = buildParkingMail(row);
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        // Same key for every repeat of an unclear attempt: the provider accepts the mail at most once.
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}`, "Idempotency-Key": `parking-${row.id}-${row.mail_key_gen ?? 0}` },
        body: JSON.stringify({ from: PARKING_SENDER, to: [BETTERPARK_RECIPIENT], reply_to: PARKING_REPLY_TO, subject: mail.subject, text: mail.text, html: mail.html }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) {
        providerId = String((await res.json().catch(() => null))?.id ?? "");
        if (!providerId) failure = { error: "provider_response_without_id", definite: false };
      } else {
        await res.body?.cancel().catch(() => {});
        failure = { error: `http_${res.status}`, definite: res.status >= 400 && res.status < 500 && res.status !== 409 };
      }
    } catch (e) {
      const name = e instanceof Error || e instanceof DOMException ? e.name : "";
      failure = { error: name === "TimeoutError" ? "timeout" : "network_error", definite: false };
    }
  }
  if (failure) {
    console.error("parking mail not confirmed", id, failure.error);
    const patch: Record<string, unknown> = { mail_status: "failed", mail_error: failure.error };
    // After a definite refusal the next attempt is a new mail: fresh idempotency key and window.
    if (failure.definite) { patch.mail_key_gen = (row.mail_key_gen ?? 0) + 1; patch.mail_key_started_at = null; }
    const { error: e2 } = await admin.from("parking_requests").update(patch).eq("id", id).eq("mail_status", "sending");
    if (e2) console.error("parking mail state update failed", id, e2.code ?? "error");
    return { outcome: "failed", error: failure.error };
  }
  const sent_at = new Date().toISOString();
  const { error: e3 } = await admin.from("parking_requests")
    .update({ mail_status: "sent", mail_sent_at: sent_at, mail_provider_id: providerId, mail_error: null }).eq("id", id).eq("mail_status", "sending");
  if (e3) { console.error("parking mail sent but state update failed", id, e3.code ?? "error"); return { outcome: "unconfirmed" }; }
  return { outcome: "sent", sent_at };
}
