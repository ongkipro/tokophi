import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { sql } from "drizzle-orm";
import { countOldDemo, deleteOldDemo, oldDemoStoreId } from "./demo-refresh";

// `demo:refresh` DELETES orders and runs against production, so what it may touch is pinned here: only the demo
// store, only orders without an `order_financials` row. The real statements, in a rolled-back transaction.
const DB_URL = process.env.TEST_DATABASE_URL;
const suite = DB_URL ? describe : describe.skip;
let client: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle>;
type Db = typeof db;
beforeAll(() => {
  if (!DB_URL) return;
  client = postgres(DB_URL, { max: 1 });
  db = drizzle(client, { casing: "snake_case" });
});
afterAll(async () => { if (client) await client.end(); });

class Rollback extends Error {}
const inTxn = (fn: (tx: Db) => Promise<void>) =>
  db.transaction(async (tx) => { await fn(tx as unknown as Db); throw new Rollback(); }).catch((e) => { if (!(e instanceof Rollback)) throw e; });
const one = async (tx: Db, q: ReturnType<typeof sql>) => ((await tx.execute(q)) as unknown as Record<string, unknown>[])[0];

let seq = 0;
async function store(tx: Db, slug: string, demo: boolean) {
  const a = await one(tx, sql`insert into accounts (name) values ('Demo Refresh') returning id`);
  return String((await one(tx, sql`insert into stores (account_id, name, slug, is_demo) values (${a.id}, 'Toko', ${slug}, ${demo}) returning id`)).id);
}
async function order(tx: Db, storeId: string, split: boolean) {
  const o = await one(tx, sql`insert into orders (store_id, number, subtotal_idr, total_idr) values (${storeId}, ${`DR-${Date.now()}-${++seq}`}, 1000, 1000) returning id`);
  const p = await one(tx, sql`insert into payments (order_id, store_id, method, amount_idr) values (${o.id}, ${storeId}, 'transfer', 1000) returning id`);
  await tx.execute(sql`insert into order_line_items (order_id, title, qty, price_idr, total_idr) values (${o.id}, 'Kaos', 1, 1000, 1000)`);
  await tx.execute(sql`insert into ledger_entries (store_id, order_id, payment_id, kind, status, amount_idr) values (${storeId}, ${o.id}, ${p.id}, 'sale', 'available', 1000)`);
  if (split) await tx.execute(sql`insert into order_financials (store_id, order_id, goods_proceeds_idr, order_payable_idr) values (${storeId}, ${o.id}, 1000, 1000)`);
  return String(o.id);
}
const orders = async (tx: Db, storeId: string) => ((await tx.execute(sql`select id from orders where store_id = ${storeId}`)) as unknown as { id: string }[]).map((r) => r.id);

suite("demo:refresh", () => {
  it("deletes only the demo's orders without a money split, and leaves every other store alone", async () => {
    await inTxn(async (tx) => {
      await tx.execute(sql`update stores set slug = slug || '-before' where slug = 'batiknusantara'`);
      const demo = await store(tx, "batiknusantara", true);
      const other = await store(tx, `dr-other-${Date.now()}`, false);
      const real = await order(tx, demo, true);
      await order(tx, demo, false);
      await order(tx, demo, false);
      const foreign = await order(tx, other, false);

      expect(await oldDemoStoreId(tx)).toBe(demo);
      expect(await countOldDemo(tx, demo)).toMatchObject({ orders: 2, kept: 1, ledger: 3 });
      await deleteOldDemo(tx, demo);
      expect(await orders(tx, demo)).toEqual([real]);
      expect(await orders(tx, other)).toEqual([foreign]);
      expect((await one(tx, sql`select count(*)::int as n from ledger_entries where store_id = ${other}`)).n).toBe(1);
    });
  });

  it("refuses when that slug is not marked as the demo store", async () => {
    await inTxn(async (tx) => {
      await tx.execute(sql`update stores set slug = slug || '-before' where slug = 'batiknusantara'`);
      await store(tx, "batiknusantara", false);
      await expect(oldDemoStoreId(tx)).rejects.toThrow(/Nothing was changed/);
    });
  });
});
