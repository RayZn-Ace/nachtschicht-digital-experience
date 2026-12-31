// @vitest-environment node
// Kostenschutz-Zähler aus exakt der Migrations-SQL, nur in isolierter Loopback-PostgreSQL. Keine Echtdaten.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { existsSync, readFileSync, readdirSync } from "node:fs";

const url = process.env.HOLD_TEST_DATABASE_URL;
if (url && (new URL(url).hostname !== "127.0.0.1" || new URL(url).port !== "55439")) throw new Error("Only isolated loopback database allowed");
const db = postgres(url ?? "postgres://nobody@127.0.0.1:55439/postgres", { max: 30, onnotice: () => {} });
const admin = "40000000-0000-0000-0000-000000000001", user = "40000000-0000-0000-0000-000000000002";
const applied = readdirSync("drizzle/migrations").find((f) => /_cost_guard\.sql$/.test(f));
const applied2 = readdirSync("drizzle/migrations").find((f) => /_cost_guard_storage_count\.sql$/.test(f));
const file2 = applied2 ? `drizzle/migrations/${applied2}` : "supabase/pending/20261231_cost_guard_storage_count.sql";
const file = applied ? `drizzle/migrations/${applied}` : "supabase/pending/20261231_cost_guard.sql";

type R = { ok: boolean; scope?: string; retry_after?: number; notify?: boolean };
const take = async (service: string, slots: unknown[]) => (await db`SELECT public.cost_guard_take(${service}, ${db.json(slots as never)}::jsonb) r`)[0].r as R;
type Ctx = { role: string; sub?: string | null; ip?: string; path?: string };
async function as<T>(c: Ctx, fn: (sql: postgres.TransactionSql) => Promise<T>, commit = false): Promise<T> {
  try {
    return await db.begin(async (sql) => {
      await sql`SELECT set_config('request.jwt.claims', ${JSON.stringify({ role: c.role, sub: c.sub ?? undefined })}, true),
        set_config('request.jwt.claim.sub', ${c.sub ?? ""}, true), set_config('request.headers', ${JSON.stringify(c.ip ? { "x-forwarded-for": `${c.ip}, 10.0.0.1` } : {})}, true),
        set_config('request.path', ${c.path ?? ""}, true)`;
      await sql.unsafe(`SET LOCAL ROLE ${c.role}`);
      const r = await fn(sql);
      if (commit) return r;
      throw { rollback: true, r };
    }) as T;
  } catch (e: any) { if (e?.rollback) return e.r; throw e; }
}
let n = 0;
const apply = (c: Ctx, email: string, table = "job_applications") => as(c, (s) => s.unsafe(`INSERT INTO public.${table}(email) VALUES ($1) RETURNING id`, [email]), true);

describe.skipIf(!url)("cost guard (isolated PostgreSQL)", () => {
  beforeAll(async () => {
    expect(existsSync(file)).toBe(true);
    await db.unsafe(readFileSync("src/test/fixtures/u18_active_2026-11-28.sql", "utf8"));
    await db.unsafe(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
      CREATE TABLE public.job_applications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text);
      CREATE TABLE public.reservations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text);
      CREATE TABLE public.lost_and_found(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text);
      CREATE TABLE public.newsletter_subscribers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text);
      GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
      CREATE SCHEMA storage;
      CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text, owner uuid, created_at timestamptz DEFAULT now());
      CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
      CREATE FUNCTION storage.extension(name text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT reverse(split_part(reverse(name), '.', 1)) $$;
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      GRANT USAGE ON SCHEMA storage TO anon, authenticated; GRANT SELECT, INSERT ON storage.objects TO anon, authenticated;
      CREATE POLICY "Anyone can upload applicant photos" ON storage.objects FOR INSERT TO anon, authenticated WITH CHECK (bucket_id = 'avatars');
      CREATE POLICY "Users can upload own avatar" ON storage.objects FOR INSERT TO public WITH CHECK (bucket_id = 'avatars');`);
    await db.unsafe(readFileSync(file, "utf8"));
    await db.unsafe(readFileSync(file2, "utf8"));
    await db`INSERT INTO public.user_roles(user_id, role) VALUES (${admin}, 'admin')`;
  });
  afterAll(async () => { await db.end(); });

  it("allows up to the limit, refuses the next call with scope and Retry-After, and resets after the window", async () => {
    const slot = [{ scope: "origin", key: "a", limit: 3, window: 60 }];
    for (let i = 0; i < 3; i++) expect((await take("t_limit", slot)).ok).toBe(true);
    const r = await take("t_limit", slot);
    expect(r).toMatchObject({ ok: false, scope: "origin", notify: false });
    expect(r.retry_after).toBeGreaterThan(0); expect(r.retry_after).toBeLessThanOrEqual(60);
    expect((await take("t_limit", [{ ...slot[0], key: "b" }])).ok).toBe(true); // anderer Anrufer nicht betroffen
    await db`UPDATE public.cost_guard_buckets SET window_start = now() - interval '61 seconds' WHERE bucket LIKE 't_limit:origin:60:a'`;
    expect((await take("t_limit", slot)).ok).toBe(true);
  });

  it("a blocked caller does not consume the service quota", async () => {
    const slots = (k: string) => [{ scope: "origin", key: k, limit: 1, window: 60 }, { scope: "service", limit: 3, window: 3600 }];
    expect((await take("t_order", slots("x"))).ok).toBe(true);
    for (let i = 0; i < 10; i++) expect((await take("t_order", slots("x"))).scope).toBe("origin");
    expect((await take("t_order", slots("y"))).ok).toBe(true);
    expect((await take("t_order", slots("z"))).ok).toBe(true);
    expect((await take("t_order", slots("w"))).scope).toBe("service");
  });

  it("is atomic under 60 simultaneous calls: exactly the limit passes", async () => {
    const res = await Promise.all(Array.from({ length: 60 }, () => take("t_parallel", [{ scope: "service", limit: 20, window: 3600 }])));
    expect(res.filter((r) => r.ok)).toHaveLength(20);
  });

  it("venue rush: many guests behind one shared address stay within a generous origin limit while each target stays bounded", async () => {
    const slots = (mail: string) => [{ scope: "target", key: mail, limit: 15, window: 3600 }, { scope: "origin", key: "club-wlan", limit: 120, window: 3600 }];
    const res = await Promise.all(Array.from({ length: 100 }, (_, i) => take("t_rush", slots(`guest${i}`))));
    expect(res.every((r) => r.ok)).toBe(true);
  });

  it("override and switch affect only the named service", async () => {
    await db`INSERT INTO public.cost_guard_limits(key, max_hits) VALUES ('t_cfg:service:3600', 1)`;
    const s = [{ scope: "service", limit: 100, window: 3600 }];
    expect((await take("t_cfg", s)).ok).toBe(true);
    expect((await take("t_cfg", s)).ok).toBe(false);
    await db`INSERT INTO public.cost_guard_limits(key, enabled) VALUES ('t_off', false)`;
    expect(await take("t_off", s)).toMatchObject({ ok: false, scope: "disabled" });
    expect((await take("t_other", s)).ok).toBe(true);
    expect(await db`SELECT 1 FROM public.cost_guard_buckets WHERE bucket LIKE 't_off:%'`).toHaveLength(0);
  });

  it("deduplicates the warning: one notify per service, scope and day, denials are only counted", async () => {
    const s = [{ scope: "service", limit: 0, window: 3600, alert: true }];
    const res = [await take("t_alert", s), await take("t_alert", s), await take("t_alert", s)];
    expect(res.map((r) => r.notify)).toEqual([true, false, false]);
    const par = await Promise.all(Array.from({ length: 20 }, () => take("t_alert2", s)));
    expect(par.filter((r) => r.notify)).toHaveLength(1);
    const rows = await db`SELECT service, scope, hits FROM public.cost_guard_alerts WHERE service = 't_alert'`;
    expect(rows).toHaveLength(1); expect(rows[0].hits).toBe(3);
    expect(Object.keys((await db`SELECT * FROM public.cost_guard_alerts LIMIT 1`)[0]).sort()).toEqual(["day", "first_at", "hits", "last_at", "notified_at", "scope", "service"]);
  });

  it("rejects malformed slots", async () => {
    await expect(take("Bad Service!", [])).rejects.toThrow(/invalid_slots/);
    await expect(take("t_bad", [{ scope: "x", limit: 1, window: 0 }])).rejects.toThrow(/invalid_slot/);
  });

  it("counters, switches and helper functions are closed to anon and normal users; admins read alerts and manage limits", async () => {
    for (const c of [{ role: "anon" }, { role: "authenticated", sub: user }, { role: "authenticated", sub: admin }] as Ctx[]) {
      await expect(as(c, (s) => s`SELECT public.cost_guard_take('x', '[]'::jsonb)`)).rejects.toThrow(/permission denied/);
      await expect(as(c, (s) => s`SELECT * FROM public.cost_guard_buckets`)).rejects.toThrow(/permission denied/);
      await expect(as(c, (s) => s`TRUNCATE public.cost_guard_alerts`)).rejects.toThrow(/permission denied/);
      await expect(as(c, (s) => s`SELECT public.cost_guard_request_origin()`)).rejects.toThrow(/permission denied/);
    }
    await expect(as({ role: "anon" }, (s) => s`SELECT * FROM public.cost_guard_alerts`)).rejects.toThrow(/permission denied/);
    await expect(as({ role: "anon" }, (s) => s`SELECT * FROM public.cost_guard_limits`)).rejects.toThrow(/permission denied/);
    expect(await as({ role: "authenticated", sub: user }, (s) => s`SELECT * FROM public.cost_guard_alerts`)).toHaveLength(0);
    expect(await as({ role: "authenticated", sub: user }, (s) => s`SELECT * FROM public.cost_guard_limits`)).toHaveLength(0);
    await expect(as({ role: "authenticated", sub: user }, (s) => s`INSERT INTO public.cost_guard_limits(key, enabled) VALUES ('chat', false)`)).rejects.toThrow(/row-level security/);
    expect((await as({ role: "authenticated", sub: admin }, (s) => s`SELECT * FROM public.cost_guard_alerts`)).length).toBeGreaterThan(0);
    expect(await as({ role: "authenticated", sub: admin }, (s) => s`INSERT INTO public.cost_guard_limits(key, enabled) VALUES ('chat', false) RETURNING key`)).toHaveLength(1);
  });

  it("public form inserts are limited per target, per origin and per service; admins, server and internal SQL are exempt", async () => {
    const ip = "198.51.100.7";
    for (let i = 0; i < 3; i++) await apply({ role: "anon", ip }, "Same@Example.invalid ");
    await expect(apply({ role: "anon", ip: "198.51.100.8" }, "same@example.invalid")).rejects.toThrow(/rate_limited/);
    for (let i = 0; i < 7; i++) await apply({ role: "anon", ip }, `p${++n}@example.invalid`);
    await expect(apply({ role: "anon", ip }, `p${++n}@example.invalid`)).rejects.toThrow(/rate_limited/);
    await apply({ role: "anon", ip: "198.51.100.9" }, `p${++n}@example.invalid`); // andere Herkunft weiter möglich
    for (let i = 0; i < 5; i++) await apply({ role: "service_role", ip }, "same@example.invalid");
    for (let i = 0; i < 5; i++) await apply({ role: "authenticated", sub: admin, ip }, "same@example.invalid");
    for (let i = 0; i < 5; i++) await db`INSERT INTO public.job_applications(email) VALUES ('same@example.invalid')`;
    expect((await db`SELECT count(*)::int c FROM public.job_applications`)[0].c).toBe(3 + 7 + 1 + 15);
    // Ablehnung hinterlässt keine Zeile und erhöht den Zähler nicht über die Grenze.
    expect((await db`SELECT hits FROM public.cost_guard_buckets WHERE bucket LIKE 'form_jobs:origin:3600:%' ORDER BY hits DESC LIMIT 1`)[0].hits).toBe(10);
  });

  it("service ceiling for forms holds without any origin header and resets with the window", async () => {
    for (let i = 0; i < 60; i++) await apply({ role: "anon" }, `r${++n}@example.invalid`, "reservations");
    await expect(apply({ role: "anon" }, `r${++n}@example.invalid`, "reservations")).rejects.toThrow(/rate_limited/);
    await db`UPDATE public.cost_guard_buckets SET window_start = now() - interval '2 hours' WHERE bucket LIKE 'form_reservation:service:3600:%'`;
    await apply({ role: "anon" }, `r${++n}@example.invalid`, "reservations");
    await apply({ role: "anon" }, `l${++n}@example.invalid`, "lost_and_found"); // anderer Dienst unberührt
  });

  it("direct storage uploads are capped by counting stored files (survives the storage service's rolled-back permission probe)", async () => {
    const up = (c: Ctx, name: string, owner: string | null = null, commit = true) => as(c, (s) => s`INSERT INTO storage.objects(bucket_id, name, owner) VALUES ('avatars', ${name}, ${owner})`, commit);
    // Rechteprobe wie im Speicherdienst: Regel auswerten, zurückrollen, Datei danach mit Systemrechten anlegen.
    for (let i = 0; i < 60; i++) { await up({ role: "anon" }, `applicants/${i}.jpg`, null, false); await db`INSERT INTO storage.objects(bucket_id, name) VALUES ('avatars', ${`applicants/${i}.jpg`})`; }
    await expect(up({ role: "anon" }, "applicants/over.jpg", null, false)).rejects.toThrow(/row-level security/);
    await db`UPDATE storage.objects SET created_at = now() - interval '61 minutes' WHERE name LIKE 'applicants/%'`;
    await up({ role: "anon" }, "applicants/after-window.jpg");
    await expect(up({ role: "anon" }, "applicants/x/deep.jpg")).rejects.toThrow(/row-level security/);
    await expect(up({ role: "anon" }, "applicants/x.mp4")).rejects.toThrow(/row-level security/);
    await db`INSERT INTO public.cost_guard_limits(key, max_hits) VALUES ('upload_applicant:service:86400', 61)`;
    await expect(up({ role: "anon" }, "applicants/day-cap.jpg")).rejects.toThrow(/row-level security/);
    expect(await as({ role: "anon", path: "/rpc/cost_guard_storage_slot" }, async (s) => (await s`SELECT public.cost_guard_storage_slot('avatar_upload') r`)[0].r)).toBe(false);
    for (let i = 0; i < 20; i++) await up({ role: "authenticated", sub: user }, `${user}/a${i}.jpg`, user);
    await expect(up({ role: "authenticated", sub: user }, `${user}/over.jpg`, user)).rejects.toThrow(/row-level security/);
    await up({ role: "authenticated", sub: admin }, `${admin}/a.jpg`, admin);
    await expect(up({ role: "authenticated", sub: user }, `${admin}/foreign.jpg`, user)).rejects.toThrow(/row-level security/);
    await expect(up({ role: "anon" }, `${user}/anon.jpg`)).rejects.toThrow(/row-level security/);
    expect(await db`SELECT 1 FROM public.cost_guard_buckets WHERE bucket LIKE 'upload_%'`).toHaveLength(0);
  });
});
