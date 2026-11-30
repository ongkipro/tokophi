import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import { eq, sql, type SQL } from "drizzle-orm";
import { schema } from "@tokophi/db";
import { customerCols, segmentFor } from "./customers";

// UI-REVIEW-1116 O-03. `customers.orders_count` / `total_spent_idr` / `segment` / `last_order_at` have no
// writer outside the seed, so a real buyer read "0 pesanan · Rp0 · Baru". `customerCols` now DERIVES them
// from the store's own non-cancelled orders. Real Postgres, rolled back; the stored columns are set to
// lies on purpose so a regression to reading them shows up.

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
let client: Sql;
let db: ReturnType<typeof drizzle>;
beforeAll(() => {
  if (!URL) return;
  client = postgres(URL, { max: 1, onnotice: () => {} });
  db = drizzle(client, { casing: "snake_case" });
});
afterAll(async () => {
  await client?.end();
});
const ROLLBACK = Symbol("rollback");
async function inTxn(fn: (tx: typeof db) => Promise<void>) {
  try {
    await db.transaction(async (tx) => {
      await fn(tx as unknown as typeof db);
      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) throw e;
  }
}
const rows = async (tx: typeof db, q: SQL) => (await tx.execute(q)) as unknown as Record<string, unknown>[];

suite("customer totals are derived from orders (O-03)", () => {
  it("counts and sums non-cancelled orders of THIS store only; ignores the stored seed columns", () =>
    inTxn(async (tx) => {
      const s = `${Date.now()}`;
      const mk = async (tag: string) => {
        const [a] = await rows(tx, sql`insert into accounts (name) values (${tag}) returning id`);
        const [st] = await rows(tx, sql`insert into stores (account_id, name, slug) values (${a.id}, ${tag}, ${`tot-${tag}-${s}`}) returning id`);
        return st.id as string;
      };
      const A = await mk("a");
      const B = await mk("b");
      // The stored columns LIE (as the seed's would): 99 orders, Rp9.999.999, vip.
      const [c] = await rows(tx, sql`insert into customers (store_id, name, phone, orders_count, total_spent_idr, segment)
        values (${A}, 'Rina', '6281200001111', 99, 9999999, 'vip') returning id`);
      const order = (store: string, n: string, status: string, total: number, placed: string) =>
        rows(tx, sql`insert into orders (store_id, number, customer_id, status, subtotal_idr, total_idr, placed_at)
          values (${store}, ${n}, ${c.id}, ${status}::order_status, ${total}, ${total}, ${placed}::timestamptz)`);
      await order(A, `T-${s}-1`, "selesai", 150000, "2026-11-01T10:00:00Z");
      await order(A, `T-${s}-2`, "dikirim", 250000, "2026-11-20T10:00:00Z");
      await order(A, `T-${s}-3`, "batal", 900000, "2026-11-25T10:00:00Z"); // cancelled: not counted
      await order(B, `T-${s}-4`, "selesai", 700000, "2026-11-26T10:00:00Z"); // another store: not counted

      const [r] = await tx.select(customerCols).from(schema.customers).where(eq(schema.customers.id, c.id as string));
      expect(r.ordersCount).toBe(2);
      expect(r.totalSpentIdr).toBe(400000);
      expect(r.lastOrderAt?.toISOString()).toBe("2026-11-20T10:00:00.000Z");
      expect(segmentFor(r.ordersCount, r.totalSpentIdr)).toBe("baru"); // not the stored 'vip'
    }));

  it("a customer with no orders reads 0 / Rp0 / no last order", () =>
    inTxn(async (tx) => {
      const [a] = await rows(tx, sql`insert into accounts (name) values ('z') returning id`);
      const [st] = await rows(tx, sql`insert into stores (account_id, name, slug) values (${a.id}, 'z', ${`tot-z-${Date.now()}`}) returning id`);
      const [c] = await rows(tx, sql`insert into customers (store_id, name, phone) values (${st.id}, 'Budi', '6281200002222') returning id`);
      const [r] = await tx.select(customerCols).from(schema.customers).where(eq(schema.customers.id, c.id as string));
      expect([r.ordersCount, r.totalSpentIdr, r.lastOrderAt]).toEqual([0, 0, null]);
    }));
});
