// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { readFileSync } from "node:fs";

const url = process.env.HOLD_TEST_DATABASE_URL;
if (url && (new URL(url).hostname !== "127.0.0.1" || new URL(url).port !== "55439")) throw new Error("Only isolated loopback database allowed");
const db = postgres(url ?? "postgres://nobody@127.0.0.1:55439/postgres", { max: 4 });
const event = "10000000-0000-0000-0000-0000000000aa";
const admin = "30000000-0000-0000-0000-000000000001";
const user = "30000000-0000-0000-0000-000000000002";
const form = { event_id: event, event_title: "Synthetic", parent_name: "P", parent_address: "A", parent_phone: "0", parent_birthday: "1980-01-01", minor_name: "M", minor_address: "A", minor_phone: "0", minor_birthday: "2010-01-01", parent_country: "Deutschland", minor_country: "Deutschland", email: "synthetic@example.invalid" };
const cols = Object.keys(form) as (keyof typeof form)[];

// Run statements as a PostgREST-like role inside a rolled-back transaction.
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
const directInsert = (sql: postgres.TransactionSql) => sql`INSERT INTO public.u18_forms ${sql(form as Record<string, string>, cols as string[])} RETURNING id`;
const policyCount = async () => Number((await db`SELECT count(*) c FROM pg_policies WHERE tablename='u18_forms' AND cmd='INSERT'`)[0].c);

async function denialSuite() {
  // anon: no table grants at all.
  await expect(as("anon", null, directInsert)).rejects.toThrow(/permission denied/);
  await expect(as("anon", null, (s) => s`SELECT id FROM public.u18_forms`)).rejects.toThrow(/permission denied/);
  await expect(as("anon", null, (s) => s`UPDATE public.u18_forms SET email='x@example.invalid'`)).rejects.toThrow(/permission denied/);
  await expect(as("anon", null, (s) => s`DELETE FROM public.u18_forms`)).rejects.toThrow(/permission denied/);
  // authenticated non-admin: no INSERT/UPDATE grant; SELECT/DELETE granted but RLS (admin-only) yields nothing.
  await expect(as("authenticated", user, directInsert)).rejects.toThrow(/permission denied/);
  await expect(as("authenticated", user, (s) => s`UPDATE public.u18_forms SET email='x@example.invalid'`)).rejects.toThrow(/permission denied/);
  expect(await as("authenticated", user, (s) => s`SELECT id FROM public.u18_forms`)).toHaveLength(0);
  expect(await as("authenticated", user, (s) => s`DELETE FROM public.u18_forms RETURNING id`)).toHaveLength(0);
  for (const [role, sub] of [["anon", null], ["authenticated", user]] as const) {
    await expect(as(role, sub, (s) => s`SELECT public.submit_u18_form(${db.json(form)}::jsonb,'e','i','h')`)).rejects.toThrow(/permission denied/);
  }
}

describe.skipIf(!url)("U18 access against active definitions (isolated PostgreSQL)", () => {
  beforeAll(async () => {
    await db.unsafe(readFileSync("src/test/fixtures/u18_active_2026-11-28.sql", "utf8"));
    await db`INSERT INTO public.events(id) VALUES (${event})`;
    await db`INSERT INTO public.user_roles(user_id, role) VALUES (${admin}, 'admin')`;
    // Admin uses PostgREST as authenticated; fixture mirrors live grants (authenticated SELECT/DELETE, RLS admin-only).
  });
  afterAll(async () => { await db.end(); });

  it("before: reintroduced direct insert policy exists but grants/RLS still deny anon and non-admin users", async () => {
    expect(await policyCount()).toBe(1);
    await denialSuite();
  });

  it("legitimate parent submission via service role RPC works and stores a token hash", async () => {
    const id = await as("service_role", null, async (s) => (await s`SELECT public.submit_u18_form(${db.json(form)}::jsonb,'e1','i1','hash1') id`)[0].id);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("after pending migration: only the direct insert policy is gone; RPC, admin policies and grants unchanged", async () => {
    const before = await db`SELECT policyname FROM pg_policies WHERE tablename='u18_forms' AND cmd<>'INSERT' ORDER BY 1`;
    const grantsBefore = await db`SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_name='u18_forms' ORDER BY 1,2`;
    await db.unsafe(readFileSync("supabase/pending/20261128_u18_drop_reintroduced_direct_insert.sql", "utf8"));
    expect(await policyCount()).toBe(0);
    expect(await db`SELECT policyname FROM pg_policies WHERE tablename='u18_forms' AND cmd<>'INSERT' ORDER BY 1`).toEqual(before);
    expect(await db`SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_name='u18_forms' ORDER BY 1,2`).toEqual(grantsBefore);
    await denialSuite();
    const id = await as("service_role", null, async (s) => (await s`SELECT public.submit_u18_form(${db.json(form)}::jsonb,'e2','i2','hash2') id`)[0].id);
    expect(id).toBeTruthy();
  });

  it("even if a future grant reappeared, anon direct insert stays denied by RLS after the fix; admin policy still reads", async () => {
    await db`INSERT INTO public.u18_forms ${db(form as Record<string, string>, cols as string[])}`; // superuser seed (as() rolls back)
    await db`GRANT SELECT, INSERT ON public.u18_forms TO anon`; await db`GRANT INSERT ON public.u18_forms TO authenticated`;
    try {
      await expect(as("anon", null, directInsert)).rejects.toThrow(/row-level security/);
      expect(await as("anon", null, (s) => s`SELECT id FROM public.u18_forms`)).toHaveLength(0);
      expect(await as("authenticated", user, (s) => s`SELECT id FROM public.u18_forms`)).toHaveLength(0);
      expect((await as("authenticated", admin, (s) => s`SELECT id FROM public.u18_forms`)) as unknown[]).toHaveLength(1);
    } finally { await db`REVOKE SELECT, INSERT ON public.u18_forms FROM anon`; await db`REVOKE INSERT ON public.u18_forms FROM authenticated`; }
  });

  it("truncate fix: authenticated loses only TRUNCATE; other grants, policies, RPCs unchanged", async () => {
    const grants = () => db`SELECT a.grantee::regrole::text g, a.privilege_type p FROM pg_class c, aclexplode(c.relacl) a WHERE c.oid='public.u18_forms'::regclass ORDER BY 1,2`;
    const policies = () => db`SELECT polname, polcmd::text, pg_get_expr(polqual, polrelid) q FROM pg_policy WHERE polrelid='public.u18_forms'::regclass ORDER BY 1`;
    const fns = () => db`SELECT proname, md5(pg_get_functiondef(oid)) h, proacl::text acl FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('submit_u18_form','u18_take_slot','claim_u18_email_send','has_role') ORDER BY 1`;
    const [g0, p0, f0] = [await grants(), await policies(), await fns()];
    expect(g0.filter((r) => r.g === "authenticated").map((r) => r.p)).toEqual(["DELETE", "MAINTAIN", "REFERENCES", "SELECT", "TRIGGER", "TRUNCATE"]);
    await expect(as("authenticated", user, (s) => s`SELECT 1`.then(() => s`TRUNCATE public.u18_forms`))).resolves.toBeDefined(); // before: allowed (rolled back)
    await db.unsafe(readFileSync("supabase/pending/20261128_u18_revoke_truncate_authenticated.sql", "utf8"));
    const g1 = await grants();
    expect(g1).toEqual(g0.filter((r) => !(r.g === "authenticated" && r.p === "TRUNCATE")));
    expect(await policies()).toEqual(p0);
    expect(await fns()).toEqual(f0);
    await expect(as("authenticated", user, (s) => s`TRUNCATE public.u18_forms`)).rejects.toThrow(/permission denied/);
    await expect(as("authenticated", admin, (s) => s`TRUNCATE public.u18_forms`)).rejects.toThrow(/permission denied/);
    await expect(as("anon", null, (s) => s`TRUNCATE public.u18_forms`)).rejects.toThrow(/permission denied/);
    await denialSuite();
    expect(((await as("authenticated", admin, (s) => s`SELECT id FROM public.u18_forms`)) as unknown[]).length).toBeGreaterThan(0);
    expect(((await as("authenticated", admin, (s) => s`DELETE FROM public.u18_forms RETURNING id`)) as unknown[]).length).toBeGreaterThan(0);
    const id = await as("service_role", null, async (s) => (await s`SELECT public.submit_u18_form(${db.json(form)}::jsonb,'e3','i3','hash3') id`)[0].id);
    expect(id).toBeTruthy();
    // Live pg_get_functiondef md5 read 2026-11-28 16:00 UTC (claim_u18_email_send not mirrored in fixture).
    expect(f0.map((r) => [r.proname, r.h])).toEqual([["has_role", "c8c281724c5da820d8219ceda02d4b41"], ["submit_u18_form", "6269062fc7f99e3c4ca19329dbaee175"], ["u18_take_slot", "9961a626bb32c8058dab00561fc4b991"]]);
  });

  it("lounge failed-payment transition is claimed exactly once under parallel callbacks", async () => {
    await db`CREATE TABLE public.lounge_bookings_t(id uuid PRIMARY KEY, status text)`;
    const b = "40000000-0000-0000-0000-000000000001";
    await db`INSERT INTO public.lounge_bookings_t VALUES (${b}, 'pending')`;
    // Same conditional update as mollie-webhook: status pending -> cancelled, returning rows.
    const runs = await Promise.all(Array.from({ length: 4 }, () => db`UPDATE public.lounge_bookings_t SET status='cancelled' WHERE id=${b} AND status='pending' RETURNING id`));
    expect(runs.filter((r) => r.length > 0)).toHaveLength(1);
    await db`UPDATE public.lounge_bookings_t SET status='confirmed' WHERE id=${b}`;
    expect(await db`UPDATE public.lounge_bookings_t SET status='cancelled' WHERE id=${b} AND status='pending' RETURNING id`).toHaveLength(0);
  });
});
