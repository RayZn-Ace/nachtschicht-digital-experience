// @vitest-environment node
// Parking tables/functions from the exact migration SQL, in an isolated loopback PostgreSQL only.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { readFileSync, readdirSync } from "node:fs";

const url = process.env.HOLD_TEST_DATABASE_URL;
if (url && (new URL(url).hostname !== "127.0.0.1" || new URL(url).port !== "55439")) throw new Error("Only isolated loopback database allowed");
const db = postgres(url ?? "postgres://nobody@127.0.0.1:55439/postgres", { max: 12, onnotice: () => {} });
const admin = "30000000-0000-0000-0000-000000000001", user = "30000000-0000-0000-0000-000000000002";
const migrations = readdirSync("drizzle/migrations").filter((f) => /_parking_.*\.sql$/.test(f)).sort();

let n = 0;
const row = (over: Record<string, unknown> = {}) => ({ first_name: "S", last_name: "Y", email: "synthetic@example.invalid", case_number: `SYN-${++n}`, case_key: `SYN${n}`,
  license_plate: "KL X 1", location_label: "Synthetic", location_confirmed: true, visit_date: "2026-12-11", guest_confirmed: true,
  entry_at: "2026-12-11T21:00:00Z", exit_at: "2026-12-12T02:00:00Z", exit_source: "duration", decision: "eligible", ...over });
const submit = async (r: Record<string, unknown>, emailKey = `e${n}`) =>
  (await db`SELECT public.submit_parking_request(${db.json(r as never)}::jsonb, ${emailKey}, ${"ip" + n}) r`)[0].r as { status: string; id?: string; mail_status?: string };
const claim = async (id: string, resend: boolean) => (await db`SELECT id FROM public.claim_parking_mail(${id}, ${resend})`).length;
async function as(role: string, sub: string | null, fn: (sql: postgres.TransactionSql) => Promise<unknown>) {
  try {
    return await db.begin(async (sql) => {
      await sql.unsafe(`SET LOCAL ROLE ${role}`);
      await sql`SELECT set_config('request.jwt.claim.sub', ${sub ?? ""}, true)`;
      const r = await fn(sql);
      throw { rollback: true, r };
    });
  } catch (e: any) { if (e?.rollback) return e.r; throw e; }
}

describe.skipIf(!url)("parking requests (isolated PostgreSQL)", () => {
  beforeAll(async () => {
    await db.unsafe(readFileSync("src/test/fixtures/u18_active_2026-11-28.sql", "utf8"));
    await db.unsafe(`CREATE SCHEMA storage; CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text);
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY; GRANT USAGE ON SCHEMA storage TO anon, authenticated; GRANT SELECT, INSERT ON storage.objects TO anon, authenticated;`);
    // Live default: new public tables are granted to anon/authenticated; the migrations must take that away again.
    await db.unsafe(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated`);
    expect(migrations.length).toBeGreaterThanOrEqual(2);
    for (const f of migrations) await db.unsafe(readFileSync(`drizzle/migrations/${f}`, "utf8"));
    await db`INSERT INTO public.user_roles(user_id, role) VALUES (${admin}, 'admin')`;
    await db`INSERT INTO storage.objects(bucket_id, name) VALUES ('parking-uploads', 'x/letter.pdf')`;
  });
  afterAll(async () => { await db.end(); });

  it("anon and non-admin users cannot read, write or call the functions; admins read only", async () => {
    const { id } = await submit(row());
    await expect(as("anon", null, (s) => s`SELECT id FROM public.parking_requests`)).rejects.toThrow(/permission denied/);
    expect(await as("authenticated", user, (s) => s`SELECT id FROM public.parking_requests`)).toHaveLength(0);
    expect((await as("authenticated", admin, (s) => s`SELECT id FROM public.parking_requests WHERE id = ${id!}`)) as unknown[]).toHaveLength(1);
    for (const [role, sub] of [["anon", null], ["authenticated", user], ["authenticated", admin]] as const) {
      await expect(as(role, sub, (s) => s`INSERT INTO public.parking_requests ${s(row({ exit_source: "exit", mail_status: "pending" }) as never)}`)).rejects.toThrow(/permission denied/);
      await expect(as(role, sub, (s) => s`UPDATE public.parking_requests SET mail_status = 'sent'`)).rejects.toThrow(/permission denied/);
      await expect(as(role, sub, (s) => s`DELETE FROM public.parking_requests`)).rejects.toThrow(/permission denied/);
      await expect(as(role, sub, (s) => s`SELECT public.submit_parking_request('{}'::jsonb, 'e', 'i')`)).rejects.toThrow(/permission denied/);
      await expect(as(role, sub, (s) => s`SELECT * FROM public.claim_parking_mail(${id!}, true)`)).rejects.toThrow(/permission denied/);
    }
  });

  it("table privileges are least-privilege despite the default grants", async () => {
    const privs = async (role: string) => (await db`SELECT p FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p WHERE has_table_privilege(${role}, 'public.parking_requests', p)`).map((x) => x.p);
    expect(await privs("anon")).toEqual([]);
    expect(await privs("authenticated")).toEqual(["SELECT"]);
    await expect(as("authenticated", admin, (s) => s`TRUNCATE public.parking_requests`)).rejects.toThrow(/permission denied/);
  });

  it("private uploads: only admins see objects, nobody but the service can add them", async () => {
    expect(await as("anon", null, (s) => s`SELECT name FROM storage.objects`)).toHaveLength(0);
    expect(await as("authenticated", user, (s) => s`SELECT name FROM storage.objects`)).toHaveLength(0);
    expect(await as("authenticated", admin, (s) => s`SELECT name FROM storage.objects`)).toHaveLength(1);
    await expect(as("authenticated", admin, (s) => s`INSERT INTO storage.objects(bucket_id, name) VALUES ('parking-uploads', 'a')`)).rejects.toThrow(/row-level security/);
  });

  it("concurrent submissions for one Aktenzeichen: exactly one accepted, rejected attempts never block", async () => {
    const r = row();
    expect((await submit({ ...r, decision: "rejected", decision_reasons: ["entry_before_window"] })).status).toBe("ok");
    const res = await Promise.all(Array.from({ length: 8 }, (_, i) => submit(r, `par${i}`)));
    expect(res.filter((x) => x.status === "ok")).toHaveLength(1);
    expect(res.filter((x) => x.status === "duplicate" && x.mail_status === "pending")).toHaveLength(7);
    expect((await submit({ ...r, decision: "rejected" })).status).toBe("ok");
    const rows = await db`SELECT decision, mail_status FROM public.parking_requests WHERE case_key = ${r.case_key} ORDER BY decision`;
    expect(rows.map((x) => `${x.decision}/${x.mail_status}`)).toEqual(["eligible/pending", "rejected/not_eligible", "rejected/not_eligible"]);
  });

  it("mail claim is atomic and resend only covers verifiably unsent states", async () => {
    const { id } = await submit(row());
    const rej = await submit(row({ decision: "rejected" }));
    expect(await claim(rej.id!, true)).toBe(0);
    const claims = await Promise.all(Array.from({ length: 8 }, () => claim(id!, false)));
    expect(claims.reduce((a, b) => a + b, 0)).toBe(1);
    expect(await claim(id!, true)).toBe(0); // fresh 'sending' is in progress
    await db`UPDATE public.parking_requests SET mail_claimed_at = now() - interval '6 minutes' WHERE id = ${id!}`;
    expect(await claim(id!, false)).toBe(0); // the public path never takes over
    expect(await claim(id!, true)).toBe(1);  // stale claim, idempotency key still valid
    await db`UPDATE public.parking_requests SET mail_status = 'failed', mail_error = 'timeout' WHERE id = ${id!}`;
    expect(await claim(id!, false)).toBe(0);
    await db`UPDATE public.parking_requests SET mail_key_started_at = now() - interval '24 hours' WHERE id = ${id!}`;
    expect(await claim(id!, true)).toBe(0);  // unclear attempt outside the key window: not safely repeatable
    await db`UPDATE public.parking_requests SET mail_key_started_at = NULL, mail_key_gen = 1, mail_error = 'http_422' WHERE id = ${id!}`;
    expect(await claim(id!, true)).toBe(1);  // definite refusal: new attempt allowed
    await expect(db`UPDATE public.parking_requests SET mail_status = 'sent' WHERE id = ${id!}`).rejects.toThrow(/parking_sent_has_proof/);
    await db`UPDATE public.parking_requests SET mail_status = 'sent', mail_sent_at = now(), mail_provider_id = 'synthetic' WHERE id = ${id!}`;
    expect(await claim(id!, true)).toBe(0);
    expect((await db`SELECT mail_attempts FROM public.parking_requests WHERE id = ${id!}`)[0].mail_attempts).toBe(3);
  });

  it("existing hourly rate buckets limit one e-mail address", async () => {
    const res = [];
    for (let i = 0; i < 8; i++) res.push((await submit(row(), "same-mail")).status);
    expect(res).toEqual(["ok", "ok", "ok", "ok", "ok", "ok", "rate_limited", "rate_limited"]);
  });
});
