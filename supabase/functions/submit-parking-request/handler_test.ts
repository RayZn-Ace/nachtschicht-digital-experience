// Real submit-parking-request and resend-parking-mail handlers; auth, database REST, storage and Resend are faked.
// No real mails, no real data.
// deno-lint-ignore-file no-explicit-any
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { installFetch, json, loadHandler } from "../_shared/testHarness.ts";
import { addDays, berlinParts } from "../_shared/parkingRules.ts";

const SVC = "svc_SYNTHETIC_SERVICE_KEY";
Deno.env.set("SUPABASE_URL", "https://db.test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", SVC);
Deno.env.set("RESEND_API_KEY", "re_SYNTHETIC");
const submit = await loadHandler("../submit-parking-request/index.ts");
const resendHandler = await loadHandler("../resend-parking-mail/index.ts");

type Mode = "ok" | "http422" | "http500" | "network";
function world(opts: { resend?: Mode; rateLimited?: boolean; storageFails?: boolean } = {}) {
  const rows = new Map<string, any>(), uploads: { path: string; type: string | null; size: number }[] = [];
  const w = { rows, uploads, resend: opts.resend ?? "ok" as Mode, f: null as any, sends: () => w.f.calls.filter((c: any) => c.url.host === "api.resend.com") };
  w.f = installFetch(async (url, init) => {
    const body = () => JSON.parse(String(init.body || "{}"));
    if (url.pathname === "/auth/v1/user") {
      const t = init.headers.get("authorization")?.replace("Bearer ", "");
      return t === "user_tok" ? json({ id: "u-user", aud: "authenticated" }) : t === "admin_tok" ? json({ id: "u-admin", aud: "authenticated" }) : json({ msg: "invalid JWT" }, 401);
    }
    if (url.pathname === "/rest/v1/rpc/has_role") return json(body()._user_id === "u-admin");
    if (url.pathname === "/rest/v1/rpc/submit_parking_request") {
      if (opts.rateLimited) return json({ status: "rate_limited" });
      const r = body().p_row;
      const dup = [...rows.values()].find((x) => x.case_key === r.case_key && x.decision === "eligible");
      if (r.decision === "eligible" && dup) return json({ status: "duplicate", mail_status: dup.mail_status });
      rows.set(r.id, { ...r, mail_status: r.decision === "eligible" ? "pending" : "not_eligible", mail_attempts: 0, mail_key_gen: 0, mail_key_started_at: null });
      return json({ status: "ok", id: r.id });
    }
    if (url.pathname === "/rest/v1/rpc/claim_parking_mail") {
      const { p_id, p_resend } = body(), r = rows.get(p_id);
      if (!r || r.decision !== "eligible" || !(r.mail_status === "pending" || (p_resend && r.mail_status === "failed"))) return json([]);
      Object.assign(r, { mail_status: "sending", mail_attempts: r.mail_attempts + 1, mail_key_started_at: r.mail_key_started_at ?? "now" });
      return json([r]);
    }
    if (url.pathname === "/rest/v1/parking_requests" && init.method === "PATCH") {
      const r = rows.get(url.searchParams.get("id")!.replace("eq.", "")), st = url.searchParams.get("mail_status")?.replace("eq.", "");
      if (r && (!st || r.mail_status === st)) Object.assign(r, body());
      return new Response(null, { status: 204 });
    }
    if (url.pathname.startsWith("/storage/v1/object/parking-uploads/")) {
      if (opts.storageFails) return json({ error: "boom" }, 500);
      uploads.push({ path: url.pathname.split("/parking-uploads/")[1], type: init.headers.get("content-type"), size: (init.body as any)?.size ?? (init.body as any)?.byteLength ?? -1 });
      return json({ Key: "x" });
    }
    if (url.host === "api.resend.com") {
      if (w.resend === "network") throw new TypeError("resend down");
      if (w.resend === "http422") return json({ name: "validation_error" }, 422);
      if (w.resend === "http500") return json({ name: "internal" }, 500);
      return json({ id: "email_synthetic_1" });
    }
    return json({ error: `unexpected ${init.method} ${url}` }, 599);
  });
  return w;
}

const visit = addDays(berlinParts(Date.now()).date, -5);
const base: Record<string, string> = { first_name: "Mia", last_name: "Muster", email: "mia@example.invalid", case_number: "syn-2026/0001", license_plate: "KL-NS 123", plate_country: "DE",
  location_confirmed: "yes", guest_confirmed: "yes", privacy_accepted: "yes", visit_date: visit, entry_date: visit, entry_time: "22:30", duration: "04:10" };
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 0xff, 0xd9]);
const PDF = new TextEncoder().encode("%PDF-1.7\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
async function post(over: Record<string, string> = {}, file?: { bytes: Uint8Array; name: string; type: string }) {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ ...base, ...over })) fd.set(k, v);
  if (file) fd.set("file", new File([file.bytes as unknown as BlobPart], file.name, { type: file.type }));
  const r = await submit(new Request("https://fn.test/submit-parking-request", { method: "POST", body: fd }));
  return { status: r.status, body: await r.json() };
}
const resend = async (token: string | null, id: unknown) => {
  const r = await resendHandler(new Request("https://fn.test/resend-parking-mail", { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ id }) }));
  return { status: r.status, body: await r.json() };
};
const only = (w: any) => [...w.rows.values()][0];

Deno.test("eligible request: stored, one mail to the fixed recipient, exact success message, letter not forwarded", async () => {
  const w = world();
  try {
    const r = await post({}, { bytes: JPG, name: "brief.jpg", type: "image/jpeg" });
    assertEquals(r.status, 200);
    assertEquals(r.body, { status: "sent", message: "Ihre Angaben erfüllen die Bedingungen. Wir haben BetterPark um Stornierung gebeten." });
    assertEquals(w.sends().length, 1);
    const call = w.sends()[0], m = JSON.parse(call.body), row = only(w);
    assertEquals(m.to, ["support@betterpark.de"]);
    assertEquals(m.from, "Nachtschicht Kaiserslautern <noreply@nachtschicht-kaiserslautern.app>");
    assertEquals(Object.keys(m).sort(), ["from", "html", "reply_to", "subject", "text", "to"]); // no attachments, cc, bcc
    assertEquals(m.subject, "Bitte um Stornierung – Aktenzeichen SYN-2026/0001 – Nachtschicht Kaiserslautern");
    assertEquals(call.headers.get("idempotency-key"), `parking-${row.id}-0`);
    assertEquals([row.decision, row.mail_status, row.mail_provider_id, row.mail_error], ["eligible", "sent", "email_synthetic_1", null]);
    assert(Date.parse(row.mail_sent_at) > 0);
    assertEquals(w.uploads.length, 1);
    assert(w.uploads[0].path.startsWith(`${row.id}/`) && w.uploads[0].path.endsWith(".jpg") && !w.uploads[0].path.includes("brief"));
    assertEquals([row.file_mime, row.file_size], ["image/jpeg", JPG.length]);
  } finally { w.f.restore(); }
});

Deno.test("guest input cannot set recipients or headers: unknown fields are form errors, nothing stored or sent", async () => {
  const w = world();
  try {
    const r = await post({ to: "evil@example.invalid", bcc: "evil@example.invalid" });
    assertEquals(r.status, 400);
    assertEquals(Object.keys(r.body.fields).sort(), ["bcc", "to"]);
    const r2 = await post({ email: "mia@example.invalid\r\nBcc: evil@example.invalid" });
    assertEquals([r2.status, Object.keys(r2.body.fields)], [400, ["email"]]);
    assertEquals([w.rows.size, w.sends().length], [0, 0]);
  } finally { w.f.restore(); }
});

Deno.test("sample letter (15:08 + 4:10) is stored as rejected with the concrete reason and no mail", async () => {
  const w = world();
  try {
    const r = await post({ entry_time: "15:08", duration: "4:10" });
    assertEquals(r.status, 200);
    assertEquals([r.body.status, r.body.message], ["rejected", "Ihre Angaben erfüllen die Parkbedingungen für eine Stornierungsanfrage nicht"]);
    assert(r.body.reasons.length === 1 && r.body.reasons[0].includes("15:08 Uhr") && r.body.reasons[0].includes("vor 19:00 Uhr"));
    assertEquals([only(w).decision, only(w).mail_status, w.sends().length], ["rejected", "not_eligible", 0]);
  } finally { w.f.restore(); }
});

for (const [mode, error, gen] of [["http422", "http_422", 1], ["http500", "http_500", 0], ["network", "network_error", 0]] as const) {
  Deno.test(`eligible but provider ${mode}: recorded, truthfully reported as not confirmed, never marked sent, single attempt`, async () => {
    const w = world({ resend: mode });
    try {
      const r = await post();
      assertEquals([r.status, r.body.status], [200, "recorded_unsent"]);
      assert(r.body.message.includes("noch nicht bestätigt") && !r.body.message.includes("um Stornierung gebeten"));
      const row = only(w);
      assertEquals([row.mail_status, row.mail_error, row.mail_key_gen, row.mail_sent_at ?? null, w.sends().length], ["failed", error, gen, null, 1]);
    } finally { w.f.restore(); }
  });
}

Deno.test("missing mail key is a visible configuration failure, not a sent mail", async () => {
  const w = world();
  Deno.env.delete("RESEND_API_KEY");
  try {
    const r = await post();
    assertEquals([r.body.status, only(w).mail_status, only(w).mail_error, w.sends().length], ["recorded_unsent", "failed", "config_missing_mail_key", 0]);
  } finally { Deno.env.set("RESEND_API_KEY", "re_SYNTHETIC"); w.f.restore(); }
});

Deno.test("damaged, mislabelled or oversized uploads are correctable form errors; no file is fine", async () => {
  const w = world();
  try {
    for (const bytes of [PDF, JPG.subarray(0, 8), new TextEncoder().encode("<html><script>1</script></html>"), new Uint8Array(0)]) {
      const r = await post({}, { bytes, name: "brief.pdf", type: "application/pdf" });
      assertEquals(r.status, 400);
      assert(r.body.fields.file.includes("beschädigt"));
    }
    const big = new Uint8Array(8 * 1024 * 1024 + 1); big.set(JPG);
    assert((await post({}, { bytes: big, name: "b.pdf", type: "application/pdf" })).body.fields.file.includes("8 MB"));
    assertEquals([w.rows.size, w.uploads.length, w.sends().length], [0, 0, 0]);
    assertEquals((await post()).body.status, "sent");
    assertEquals(only(w).file_path ?? null, null);
  } finally { w.f.restore(); }
});

Deno.test("storage failure does not block the request and is reported", async () => {
  const w = world({ storageFails: true });
  try {
    const r = await post({}, { bytes: JPG, name: "b.jpg", type: "image/jpeg" });
    assertEquals(r.body.status, "sent");
    assert(r.body.file_note.includes("nicht gespeichert"));
  } finally { w.f.restore(); }
});

Deno.test("repeated and parallel submissions for one Aktenzeichen send exactly one mail", async () => {
  const w = world();
  try {
    const res = await Promise.all([post(), post({ case_number: "SYN 2026/0001" }), post()]);
    assertEquals(res.map((r) => r.status).sort(), [200, 409, 409]);
    const again = await post();
    assertEquals([again.status, again.body.status], [409, "duplicate"]);
    assert(again.body.message.includes("bereits eine Stornierungsanfrage an BetterPark gesendet"));
    assertEquals([w.sends().length, w.rows.size], [1, 1]);
  } finally { w.f.restore(); }
});

Deno.test("rate limit and missing fields", async () => {
  const w = world({ rateLimited: true });
  try {
    assertEquals((await post()).status, 429);
    const r = await post({ duration: "", first_name: "" });
    assertEquals([r.status, Object.keys(r.body.fields).sort()], [400, ["duration", "first_name"]]);
    assertEquals([w.rows.size, w.sends().length], [0, 0]);
  } finally { w.f.restore(); }
});

Deno.test("resend: only admins; only accepted unsent requests; unclear retry keeps the key, definite refusal gets a new one", async () => {
  const w = world({ resend: "network" });
  try {
    await post(); await post({ case_number: "SYN-REJ-1", entry_time: "15:08" });
    const [el, rej] = [...w.rows.values()];
    for (const t of [null, "garbage", "user_tok"]) assertEquals((await resend(t, el.id)).status, 403);
    assertEquals((await resend("admin_tok", "not-a-uuid")).status, 400);
    assertEquals((await resend("admin_tok", rej.id)).status, 409);
    assertEquals((await resend("admin_tok", crypto.randomUUID())).status, 409);
    assertEquals(w.sends().length, 1);

    w.resend = "http422";
    const f = await resend("admin_tok", el.id);
    assertEquals([f.status, f.body], [502, { status: "failed", error: "http_422" }]);
    w.resend = "ok";
    const ok = await resend("admin_tok", el.id);
    assertEquals([ok.status, ok.body.status, el.mail_status, el.mail_attempts], [200, "sent", "sent", 3]);
    assertEquals(w.sends().map((c: any) => c.headers.get("idempotency-key")), [`parking-${el.id}-0`, `parking-${el.id}-0`, `parking-${el.id}-1`]);
    assertEquals((await resend("admin_tok", el.id)).status, 409); // already sent
    assertEquals(w.sends().length, 3);
    for (const c of w.sends()) assertEquals(JSON.parse(c.body).to, ["support@betterpark.de"]);
  } finally { w.f.restore(); }
});
