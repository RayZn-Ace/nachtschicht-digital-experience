// Test-only: In-Memory-Nachbau von cost_guard_take (gleiche Semantik wie die Migration, mit stellbarer Uhr) hinter der
// REST-Adresse, die der echte Handler aufruft. Jeder Anbieteraufruf wird mitgeschrieben und nie wirklich ausgeführt.
// deno-lint-ignore-file no-explicit-any
import { installFetch, json, type Route } from "./testHarness.ts";

export function costGuardWorld(route: Route = () => json({ error: "unexpected" }, 599), opts: { broken?: boolean } = {}) {
  const buckets = new Map<string, { start: number; hits: number }>(), alerts = new Map<string, { hits: number; notified: boolean }>();
  const w = { now: Date.UTC(2026, 11, 31, 22, 0, 0), broken: !!opts.broken, disabled: new Set<string>(), buckets, alerts, takes: 0 };
  const take = (name: string, slots: any[]) => {
    w.takes++;
    if (w.disabled.has(name)) return { ok: false, scope: "disabled", retry_after: 3600, notify: false };
    for (const s of slots) {
      const k = `${name}:${s.scope}:${s.window}:${s.key ?? ""}`;
      let b = buckets.get(k);
      if (!b || b.start <= w.now - s.window * 1000) { b = { start: w.now, hits: 0 }; buckets.set(k, b); }
      b.hits++;
      if (b.hits > s.limit) {
        const ak = `${name}:${s.scope}:${new Date(w.now).toISOString().slice(0, 10)}`;
        const a = alerts.get(ak) ?? { hits: 0, notified: false };
        a.hits++; const notify = !!s.alert && !a.notified; if (notify) a.notified = true; alerts.set(ak, a);
        return { ok: false, scope: s.scope, retry_after: Math.max(1, Math.ceil((b.start + s.window * 1000 - w.now) / 1000)), notify };
      }
    }
    return { ok: true };
  };
  const f = installFetch(async (url, init) => {
    if (url.pathname === "/rest/v1/rpc/cost_guard_take") {
      if (w.broken) return json({ code: "XX000", message: "down" }, 500);
      const b = JSON.parse(String(init.body));
      return json(take(b.p_service, b.p_slots));
    }
    if (url.pathname === "/rest/v1/invoice_config") return json({ email: "betrieb@example.invalid" });
    return await route(url, init);
  });
  const to = (host: string) => f.calls.filter((c) => c.url.host === host);
  return Object.assign(w, { f, to, restore: f.restore, advance: (s: number) => { w.now += s * 1000; } });
}
export const post = (h: (r: Request) => Promise<Response>, body: unknown, headers: Record<string, string> = {}) =>
  h(new Request("https://fn.test/x", { method: "POST", headers: { "Content-Type": "application/json", "cf-connecting-ip": "203.0.113.5", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }));
