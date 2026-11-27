// Pure validation for public U18 ("Muttizettel") submissions. Shared by the
// submit-u18-form function and its vitest regression tests.
export const U18_LIMITS = { text: 200, signature: 400_000 } as const;

export type U18Row = Record<string, string | boolean | null>;
export type U18Result = { ok: true; row: U18Row } | { ok: false; error: string };

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIG = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/;

/** Decodes the first bytes and checks the real PNG/JPEG signature, not only the declared type. */
export function hasImageMagic(dataUrl: string): boolean {
  const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(dataUrl);
  if (!m) return false;
  let head: string;
  try { head = atob(m[2].slice(0, 16)); } catch { return false; }
  const b = [...head].map((c) => c.charCodeAt(0));
  if (m[1] === "png") return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
}

function ageOn(birthday: string, now: Date): number {
  const b = new Date(birthday + "T00:00:00Z");
  let a = now.getUTCFullYear() - b.getUTCFullYear();
  const m = now.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < b.getUTCDate())) a--;
  return a;
}

export function validateU18(input: unknown, now = new Date()): U18Result {
  if (!input || typeof input !== "object") return { ok: false, error: "invalid body" };
  const b = input as Record<string, unknown>;
  const str = (k: string, req: boolean): string | null | undefined => {
    const v = b[k];
    if (v == null || v === "") return req ? undefined : null;
    if (typeof v !== "string") return undefined;
    const t = v.trim();
    if ((req && !t) || t.length > U18_LIMITS.text) return undefined;
    return t || null;
  };
  const row: U18Row = {};
  if (typeof b.event_id !== "string" || !UUID.test(b.event_id)) return { ok: false, error: "event_id" };
  row.event_id = b.event_id;
  const required = ["parent_name", "parent_address", "parent_country", "parent_phone", "minor_name", "minor_address", "minor_country", "minor_phone"];
  const optional = ["parent_zip", "parent_city", "minor_zip", "minor_city"];
  for (const k of required) { const v = str(k, true); if (v === undefined) return { ok: false, error: k }; row[k] = v; }
  for (const k of optional) { const v = str(k, false); if (v === undefined) return { ok: false, error: k }; row[k] = v; }
  for (const k of ["parent_birthday", "minor_birthday"]) {
    if (typeof b[k] !== "string" || !DATE.test(b[k] as string)) return { ok: false, error: k };
    row[k] = b[k] as string;
  }
  const email = str("email", true);
  if (!email || !EMAIL.test(email)) return { ok: false, error: "email" };
  row.email = email.toLowerCase();
  if (ageOn(row.parent_birthday as string, now) < 18) return { ok: false, error: "parent_birthday" };
  const minorAge = ageOn(row.minor_birthday as string, now);
  if (minorAge < 16 || minorAge >= 18) return { ok: false, error: "minor_birthday" };

  const hasSupervisor = b.supervisor_name != null && b.supervisor_name !== "";
  const supKeys = ["supervisor_name", "supervisor_address", "supervisor_zip", "supervisor_city", "supervisor_country", "supervisor_email", "supervisor_phone"];
  for (const k of supKeys) {
    const req = hasSupervisor && ["supervisor_name", "supervisor_address", "supervisor_email", "supervisor_phone"].includes(k);
    const v = hasSupervisor ? str(k, req) : null;
    if (v === undefined) return { ok: false, error: k };
    row[k] = v;
  }
  if (hasSupervisor) {
    if (!EMAIL.test(row.supervisor_email as string)) return { ok: false, error: "supervisor_email" };
    const sb = b.supervisor_birthday;
    if (typeof sb !== "string" || !DATE.test(sb) || ageOn(sb, now) < 18) return { ok: false, error: "supervisor_birthday" };
    row.supervisor_birthday = sb;
  } else row.supervisor_birthday = null;

  for (const k of ["parent_signature", "supervisor_signature"]) {
    const v = b[k];
    if (v == null || v === "") { row[k] = null; continue; }
    if (typeof v !== "string" || v.length > U18_LIMITS.signature || !SIG.test(v) || !hasImageMagic(v)) return { ok: false, error: k };
    if (k === "supervisor_signature" && !hasSupervisor) return { ok: false, error: k };
    row[k] = v;
  }
  row.has_signature = !!row.parent_signature;
  row.has_supervisor_signature = !!row.supervisor_signature;
  row.accept_newsletter = b.accept_newsletter === true;
  return { ok: true, row };
}

/** Published events stay selectable until 2 days after their (end) date; generous so Berlin-time edge cases never block guests. */
export function isEventOpenForU18(ev: { is_published: boolean | null; date: string; end_date?: string | null }, now = Date.now()): boolean {
  if (!ev.is_published) return false;
  const last = Date.parse(String(ev.end_date || ev.date).slice(0, 10) + "T00:00:00Z");
  return Number.isFinite(last) && last + 2 * 86400_000 > now;
}
