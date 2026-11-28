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
