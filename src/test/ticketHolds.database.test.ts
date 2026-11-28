// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import postgres from "postgres";
import { readFileSync } from "node:fs";

const url = process.env.HOLD_TEST_DATABASE_URL;
if (url && (new URL(url).hostname !== "127.0.0.1" || new URL(url).port !== "55439")) throw new Error("Only isolated loopback database allowed");
const db = postgres(url ?? "postgres://nobody@127.0.0.1:55439/postgres", { max: 4 });
const event = "10000000-0000-0000-0000-000000000001";
const type = "20000000-0000-0000-0000-000000000001";
const other = "20000000-0000-0000-0000-000000000002";
const row = (quantity = 1, typeId: string | null = type) => db.json([{ ticket_type_id: typeId, quantity, buyer_email: "synthetic@example.invalid", total_price: 10, qr_code: crypto.randomUUID() }]);
const availability = async () => (await db`SELECT public.get_ticket_availability(${event}::uuid) AS a`)[0].a;
const reserve = async (quantity = 1, typeId: string | null = type) => (await db`SELECT public.reserve_ticket_hold(${event}::uuid, ${row(quantity, typeId)}::jsonb, 'pending') AS a`)[0].a;
const confirm = async (ids: string[]) => (await db`SELECT public.confirm_ticket_hold(${db.array(ids)}::uuid[]) AS a`)[0].a;
const seed = async (qty: number, status = "paid", age = "0 minutes", duration = "30 minutes", typeId: string | null = type) => (await db`
  WITH start AS (SELECT clock_timestamp()-${age}::interval AS at)
  INSERT INTO tickets(event_id,ticket_type_id,quantity,status,created_at,hold_expires_at)
  SELECT ${event}::uuid,${typeId}::uuid,${qty},${status},at,at+${duration}::interval FROM start RETURNING id`)[0].id;

// Skipped in normal UI suite; scripts/test-ticket-holds.sh creates and removes its own database.
describe.skipIf(!url)("exact deployed ticket hold migrations (isolated PostgreSQL)", () => {
  beforeAll(async () => {
    await db.unsafe(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE TABLE public.events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL DEFAULT 'Synthetic', ticket_quantity integer DEFAULT 0, tickets_sold integer DEFAULT 0, is_published boolean DEFAULT true);
      CREATE TABLE public.ticket_types(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid REFERENCES public.events(id), name text DEFAULT 'Synthetic', quantity integer DEFAULT 0, sold integer DEFAULT 0, is_active boolean DEFAULT true, is_public boolean DEFAULT true);
      CREATE TABLE public.tickets(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid REFERENCES public.events(id), ticket_type_id uuid REFERENCES public.ticket_types(id), quantity integer DEFAULT 1, status text, created_at timestamptz DEFAULT clock_timestamp(), user_id uuid, buyer_email text, buyer_name text, buyer_phone text, discount_code_id uuid, total_price numeric DEFAULT 10, fee_amount numeric DEFAULT 0, qr_code text);
      ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;`);
    for (const file of ["drizzle/migrations/0007_ticket_hold_scarcity.sql", "drizzle/migrations/0008_ticket_hold_conflict_tracking.sql", process.env.HOLD_TEST_MIGRATION ?? "drizzle/migrations/0009_ticket_availability_limit_holds.sql"]) {
      await db.unsafe(readFileSync(file, "utf8"));
    }
    // Exact existing sold-counter trigger: relevant for lock-order regression.
    await db.unsafe(`CREATE FUNCTION public.sync_ticket_sold_counts() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
      declare tt uuid[]; ev uuid[];
      begin
        tt := array_remove(array[case when tg_op<>'INSERT' then old.ticket_type_id end, case when tg_op<>'DELETE' then new.ticket_type_id end], null);
        ev := array_remove(array[case when tg_op<>'INSERT' then old.event_id end, case when tg_op<>'DELETE' then new.event_id end], null);
        update ticket_types t set sold = (select coalesce(sum(quantity),0) from tickets where ticket_type_id=t.id and status in ('confirmed','paid')) where t.id = any(tt);
        update events e set tickets_sold = (select coalesce(sum(quantity),0) from tickets where event_id=e.id and status in ('confirmed','paid')) where e.id = any(ev);
        return null;
      end $$;
      CREATE TRIGGER sync_ticket_sold AFTER INSERT OR UPDATE OR DELETE ON tickets FOR EACH ROW EXECUTE FUNCTION sync_ticket_sold_counts();`);
  });
  beforeEach(async () => {
    await db`TRUNCATE tickets, ticket_types, events`;
    await db`INSERT INTO events(id,ticket_quantity) VALUES (${event},1000)`;
    await db`INSERT INTO ticket_types(id,event_id,quantity) VALUES (${type},${event},100), (${other},${event},100)`;
  });
  afterAll(async () => { await db.end(); });

  it("counts paid/confirmed quantities and only unexpired pending on both levels", async () => {
    await seed(7, "paid"); await seed(3, "confirmed"); await seed(2, "pending");
    await seed(8, "pending", "31 minutes"); await seed(9, "canceled");
    const a = await availability();
    expect(a.remaining).toBe(988); expect(a.types.find((x: any) => x.id === type).remaining).toBe(88);
  });
  it.each([[89,30],[90,30],[91,20]])("%i/100 after new quantity gives %i minutes", async (n, minutes) => {
    await seed(n-1); const a = await reserve();
    const [t] = await db`SELECT extract(epoch FROM hold_expires_at-created_at)/60 AS duration FROM tickets WHERE id=${a.ids[0]}`;
    expect(Number(t.duration)).toBe(minutes);
  });
  it("event scarcity also caps unlimited categories", async () => {
    await db`UPDATE ticket_types SET quantity=0 WHERE id=${type}`;
    await db`UPDATE events SET ticket_quantity=100 WHERE id=${event}`;
    await seed(90); const a = await reserve(); expect(a.scarce).toBe(true);
    expect((await availability()).types.find((x: any) => x.id === type).remaining).toBe(9);
  });
  it("event exactly 10% after new quantity keeps normal 30 minutes", async () => {
    await db`UPDATE ticket_types SET quantity=0 WHERE id=${type}`;
    await db`UPDATE events SET ticket_quantity=100 WHERE id=${event}`;
    await seed(89); const a = await reserve();
    expect(a.scarce).toBe(false);
    expect(Number((await db`SELECT extract(epoch FROM hold_expires_at-created_at)/60 AS duration FROM tickets WHERE id=${a.ids[0]}`)[0].duration)).toBe(30);
  });
  it("other event holds and deadline at exact expiry do not count", async () => {
    const foreignEvent = "10000000-0000-0000-0000-000000000002";
    await db`INSERT INTO events(id,ticket_quantity) VALUES (${foreignEvent},100)`;
    await db`INSERT INTO tickets(event_id,quantity,status) VALUES (${foreignEvent},90,'paid')`;
    const id = await seed(2,"pending");
    expect(Number((await db`SELECT ticket_level_taken(${event}::uuid,${type}::uuid,(SELECT hold_expires_at FROM tickets WHERE id=${id})) AS n`)[0].n)).toBe(0);
    expect((await availability()).remaining).toBe(998);
  });
  it("unlimited category AND event stay 30 min and never show sold out", async () => {
    await db`UPDATE ticket_types SET quantity=0 WHERE id=${type}`;
    await db`UPDATE events SET ticket_quantity=0 WHERE id=${event}`;
    const a = await reserve(); expect(a.scarce).toBe(false);
    const result = await availability(); expect(result.remaining).toBeNull(); expect(result.types.find((x: any) => x.id === type).remaining).toBeNull();
  });
  it("category limit change shortens old holds immediately, not unrelated categories", async () => {
    await seed(89); const id = await seed(2, "pending", "21 minutes");
    const sibling = await seed(1, "pending", "1 minutes", "30 minutes", other);
    await db`UPDATE ticket_types SET quantity=100 WHERE id=${type}`; // unchanged does nothing
    await db`UPDATE ticket_types SET quantity=99 WHERE id=${type}`;
    const [t] = await db`SELECT extract(epoch FROM hold_expires_at-created_at)/60 AS duration FROM tickets WHERE id=${id}`;
    expect(Number(t.duration)).toBe(20);
    expect((await availability()).types.find((x: any) => x.id === type).remaining).toBe(10); // 21-min old hold now expired
    const [s] = await db`SELECT extract(epoch FROM hold_expires_at-created_at)/60 AS duration FROM tickets WHERE id=${sibling}`;
    expect(Number(s.duration)).toBe(30);
  });
  it("event limit change caps holds across categories, preserving shorter deadlines", async () => {
    await seed(89); const a = await seed(1,"pending","1 minute","15 minutes"); const b = await seed(1,"pending","1 minute","30 minutes",other);
    await db`UPDATE events SET ticket_quantity=100 WHERE id=${event}`;
    const t = await db`SELECT extract(epoch FROM hold_expires_at-created_at)/60 AS duration FROM tickets WHERE id IN (${a},${b}) ORDER BY duration`;
    expect(t.map((x) => Number(x.duration))).toEqual([15,20]);
    await db`UPDATE events SET ticket_quantity=200 WHERE id=${event}`;
    expect((await db`SELECT extract(epoch FROM hold_expires_at-created_at)/60 AS duration FROM tickets WHERE id=${b}`)[0].duration).toBe("20.0000000000000000");
  });
  it("exactly 10% at changed limit and zero unlimited never shorten", async () => {
    await seed(89); const id = await seed(1,"pending");
    await db`UPDATE ticket_types SET quantity=200 WHERE id=${type}`;
    await db`UPDATE ticket_types SET quantity=100 WHERE id=${type}`;
    await db`UPDATE ticket_types SET quantity=0 WHERE id=${type}`;
    const [t] = await db`SELECT extract(epoch FROM hold_expires_at-created_at)/60 AS duration FROM tickets WHERE id=${id}`;
    expect(Number(t.duration)).toBe(30);
  });
  it("expiry frees places on a read without a new reservation", async () => {
    const id = await seed(2,"pending","0 minutes","0.2 seconds");
    expect((await availability()).remaining).toBe(998);
    await new Promise((r) => setTimeout(r,260));
    expect((await availability()).remaining).toBe(1000);
    expect((await db`SELECT status FROM tickets WHERE id=${id}`)[0].status).toBe("pending");
  });
  it("late payment at full capacity stays same conflict on repeats; no partial issue", async () => {
    const id = await seed(2,"pending","31 minutes"); await seed(100);
    expect(await confirm([id])).toBe("conflict"); expect(await confirm([id])).toBe("conflict");
    const [t] = await db`SELECT status,hold_conflict_count FROM tickets WHERE id=${id}`;
    expect(t).toEqual({status:"pending",hold_conflict_count:2}); expect(Number((await db`SELECT count(*) AS n FROM tickets`)[0].n)).toBe(2);
  });
  it("late payment with room succeeds once and preserves already issued tickets", async () => {
    const paid = await seed(1,"confirmed"); const id = await seed(2,"pending","31 minutes");
    expect(await confirm([paid,id])).toBe("confirmed"); expect(await confirm([paid,id])).toBe("noop");
    expect(Number((await db`SELECT sum(quantity) AS n FROM tickets WHERE status='confirmed'`)[0].n)).toBe(3);
  });
  it("limit reduced below valid holds never confirms over capacity or part of an order", async () => {
    await seed(80); const id = await seed(11,"pending");
    await db`UPDATE ticket_types SET quantity=90 WHERE id=${type}`;
    expect(await confirm([id])).toBe("conflict");
    expect((await db`SELECT status FROM tickets WHERE id=${id}`)[0].status).toBe("pending");
  });
  it("mixed-category order with one full category issues neither pending ticket", async () => {
    await seed(100); const a = await seed(1,"pending","31 minutes");
    const b = await seed(1,"pending","31 minutes","30 minutes",other);
    expect(await confirm([a,b])).toBe("conflict");
    const rows = await db`SELECT status, hold_conflict_count FROM tickets WHERE id IN (${a},${b})`;
    expect(rows).toHaveLength(2); expect(rows.every((x) => x.status === "pending" && x.hold_conflict_count === 1)).toBe(true);
  });
  it("last place across simultaneous reservations is granted once", async () => {
    await seed(99); const responses = await Promise.all([reserve(),reserve()]);
    expect(responses.filter((x) => x.ok)).toHaveLength(1);
    expect((await availability()).types.find((x: any) => x.id === type).remaining).toBe(0);
  });
  it("simultaneous confirmations grant the last expired place once", async () => {
    await seed(99); const a = await seed(1,"pending","31 minutes"); const b = await seed(1,"pending","31 minutes");
    const results = await Promise.all([confirm([a]),confirm([b])]);
    expect(results.sort()).toEqual(["confirmed","conflict"]);
  });
  it("category limit edit during checkout lock rejects atomically then retry shortens", async () => {
    await seed(89); const id = await seed(2,"pending");
    let unlock: () => void = () => {};
    let locked: () => void = () => {};
    const ready = new Promise<void>((r) => {locked=r;});
    const gate = new Promise<void>((r) => {unlock=r;});
    const transaction = db.begin(async (tx) => { await tx`SELECT id FROM events WHERE id=${event} FOR UPDATE`; locked(); await gate; });
    await ready;
    try { await expect(db`UPDATE ticket_types SET quantity=99 WHERE id=${type}`).rejects.toMatchObject({code:"55P03"}); }
    finally { unlock(); await transaction; }
    expect((await db`SELECT quantity FROM ticket_types WHERE id=${type}`)[0].quantity).toBe(100);
    await db`UPDATE ticket_types SET quantity=99 WHERE id=${type}`;
    expect(Number((await db`SELECT extract(epoch FROM hold_expires_at-created_at)/60 AS duration FROM tickets WHERE id=${id}`)[0].duration)).toBe(20);
  });
  it("aggregates reveal no PII, private events/types or mutating capability", async () => {
    await seed(2,"pending"); await db`UPDATE ticket_types SET is_public=false WHERE id=${other}`;
    const a = await db.begin(async (tx) => { await tx`SET LOCAL ROLE anon`; return (await tx`SELECT get_ticket_availability(${event}::uuid) AS a`)[0].a; });
    expect(Object.keys(a).sort()).toEqual(["as_of","event_id","next_expiry","remaining","types"]);
    expect(a.types).toHaveLength(1); expect(Object.keys(a.types[0]).sort()).toEqual(["id","remaining"]);
    await expect(db.begin(async (tx) => { await tx`SET LOCAL ROLE anon`; await tx`SELECT * FROM tickets`; })).rejects.toMatchObject({code:"42501"});
    await expect(db.begin(async (tx) => { await tx`SET LOCAL ROLE authenticated`; await tx`SELECT shorten_scarce_ticket_holds(${event}::uuid)`; })).rejects.toMatchObject({code:"42501"});
    await db`UPDATE events SET is_published=false WHERE id=${event}`;
    expect(await availability()).toBeNull();
  });
});
