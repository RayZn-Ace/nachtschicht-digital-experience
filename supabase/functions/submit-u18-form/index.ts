import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { U18_LIMITS, isEventOpenForU18, validateU18 } from "../_shared/u18Submission.ts";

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
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count, error: cErr } = await admin.from("u18_forms").select("id", { count: "exact", head: true })
    .eq("email", v.row.email as string).gte("created_at", since);
  if (cErr) return json({ error: "Bitte später erneut versuchen" }, 503);
  if ((count ?? 0) >= U18_LIMITS.perEmailPerHour) return json({ error: "Zu viele Formulare. Bitte später erneut versuchen." }, 429);

  const id = crypto.randomUUID();
  const { error } = await admin.from("u18_forms").insert({ ...v.row, id, event_title: ev.title, event_date: ev.date });
  if (error) { console.error("u18 insert failed", error.code); return json({ error: "Speichern fehlgeschlagen" }, 500); }
  return json({ id });
});
