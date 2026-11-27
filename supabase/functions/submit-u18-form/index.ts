import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { isEventOpenForU18, validateU18 } from "../_shared/u18Submission.ts";
import { sha256Hex } from "../_shared/u18Access.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const raw = await req.text();
  if (raw.length > 1_000_000) return json({ error: "Zu groß" }, 413);
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return json({ error: "Ungültige Anfrage" }, 400); }
  const v = validateU18(body);
  if (!v.ok) return json({ error: "Ungültige Angaben", field: v.error }, 400);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: ev } = await admin.from("events")
    .select("id, title, date, end_date, is_published")
    .eq("id", v.row.event_id as string).maybeSingle();
  if (!ev || !isEventOpenForU18(ev)) {
    return json({ error: "Event nicht verfügbar" }, 400);
  }
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
  const token = [...tokenBytes].map((x) => x.toString(16).padStart(2, "0")).join("");
  const { data: id, error } = await admin.rpc("submit_u18_form", {
    p_row: { ...v.row, event_title: ev.title, event_date: ev.date },
    p_email_key: await sha256Hex(String(v.row.email)),
    p_ip_key: await sha256Hex(ip),
    p_token_hash: await sha256Hex(token),
  });
  if (error) {
    if (error.message?.includes("rate_limited")) return json({ error: "Zu viele Formulare. Bitte später erneut versuchen." }, 429);
    console.error("u18 insert failed", error.code);
    return json({ error: "Speichern fehlgeschlagen" }, 500);
  }
  return json({ id, token });
});
