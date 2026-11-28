import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { notifyBookingMail } from "./bookingMailNotify.ts";

const secret = "sk_SYNTHETIC_SECRET";
function fake(impl: () => Promise<Response>) {
  const calls: RequestInit[] = [];
  const fn = ((_u: string, init: RequestInit) => { calls.push(init); return impl(); }) as unknown as typeof fetch;
  return { fn, calls };
}

Deno.test("ok response is awaited once", async () => {
  const f = fake(async () => new Response("{}", { status: 200 }));
  assertEquals(await notifyBookingMail(f.fn, "https://x", secret, { booking_id: "b", payment_failed: true }), { ok: true, status: 200 });
  assertEquals(f.calls.length, 1);
});

Deno.test("HTTP error is surfaced redacted, no retry", async () => {
  const f = fake(async () => new Response(`leak ${secret} user@example.invalid`, { status: 500 }));
  const r = await notifyBookingMail(f.fn, "https://x", secret, { booking_id: "b" });
  assertEquals(r, { ok: false, status: 500, error: "http_error" });
  assertEquals(JSON.stringify(r).includes(secret), false);
  assertEquals(f.calls.length, 1);
});

Deno.test("network error is surfaced as error class only, no retry", async () => {
  const f = fake(async () => { throw new TypeError(`connect failed Bearer ${secret}`); });
  const r = await notifyBookingMail(f.fn, "https://x", secret, { booking_id: "b" });
  assertEquals(r, { ok: false, error: "TypeError" });
  assertEquals(f.calls.length, 1);
});

Deno.test("hanging call is aborted after the bounded wait and reported as timeout, no retry", async () => {
  const calls: RequestInit[] = [];
  const fn = ((_u: string, init: RequestInit) => { calls.push(init); return new Promise<Response>((_, rej) => init.signal!.addEventListener("abort", () => rej(init.signal!.reason))); }) as unknown as typeof fetch;
  const t = Date.now();
  const r = await notifyBookingMail(fn, "https://x", secret, { booking_id: "b" }, 50);
  assertEquals(r, { ok: false, error: "timeout" });
  assertEquals(calls.length, 1);
  assertEquals(Date.now() - t < 2000, true);
});
