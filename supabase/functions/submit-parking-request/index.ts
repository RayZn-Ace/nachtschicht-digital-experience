// Public parking form: validates, stores every validly filled request (accepted or rejected) and, when the
// rules pass, asks BetterPark for cancellation exactly once. No private data is read back to the caller.
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { evaluateParking, MAX_UPLOAD_BYTES, PARKING_LOCATION_LABEL, reasonText, sniffUpload, validateParking } from "../_shared/parkingRules.ts";
import { deliverParkingMail } from "../_shared/parkingMail.ts";
import { sha256Hex } from "../_shared/u18Access.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
export const MSG = {
  sent: "Ihre Angaben erfüllen die Bedingungen. Wir haben BetterPark um Stornierung gebeten.",
  unsent: "Ihre Angaben erfüllen die Bedingungen und Ihre Anfrage wurde erfasst. Der Versand an BetterPark ist aber noch nicht bestätigt. Wir prüfen das und senden die Anfrage nach. Eine Stornierung können wir nicht zusagen.",
  rejected: "Ihre Angaben erfüllen die Parkbedingungen für eine Stornierungsanfrage nicht",
  duplicateSent: "Für dieses Aktenzeichen wurde bereits eine Stornierungsanfrage an BetterPark gesendet. Eine erneute Einreichung ist nicht nötig.",
  duplicateOpen: "Für dieses Aktenzeichen ist bereits eine Anfrage erfasst. Der Versand an BetterPark ist noch nicht bestätigt, wir kümmern uns darum.",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ status: "error", message: "Method not allowed" }, 405);
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > MAX_UPLOAD_BYTES + 512 * 1024) return json({ status: "invalid", fields: { file: "Die Anfrage ist zu groß. Die Datei darf höchstens 8 MB haben." } }, 413);
  let form: FormData;
  try { form = await req.formData(); } catch { return json({ status: "error", message: "Ungültige Anfrage." }, 400); }

  const raw: Record<string, unknown> = {};
  let file: File | null = null, tooManyFiles = false;
  for (const [k, v] of form.entries()) {
    if (typeof v === "string") { raw[k] = k in raw ? null : v; continue; }
    if (k !== "file" || file) { tooManyFiles = true; continue; }
    if (v.size > 0 || v.name) file = v;
  }
  const v = validateParking(raw, Date.now());
  const fields: Record<string, string> = v.ok ? {} : { ...v.fields };
  let upload: { bytes: Uint8Array; mime: string; ext: string } | null = null;
  if (tooManyFiles) fields.file = "Bitte nur eine Datei hochladen.";
  else if (file) {
    if (file.size > MAX_UPLOAD_BYTES) fields.file = "Die Datei darf höchstens 8 MB haben.";
    else {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const kind = sniffUpload(bytes);
      if (!kind) fields.file = "Die Datei ist beschädigt oder kein unterstütztes Format. Erlaubt sind nur Fotos (JPG, PNG oder WebP), keine PDF-Dateien. Sie können die Anfrage auch ohne Datei senden.";
      else upload = { bytes, ...kind };
    }
  }
  if (!v.ok || Object.keys(fields).length) return json({ status: "invalid", fields }, 400);

  const val = v.value, verdict = evaluateParking(val);
  const id = crypto.randomUUID();
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  const { data: res, error } = await admin.rpc("submit_parking_request", {
    p_row: { id, first_name: val.first_name, last_name: val.last_name, email: val.email, phone: val.phone, case_number: val.case_number,
      case_key: val.case_key, license_plate: val.license_plate, plate_country: val.plate_country, location_label: PARKING_LOCATION_LABEL,
      location_confirmed: val.location_confirmed, visit_date: val.visit_date, guest_confirmed: val.guest_confirmed,
      entry_at: new Date(val.entry_at).toISOString(), exit_at: new Date(val.exit_at).toISOString(), duration_minutes: val.duration_minutes,
      exit_source: val.exit_source, violation_at: val.violation_at != null ? new Date(val.violation_at).toISOString() : null,
      guest_note: val.guest_note, decision: verdict.decision, decision_reasons: verdict.reasons },
    p_email_key: await sha256Hex(val.email), p_ip_key: await sha256Hex(ip),
  });
  if (error || !res?.status) { console.error("parking submit failed", error?.code ?? "no_result"); return json({ status: "error", message: "Speichern fehlgeschlagen. Bitte später erneut versuchen." }, 500); }
  if (res.status === "rate_limited") return json({ status: "rate_limited", message: "Zu viele Anfragen. Bitte später erneut versuchen." }, 429);
  if (res.status === "duplicate") return json({ status: "duplicate", message: res.mail_status === "sent" ? MSG.duplicateSent : MSG.duplicateOpen }, 409);

  let file_stored: boolean | null = null;
  if (upload) {
    const path = `${id}/${crypto.randomUUID()}.${upload.ext}`;
    const up = await admin.storage.from("parking-uploads").upload(path, upload.bytes, { contentType: upload.mime, upsert: false });
    const meta = up.error ? null : await admin.from("parking_requests").update({ file_path: path, file_mime: upload.mime, file_size: upload.bytes.length }).eq("id", id);
    file_stored = !up.error && !meta?.error;
    if (!file_stored) console.error("parking upload not stored", id);
  }
  const file_note = file_stored === false ? "Die hochgeladene Datei konnte nicht gespeichert werden." : undefined;

  if (verdict.decision === "rejected") {
    return json({ status: "rejected", message: MSG.rejected, reasons: verdict.reasons.map((c) => reasonText(c, val)), file_note });
  }
  const mail = await deliverParkingMail(admin, id, false, Deno.env.get("RESEND_API_KEY"));
  return json(mail.outcome === "sent" ? { status: "sent", message: MSG.sent, file_note } : { status: "recorded_unsent", message: MSG.unsent, file_note });
});
