// Kostenschutz: verteilte, atomare Zähler (RPC cost_guard_take) VOR jeder kostenwirksamen Arbeit.
// Reihenfolge der Slots: erst Ziel/Anrufer, dann Dienstkontingente. Es werden nur Hashes gezählt, nie Rohdaten.
// deno-lint-ignore-file no-explicit-any
export type Slot = { scope: string; key?: string | null; limit: number; window: number; alert?: boolean };
export type Guard = { ok: true } | { ok: false; scope: string; retryAfter: number };
export const MIN = 60, HOUR = 3600, DAY = 86400, MONTH = 30 * DAY;

export const origin = (key: string | null, limit: number, window: number): Slot => ({ scope: "origin", key, limit, window });
export const target = (key: string | null, limit: number, window: number): Slot => ({ scope: "target", key, limit, window });
export const user = (key: string | null, limit: number, window: number): Slot => ({ scope: "user", key, limit, window });
export const dedupe = (key: string | null, window: number): Slot => ({ scope: "dedupe", key, limit: 1, window });
/** Dienstkontingent: unabhängig von Herkunft und Konto, löst die (deduplizierte) interne Warnung aus. */
export const service = (limit: number, window: number): Slot => ({ scope: "service", limit, window, alert: true });

export async function hashKey(v: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 40);
}
/** Herkunft laut Plattform-Header (vom Client nicht frei wählbar: cf-connecting-ip), sonst erster Forwarded-Eintrag. Gehasht. */
export async function clientOrigin(req: Request): Promise<string | null> {
  const ip = (req.headers.get("cf-connecting-ip") || (req.headers.get("x-forwarded-for") || "").split(",")[0]).trim();
  return ip ? await hashKey(ip) : null;
}
export function isServiceCall(req: Request, serviceKey: string | undefined): boolean {
  return !!serviceKey && req.headers.get("authorization") === `Bearer ${serviceKey}`;
}

/** failOpen nur für Verkauf, Einlass und Zustellung bezahlter Bestellungen; teure optionale Dienste schließen bei Störung. */
export async function guard(admin: any, name: string, slots: Slot[], opts: { failOpen?: boolean } = {}): Promise<Guard> {
  const list = slots.filter((s) => s.scope === "service" || !!s.key).map((s) => ({ scope: s.scope, key: s.key ?? "", limit: s.limit, window: s.window, alert: !!s.alert }));
  let data: any = null, failed = false;
  try {
    const r = await admin.rpc("cost_guard_take", { p_service: name, p_slots: list });
    data = r.data; failed = !!r.error || typeof data?.ok !== "boolean";
    if (failed) console.error("cost guard unavailable", name, r.error?.code ?? "no_result");
  } catch (e) {
    failed = true; console.error("cost guard unavailable", name, e instanceof Error ? e.name : "error");
  }
  if (failed) return opts.failOpen ? { ok: true } : { ok: false, scope: "unavailable", retryAfter: 60 };
  if (data.ok) return { ok: true };
  if (data.notify) await notifyLimit(admin, name, String(data.scope));
  return { ok: false, scope: String(data.scope), retryAfter: Math.max(1, Number(data.retry_after) || 60) };
}

export function limited(g: { scope: string; retryAfter: number }, cors: Record<string, string>, message = "Zu viele Anfragen. Bitte später erneut versuchen."): Response {
  const off = g.scope === "disabled" || g.scope === "unavailable";
  return new Response(JSON.stringify({ error: off ? "Dieser Dienst ist vorübergehend nicht verfügbar." : message, status: "rate_limited", retry_after: g.retryAfter }), {
    status: off ? 503 : 429, headers: { ...cors, "Content-Type": "application/json", "Retry-After": String(g.retryAfter) } });
}

/** Liest höchstens maxBytes; 413 bei zu großer, 400 bei ungültiger Anfrage. */
export async function readJson(req: Request, maxBytes: number): Promise<{ ok: true; body: any } | { ok: false; status: 400 | 413 }> {
  if (Number(req.headers.get("content-length") ?? "0") > maxBytes) return { ok: false, status: 413 };
  let size = 0; const chunks: Uint8Array[] = [];
  const reader = req.body?.getReader();
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel().catch(() => {}); return { ok: false, status: 413 }; }
      chunks.push(value);
    }
  }
  const all = new Uint8Array(size); let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.byteLength; }
  try {
    const body = JSON.parse(new TextDecoder().decode(all));
    return body && typeof body === "object" ? { ok: true, body } : { ok: false, status: 400 };
  } catch { return { ok: false, status: 400 }; }
}
export const tooLarge = (status: 400 | 413, cors: Record<string, string>) =>
  new Response(JSON.stringify({ error: status === 413 ? "Anfrage zu groß" : "Ungültige Anfrage" }), { status, headers: { ...cors, "Content-Type": "application/json" } });

export const escapeHtml = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
export const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;

// Interne Warnung: höchstens einmal je Dienst, Grenzart und Tag (Entscheidung fällt atomar in der Datenbank), ein Versuch,
// feste Absender-/Empfängerlogik, keine personenbezogenen Daten im Text.
async function notifyLimit(admin: any, name: string, scope: string): Promise<void> {
  try {
    const key = Deno.env.get("RESEND_API_KEY");
    const { data: cfg } = await admin.from("invoice_config").select("email").limit(1).maybeSingle();
    if (!key || !cfg?.email || !EMAIL_RE.test(cfg.email)) { console.warn("cost guard warning not mailed", name, scope); return; }
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(5000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}`, "Idempotency-Key": `cost-guard-${name}-${scope}-${new Date().toISOString().slice(0, 10)}` },
      body: JSON.stringify({
        from: "Nachtschicht System <noreply@nachtschicht-kaiserslautern.app>", to: [cfg.email],
        subject: `Nachtschicht: Nutzungsgrenze erreicht (${name})`,
        text: `Der Dienst "${name}" hat heute seine Nutzungsgrenze (${scope}) erreicht und nimmt bis zum Ablauf des Zeitfensters keine weiteren Anfragen an.\n\n` +
          `Andere Dienste, Ticketverkauf und Einlass sind davon nicht betroffen. Diese Warnung kommt je Dienst höchstens einmal pro Tag.\n` +
          `Details ohne Personenbezug: Tabelle cost_guard_alerts. Grenzwerte und Abschaltung: Tabelle cost_guard_limits (siehe docs/kostenschutz-2026-12-31.md).`,
      }),
    });
    if (!res.ok) console.warn("cost guard warning mail failed", name, res.status);
    await res.body?.cancel().catch(() => {});
  } catch (e) { console.warn("cost guard warning mail failed", name, e instanceof Error ? e.name : "error"); }
}
