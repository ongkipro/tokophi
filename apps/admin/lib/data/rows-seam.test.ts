import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { sql } from "drizzle-orm";
import type { Tx } from "@/lib/tenant";

// MCP-1 — the `…Rows(db, storeId)` halves are what a cookie-less caller (the Seller MCP layer) will
// run inside `withTenant(principal.storeId, …)`. This suite proves, on real Postgres under the tenant
// role (rolled back), that a half returns ONLY the store it is scoped to:
//   · an explicit-filter half (`productListRows`, `productIdByNumberRows`) asked for store A while the
//     transaction is store B's returns nothing — the WHERE and the policy both say no;
//   · asked for its own store it returns that store's rows and none of the other's;
//   · an RLS-only half (`customerListRows`) sees only the transaction's tenant;
//   · `billingStateRows` reads `stores` by the storeId it is handed (0058 + the explicit WHERE).
// The queries run through the same exported halves the panel's cookie wrappers call.
const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;

let client: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle>;
type Db = typeof db;
let products: typeof import("./products");
let customers: typeof import("./customers");
let billing: typeof import("./billing");

beforeAll(async () => {
  if (!URL) return;
  process.env.DATABASE_URL ??= URL;
  products = await import("./products");
  customers = await import("./customers");
  billing = await import("./billing");
  client = postgres(URL, { max: 1 });
  db = drizzle(client, { casing: "snake_case" });
});
afterAll(async () => {
  if (client) await client.end();
});

class Rollback extends Error {}
async function inTxn(fn: (tx: Db) => Promise<void>) {
  try {
    await db.transaction(async (tx) => {
      await fn(tx as unknown as Db);
      throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
}
const rows = async (tx: Db, q: ReturnType<typeof sql>) => (await tx.execute(q)) as unknown as Record<string, unknown>[];
let seq = 0;
async function mkStore(tx: Db, product: string, customer: string): Promise<{ storeId: string; productId: string }> {
  const a = await rows(tx, sql`insert into accounts (name) values ('Seam Acc') returning id`);
  const s = await rows(tx, sql`insert into stores (account_id, name, slug) values (${a[0].id}, 'Seam Store', ${"seam-" + ++seq + "-" + Date.now()}) returning id`);
  const storeId = s[0].id as string;
  // Same product NUMBER in both stores on purpose: `unique(store_id, number)` makes 1 a different
  // product per store, which is exactly the lookup an explicit store filter must keep apart.
  const p = await rows(tx, sql`insert into products (store_id, title, handle, number) values (${storeId}, ${product}, ${"h-" + seq}, 1) returning id`);
  await rows(tx, sql`insert into customers (store_id, name, phone, city) values (${storeId}, ${customer}, '6281200000000', 'Bandung')`);
  return { storeId, productId: p[0].id as string };
}
const asTenant = (tx: Db, storeId: string) =>
  tx.execute(sql`select set_config('app.store_id', ${storeId}, true)`).then(() => tx.execute(sql`set local role tokophi_app`));
const T = (tx: Db) => tx as unknown as Tx;

suite("MCP-1 Rows halves are scoped to one store (real Postgres, under RLS)", () => {
  it("inside store B's transaction, a half asked for store A returns nothing; asked for B, only B", async () => {
    await inTxn(async (tx) => {
      const a = await mkStore(tx, "Produk Toko A", "Ani dari A");
      const b = await mkStore(tx, "Produk Toko B", "Budi dari B");
      await asTenant(tx, b.storeId);

      expect(await products.productListRows(T(tx), a.storeId)).toEqual([]);
      expect((await products.productListRows(T(tx), b.storeId)).map((p) => p.name)).toEqual(["Produk Toko B"]);

      expect(await products.productIdByNumberRows(T(tx), a.storeId, 1)).toBeNull();
      expect(await products.productIdByNumberRows(T(tx), b.storeId, 1)).toBe(b.productId);
      expect(await products.productDetailRows(T(tx), a.storeId, a.productId)).toBeNull();

      const names = (await customers.customerListRows(T(tx))).map((c) => c.name);
      expect(names).toContain("Budi dari B");
      expect(names).not.toContain("Ani dari A");
      expect(await customers.customerDetailRows(T(tx), "00000000-0000-0000-0000-000000000000")).toBeNull();
    });
  });

  it("inside store A's own transaction the same halves return A's rows and none of B's", async () => {
    await inTxn(async (tx) => {
      const a = await mkStore(tx, "Produk Toko A", "Ani dari A");
      await mkStore(tx, "Produk Toko B", "Budi dari B");
      await asTenant(tx, a.storeId);

      expect((await products.productListRows(T(tx), a.storeId)).map((p) => p.name)).toEqual(["Produk Toko A"]);
      expect(await products.productIdByNumberRows(T(tx), a.storeId, 1)).toBe(a.productId);
      expect((await products.productDetailRows(T(tx), a.storeId, a.productId))?.name).toBe("Produk Toko A");
      const names = (await customers.customerListRows(T(tx))).map((c) => c.name);
      expect(names).toContain("Ani dari A");
      expect(names).not.toContain("Budi dari B");
    });
  });

  it("billingStateRows reads the store it is handed — A's operator suspension never reaches B", async () => {
    await inTxn(async (tx) => {
      const a = await mkStore(tx, "Produk Toko A", "Ani dari A");
      const b = await mkStore(tx, "Produk Toko B", "Budi dari B");
      await rows(tx, sql`update stores set suspended_at = now(), suspended_reason = 'uji MCP-1' where id = ${a.storeId}`);
      // Both "already paid": the owed signup-code discount is then 0 without a read on the OWNER pool,
      // which points at DATABASE_URL (not this rolled-back test transaction) and must not be reached here.
      await rows(tx, sql`update stores set first_invoice_paid = true where id in (${a.storeId}, ${b.storeId})`);
      await asTenant(tx, b.storeId);

      // `stores` is policed by 0058 (keyed on id) as well as the explicit WHERE: A is invisible from B.
      expect(await billing.billingStateRows(T(tx), a.storeId)).toBeNull();
      const billB = await billing.billingStateRows(T(tx), b.storeId);
      expect(billB?.operatorSuspended).toBe(false);
    });
    await inTxn(async (tx) => {
      const a = await mkStore(tx, "Produk Toko A", "Ani dari A");
      await rows(tx, sql`update stores set suspended_at = now(), suspended_reason = 'uji MCP-1', first_invoice_paid = true where id = ${a.storeId}`);
      await asTenant(tx, a.storeId);

      const billA = await billing.billingStateRows(T(tx), a.storeId);
      expect(billA?.operatorSuspended).toBe(true);
      expect(billA?.readOnly).toBe(true);
      expect(billA?.suspendedReason).toBe("uji MCP-1");
    });
  });
});
