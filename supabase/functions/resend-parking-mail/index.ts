// Admin-only: repeat the BetterPark mail for an accepted request that is verifiably not sent.
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { deliverParkingMail } from "../_shared/parkingMail.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ status: "error" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = token ? await admin.auth.getUser(token) : { data: { user: null } };
  const uid = u?.user?.id;
  const { data: isAdmin } = uid ? await admin.rpc("has_role", { _user_id: uid, _role: "admin" }) : { data: false };
  if (isAdmin !== true) return json({ status: "forbidden" }, 403);

  let body: unknown;
  try { body = await req.json(); } catch { return json({ status: "invalid" }, 400); }
  const id = (body as { id?: unknown })?.id;
  if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return json({ status: "invalid", fields: { id: "Ungültige ID" } }, 400);

  const r = await deliverParkingMail(admin, id, true, Deno.env.get("RESEND_API_KEY"));
  console.log("parking mail resend", id, "by", uid, r.outcome);
  if (r.outcome === "sent") return json({ status: "sent", sent_at: r.sent_at });
  if (r.outcome === "not_claimed") return json({ status: "not_resendable", message: "Kein erneuter Versand möglich: Die Anfrage ist nicht berechtigt, bereits gesendet, gerade in Arbeit oder der letzte Versuch ist nicht mehr sicher wiederholbar." }, 409);
  return json({ status: "failed", error: r.outcome === "failed" ? r.error : "state_not_stored" }, 502);
});
