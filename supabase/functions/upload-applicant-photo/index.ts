// Bewerbungsfoto: nur ein geprüftes Standbild (Signatur, Bildkopf, Pixel, Einzelbild, Größe) wird gespeichert.
// Die Website verkleinert und kodiert das Foto vorher neu; hier wird unabhängig davon alles erneut geprüft.
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { clientOrigin, DAY, guard, HOUR, limited, origin, service } from "../_shared/costGuard.ts";
import { inspectStillImage, PROFILE_IMAGE } from "../_shared/imageInspect.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const REASON: Record<string, string> = {
  too_large: "Das Foto darf höchstens 6 MB haben.",
  unsupported: "Bitte ein Foto als JPG, PNG oder WebP hochladen. Videos und andere Dateien sind nicht erlaubt.",
  corrupt: "Das Foto ist beschädigt und kann nicht gelesen werden.",
  animated: "Animierte Bilder sind nicht erlaubt. Bitte ein normales Foto hochladen.",
  dimensions: "Das Foto ist zu klein oder zu groß (mindestens 64, höchstens 8000 Pixel je Seite).",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (Number(req.headers.get("content-length") ?? "0") > PROFILE_IMAGE.maxBytes + 64 * 1024) return json({ error: REASON.too_large }, 413);

  // Mengenlimits vor dem Einlesen der Datei: je Herkunft und als Dienstkontingent.
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const g = await guard(admin, "upload_applicant_checked", [origin(await clientOrigin(req), 8, HOUR), service(60, HOUR), service(300, DAY)]);
  if (!g.ok) return limited(g, corsHeaders);

  let form: FormData;
  try { form = await req.formData(); } catch { return json({ error: "Ungültige Anfrage" }, 400); }
  const files = [...form.entries()].filter(([, v]) => typeof v !== "string");
  if (files.length !== 1 || files[0][0] !== "file") return json({ error: "Bitte genau ein Foto hochladen." }, 400);
  const file = files[0][1] as File;
  if (file.size > PROFILE_IMAGE.maxBytes) return json({ error: REASON.too_large }, 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const v = inspectStillImage(bytes);
  if (!v.ok) return json({ error: REASON[v.reason] }, v.reason === "too_large" ? 413 : 400);

  const path = `applicants/${crypto.randomUUID()}.${v.image.ext}`;
  const up = await admin.storage.from("avatars").upload(path, bytes, { contentType: v.image.mime, upsert: false, cacheControl: "3600" });
  if (up.error) { console.error("applicant photo not stored"); return json({ error: "Das Foto konnte nicht gespeichert werden." }, 500); }
  return json({ photo_url: `${Deno.env.get("SUPABASE_URL")}/storage/v1/object/public/avatars/${path}` });
});
