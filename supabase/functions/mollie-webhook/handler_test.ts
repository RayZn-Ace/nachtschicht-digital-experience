// Real mollie-webhook handler with all outbound calls mocked (Mollie, database REST, send-booking-email). No real payments/mails.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { captureConsole, eqParam, installFetch, json, loadHandler } from "../_shared/testHarness.ts";

const SVC = "svc_SYNTHETIC_SERVICE_KEY";
const EMAIL = "guest@example.invalid";
Deno.env.set("MOLLIE_API_KEY", "test_SYNTHETIC_MOLLIE");
Deno.env.set("SUPABASE_URL", "https://db.test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", SVC);
const handler = await loadHandler("../mollie-webhook/index.ts");

type Mail = "ok" | "http500" | "network" | "hang";
function world(bookingStatus: string, paymentStatus: string, mail: Mail = "ok") {
  const booking = { id: "b1", status: bookingStatus, booking_type: "guaranteed", user_email: EMAIL };
  const f = installFetch((url, init) => {
    if (url.host === "api.mollie.com") return json({ id: "tr_test1234", status: paymentStatus, amount: { value: "52.13", currency: "EUR" }, metadata: { type: "lounge_booking", booking_id: "b1" } });
    if (url.pathname === "/rest/v1/lounge_bookings" && init.method === "PATCH") {
      const want = eqParam(url, "status");
      if (eqParam(url, "id") !== booking.id || (want && booking.status !== want)) return json([]);
      Object.assign(booking, JSON.parse(String(init.body)));
      return json([{ id: booking.id }]);
    }
    if (url.pathname === "/rest/v1/lounge_bookings") return json({ id: booking.id, booking_type: booking.booking_type });
    if (url.pathname === "/functions/v1/send-booking-email") {
      if (mail === "http500") return new Response(`boom ${SVC} ${EMAIL}`, { status: 500 });
      if (mail === "network") throw new TypeError(`connect failed ${SVC}`);
      if (mail === "hang") return new Promise<Response>((_, rej) => init.signal?.addEventListener("abort", () => rej(init.signal!.reason)));
      return json({ success: true });
    }
    if (url.pathname === "/functions/v1/create-lounge-invoice") return json({ ok: true });
    return json({ error: `unexpected ${url}` }, 599);
  });
  const mails = () => f.calls.filter((c) => c.url.pathname === "/functions/v1/send-booking-email");
  return { booking, f, mails };
}
const callback = () => handler(new Request("https://fn.test/mollie-webhook", { method: "POST", body: new URLSearchParams({ id: "tr_test1234" }) }));

Deno.test("failed payment on pending booking: cancels once and sends exactly one service-authorised payment_failed mail", async () => {
  const w = world("pending", "failed");
  try {
    const r = await callback(); await r.text();
    assertEquals(r.status, 200);
    assertEquals(w.booking.status, "cancelled");
    assertEquals(w.mails().length, 1);
    assertEquals(JSON.parse(w.mails()[0].body), { booking_id: "b1", payment_failed: true });
    assertEquals(w.mails()[0].headers.get("authorization"), `Bearer ${SVC}`);
  } finally { w.f.restore(); }
});

Deno.test("repeated and parallel callbacks: one transition, one mail, no retry", async () => {
  const w = world("pending", "canceled");
  try {
    const rs = await Promise.all([callback(), callback(), callback()]);
    for (const r of rs) { assertEquals(r.status, 200); await r.text(); }
    const r4 = await callback(); await r4.text();
    assertEquals(w.mails().length, 1);
    assertEquals(w.f.calls.filter((c) => c.method === "PATCH").length, 4);
  } finally { w.f.restore(); }
});

Deno.test("status protection: failed callback for a confirmed booking does not cancel and sends nothing", async () => {
  const w = world("confirmed", "expired");
  try {
    const r = await callback(); await r.text();
    assertEquals(r.status, 200);
    assertEquals(w.booking.status, "confirmed");
    assertEquals(w.mails().length, 0);
  } finally { w.f.restore(); }
});

for (const mode of ["http500", "network"] as const) {
  Deno.test(`mail ${mode}: webhook still answers 200, one attempt, redacted log`, async () => {
    const w = world("pending", "failed", mode);
    const c = captureConsole();
    try {
      const r = await callback(); await r.text();
      assertEquals(r.status, 200);
      assertEquals(w.mails().length, 1);
      const log = c.lines.join("\n");
      assert(log.includes("payment_failed mail not sent for booking b1"), log);
      assert(!log.includes(SVC) && !log.includes(EMAIL), "log must be redacted");
    } finally { c.restore(); w.f.restore(); }
  });
}

Deno.test("hanging mail call is bounded by the helper timeout and reported, not retried", async () => {
  const w = world("pending", "failed", "hang");
  const c = captureConsole();
  try {
    const t = Date.now();
    const r = await callback(); await r.text();
    assertEquals(r.status, 200);
    assert(Date.now() - t < 12000);
    assertEquals(w.mails().length, 1);
    assert(c.lines.join("\n").includes("timeout"), c.lines.join("\n"));
  } finally { c.restore(); w.f.restore(); }
});

Deno.test("invalid payment id is rejected without any outbound call", async () => {
  const w = world("pending", "failed");
  try {
    const r = await handler(new Request("https://fn.test", { method: "POST", body: new URLSearchParams({ id: "../x" }) })); await r.text();
    assertEquals(r.status, 400);
    assertEquals(w.f.calls.length, 0);
  } finally { w.f.restore(); }
});
