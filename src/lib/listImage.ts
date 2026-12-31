// Kleine Vorschaubilder für Listen und Kacheln: feste Größen, als eigene Dateien neben dem Original gespeichert.
// Es gibt keine offenen Bildumwandlungen: nur diese zwei Größen, nur in diesen öffentlichen Speichern.
import { supabase } from "@/integrations/supabase/client";
import { toStillJpeg } from "@/lib/imageResize";

export const LIST_IMAGE_SIZES = [640, 1280] as const; // längste Kante in Pixel
export type ListImageSize = (typeof LIST_IMAGE_SIZES)[number];
const PREVIEW_BUCKETS = ["event-images", "albums"];
const PUBLIC_MARK = "/storage/v1/object/public/";

export function parsePublicImage(url: string | null | undefined): { base: string; bucket: string; path: string } | null {
  if (!url) return null;
  const clean = url.split(/[?#]/)[0];
  const at = clean.indexOf(PUBLIC_MARK);
  if (at < 0) return null;
  const rest = clean.slice(at + PUBLIC_MARK.length);
  const slash = rest.indexOf("/");
  if (slash < 1) return null;
  const bucket = rest.slice(0, slash), path = rest.slice(slash + 1);
  if (!PREVIEW_BUCKETS.includes(bucket) || !path || path.startsWith("previews/") || path.includes("..")) return null;
  return { base: clean.slice(0, at + PUBLIC_MARK.length), bucket, path };
}

export const previewPath = (path: string, size: ListImageSize) => `previews/s${size}/${path}.jpg`;

/** Adresse des Vorschaubilds oder null, wenn es für diese Adresse keines geben kann (dann Original verwenden). */
export function previewUrl(url: string | null | undefined, size: ListImageSize): string | null {
  const p = parsePublicImage(url);
  return p && LIST_IMAGE_SIZES.includes(size) ? `${p.base}${p.bucket}/${previewPath(p.path, size)}` : null;
}

/** Erzeugt beide Vorschaugrößen im Browser und speichert sie. Scheitert still: die Liste zeigt dann das Original. */
export async function savePreviews(bucket: string, path: string, source: Blob): Promise<boolean> {
  if (!PREVIEW_BUCKETS.includes(bucket) || path.startsWith("previews/")) return false;
  try {
    for (const size of LIST_IMAGE_SIZES) {
      const blob = await toStillJpeg(source, size, 0.8);
      const target = previewPath(path, size);
      await supabase.storage.from(bucket).remove([target]); // Cover können unter gleichem Namen ersetzt werden
      const { error } = await supabase.storage.from(bucket).upload(target, blob, { contentType: "image/jpeg" });
      if (error) return false;
    }
    return true;
  } catch { return false; }
}

/** Entfernt die Vorschaubilder zu gelöschten Originalen, damit keine Kopie öffentlich zurückbleibt. */
export async function removePreviews(bucket: string, paths: string[]): Promise<void> {
  const targets = paths.flatMap((p) => LIST_IMAGE_SIZES.map((s) => previewPath(p, s)));
  if (targets.length) await supabase.storage.from(bucket).remove(targets);
}

export const BACKFILL_MAX_PER_RUN = 25;
export type BackfillResult = { created: number; existing: number; failed: number; remaining: number };

/** Ergänzt fehlende Vorschaubilder für vorhandene Bilder: nacheinander, höchstens `limit` neue je Lauf, Originale und Datensätze bleiben unverändert. */
export async function backfillPreviews(urls: (string | null | undefined)[], limit = BACKFILL_MAX_PER_RUN): Promise<BackfillResult> {
  const result: BackfillResult = { created: 0, existing: 0, failed: 0, remaining: 0 };
  const seen = new Set<string>();
  for (const url of urls) {
    const p = parsePublicImage(url);
    if (!p || seen.has(`${p.bucket}/${p.path}`)) continue;
    seen.add(`${p.bucket}/${p.path}`);
    if (result.created + result.failed >= limit) { result.remaining++; continue; }
    try {
      const head = await fetch(previewUrl(url, LIST_IMAGE_SIZES[LIST_IMAGE_SIZES.length - 1])!, { method: "HEAD" });
      if (head.ok) { result.existing++; continue; }
      const original = await fetch(`${p.base}${p.bucket}/${p.path}`);
      if (!original.ok) { result.failed++; continue; }
      if (await savePreviews(p.bucket, p.path, await original.blob())) result.created++; else result.failed++;
    } catch { result.failed++; }
  }
  return result;
}
