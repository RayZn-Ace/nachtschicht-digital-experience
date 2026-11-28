// Real send-booking-email handler with auth, database REST and Resend mocked. No real mails.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { eqParam, installFetch, json, loadHandler } from "../_shared/testHarness.ts";

const SVC = "svc_SYNTHETIC_SERVICE_KEY";
Deno.env.set("SUPABASE_URL", "https://db.test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", SVC);
Deno.env.set("RESEND_API_KEY", "re_SYNTHETIC");
const handler = await loadHandler("../send-booking-email/index.ts");

type Resend = "ok" | "http422" | "network";
function world(resend: Resend = "ok", bookingStatus = "cancelled") {
  const f = installFetch(async (url, init) => {
    if (url.pathname === "/auth/v1/user") {
      const t = init.headers.get("authorization")?.replace("Bearer ", "");
      if (t === "user_tok") return json({ id: "u-user", aud: "authenticated" });
      if (t === "admin_tok") return json({ id: "u-admin", aud: "authenticated" });
      return json({ msg: "invalid JWT" }, 401);
    }
    if (url.pathname === "/rest/v1/rpc/has_role") return json(JSON.parse(String(init.body))._user_id === "u-admin");
    if (url.pathname === "/rest/v1/lounge_bookings") {
      if (eqParam(url, "id") !== "b1") return json({ code: "PGRST116", message: "0 rows" }, 406);
      return json({ user_email: "guest@example.invalid", user_name: "<img src=x onerror=alert(1)>", guest_count: 4, status: bookingStatus, lounges: { name: "VIP <b>" }, events: { title: "Party & \"Co\"" } });
    }
    if (url.host === "api.resend.com") {
      if (resend === "network") throw new TypeError("resend down");
      if (resend === "http422") return json({ name: "validation_error", message: "bad" }, 422);
      return json({ id: "email_synthetic" });
    }
    return json({ error: `unexpected ${url}` }, 599);
  });
  const sends = () => f.calls.filter((c) => c.url.host === "api.resend.com");
  return { f, sends };
}
const call = (token: string | null, body: unknown) => handler(new Request("https://fn.test/send-booking-email", {
  method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body),
}));
const direct = { to: "victim@example.invalid", userName: "x", status: "confirmed", loungeName: "L", eventName: "E", guestCount: 1 };

for (const [label, token] of [["anon (no token)", null], ["invalid token", "garbage"], ["authenticated non-admin", "user_tok"]] as const) {
  Deno.test(`${label} is forbidden and sends nothing (no open relay)`, async () => {
    const w = world();
    try {
      const r = await call(token, direct); await r.text();
      assertEquals(r.status, 403);
      assertEquals(w.sends().length, 0);
    } finally { w.f.restore(); }
  });
}

Deno.test("service key + booking_id + payment_failed: one mail, payment_failed wording, values escaped in HTML", async () => {
  const w = world();
  try {
    const r = await call(SVC, { booking_id: "b1", payment_failed: true });
    assertEquals(r.status, 200); await r.text();
    assertEquals(w.sends().length, 1);
    const m = JSON.parse(w.sends()[0].body);
    assertEquals(m.to, ["guest@example.invalid"]);
    assert(m.subject.includes("Zahlung nicht abgeschlossen"));
    assert(m.html.includes("&lt;img src=x onerror=alert(1)&gt;") && !m.html.includes("<img src=x"));
    assert(m.html.includes("VIP &lt;b&gt;") && m.html.includes("Party &amp; &quot;Co&quot;"));
  } finally { w.f.restore(); }
});

Deno.test("admin cannot trigger payment_failed wording (service-only); falls back to rejected", async () => {
  const w = world();
  try {
    const r = await call("admin_tok", { booking_id: "b1", payment_failed: true });
    assertEquals(r.status, 200); await r.text();
    const m = JSON.parse(w.sends()[0].body);
    assert(m.subject.includes("abgelehnt") && !m.subject.includes("Zahlung"));
  } finally { w.f.restore(); }
});

Deno.test("unknown booking: 404, no mail", async () => {
  const w = world();
  try {
    const r = await call(SVC, { booking_id: "nope", payment_failed: true }); await r.text();
    assertEquals(r.status, 404);
    assertEquals(w.sends().length, 0);
  } finally { w.f.restore(); }
});

Deno.test("Resend HTTP error: 400 to caller, exactly one attempt", async () => {
  const w = world("http422");
  try {
    const r = await call(SVC, { booking_id: "b1", payment_failed: true }); await r.text();
    assertEquals(r.status, 400);
    assertEquals(w.sends().length, 1);
  } finally { w.f.restore(); }
});

Deno.test("Resend network error: 500 to caller, exactly one attempt", async () => {
  const w = world("network");
  try {
    const r = await call(SVC, { booking_id: "b1", payment_failed: true }); await r.text();
    assertEquals(r.status, 500);
    assertEquals(w.sends().length, 1);
  } finally { w.f.restore(); }
});
