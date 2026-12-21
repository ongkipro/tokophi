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
//   · the order halves (`orderListRows`, `dashboardOrderCountRows`, `perluDikirimCountRows`,
//     `orderDetailRows`) and `productSalesDailyRows` see only the transaction's store;
//   · `storeBillingRow` reads `stores` by the storeId it is handed (0058 + the explicit WHERE).
// An explicit-filter half is also asked for the OTHER store's id while RLS would allow the row
// (own tenant, foreign storeId argument), so the WHERE is tested on its own, not hidden behind RLS.
// The queries run through the same exported halves the panel's cookie wrappers call.
const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;

let client: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle>;
type Db = typeof db;
let products: typeof import("./products");
let customers: typeof import("./customers");
let billing: typeof import("./billing");
let orders: typeof import("./orders");
let orderDetail: typeof import("./order-detail");
let analytics: typeof import("./analytics");

beforeAll(async () => {
  if (!URL) return;
  process.env.DATABASE_URL ??= URL;
  products = await import("./products");
  customers = await import("./customers");
  billing = await import("./billing");
  orders = await import("./orders");
  orderDetail = await import("./order-detail");
  analytics = await import("./analytics");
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
type Seeded = { storeId: string; productId: string; customerId: string; orderNumber: string };
async function mkStore(tx: Db, product: string, customer: string): Promise<Seeded> {
  const a = await rows(tx, sql`insert into accounts (name) values ('Seam Acc') returning id`);
  const s = await rows(tx, sql`insert into stores (account_id, name, slug) values (${a[0].id}, 'Seam Store', ${"seam-" + ++seq + "-" + Date.now()}) returning id`);
  const storeId = s[0].id as string;
  // Same product NUMBER in both stores on purpose: `unique(store_id, number)` makes 1 a different
  // product per store, which is exactly the lookup an explicit store filter must keep apart.
  const p = await rows(tx, sql`insert into products (store_id, title, handle, number) values (${storeId}, ${product}, ${"h-" + seq}, 1) returning id`);
  const c = await rows(tx, sql`insert into customers (store_id, name, phone, city) values (${storeId}, ${customer}, '6281200000000', 'Bandung') returning id`);
  const v = await rows(tx, sql`insert into product_variants (product_id, store_id, title, price_idr, weight_grams, position, seq)
      values (${p[0].id}, ${storeId}, 'Default', 50000, 500, 0, 1) returning id`);
  // One PAID, not-yet-shipped order per store: it counts in "perlu dikirim" and in product sales.
  const orderNumber = "SEAM-" + seq + "-" + product.slice(-1);
  const o = await rows(tx, sql`insert into orders (store_id, number, status, financial_status, subtotal_idr, total_idr, customer_id)
      values (${storeId}, ${orderNumber}, 'baru'::order_status, 'dibayar', 50000, 50000, ${c[0].id}) returning id`);
  await rows(tx, sql`insert into order_line_items (order_id, variant_id, title, qty, price_idr, total_idr)
      values (${o[0].id}, ${v[0].id}, ${product}, 1, 50000, 50000)`);
  return { storeId, productId: p[0].id as string, customerId: c[0].id as string, orderNumber };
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
      // The explicit WHERE on its own: B's product is visible to B's tenant, but asked under A's id it
      // must still come back empty (RLS would allow it; only `store_id = storeId` refuses it).
      expect(await products.productDetailRows(T(tx), a.storeId, b.productId)).toBeNull();
      expect((await products.productDetailRows(T(tx), b.storeId, b.productId))?.name).toBe("Produk Toko B");

      const names = (await customers.customerListRows(T(tx))).map((c) => c.name);
      expect(names).toContain("Budi dari B");
      expect(names).not.toContain("Ani dari A");
      expect(await customers.customerDetailRows(T(tx), a.customerId)).toBeNull();
      expect((await customers.customerDetailRows(T(tx), b.customerId))?.name).toBe("Budi dari B");

      const list = await orders.orderListRows(T(tx), { pageSize: 50 });
      expect(list.rows.map((r) => r.number)).toContain(b.orderNumber);
      expect(list.rows.map((r) => r.number)).not.toContain(a.orderNumber);
      expect((await orders.dashboardOrderCountRows(T(tx))).perluDikirim).toBe(1);
      expect(await orders.perluDikirimCountRows(T(tx))).toBe(1);

      // The order lookup by number is RLS-only (unchanged from main): A's order is invisible from B's
      // tenant whatever storeId is passed, and B's own order is found. Callers must therefore pass the
      // SAME storeId the transaction was opened with (documented on `orderDetailRows`).
      expect(await orderDetail.orderDetailRows(T(tx), b.storeId, a.orderNumber)).toBeNull();
      expect(await orderDetail.orderDetailRows(T(tx), a.storeId, a.orderNumber)).toBeNull();
      expect((await orderDetail.orderDetailRows(T(tx), b.storeId, b.orderNumber))?.lines[0]?.title).toBe("Produk Toko B");
      // Pins "no store filter on the order lookup": under B's tenant, A's storeId still finds B's order.
      // If someone adds `orders.store_id = storeId`, this goes red — and the caller contract changes.
      expect((await orderDetail.orderDetailRows(T(tx), a.storeId, b.orderNumber))?.lines[0]?.title).toBe("Produk Toko B");

      const sold = (await analytics.productSalesDailyRows(T(tx))).map((r) => r.name);
      expect(sold).toEqual(["Produk Toko B"]);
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

  it("storeBillingRow reads the store it is handed — A's operator suspension never reaches B", async () => {
    await inTxn(async (tx) => {
      const a = await mkStore(tx, "Produk Toko A", "Ani dari A");
      const b = await mkStore(tx, "Produk Toko B", "Budi dari B");
      await rows(tx, sql`update stores set suspended_at = now(), suspended_reason = 'uji MCP-1' where id = ${a.storeId}`);
      await asTenant(tx, b.storeId);

      // `stores` is policed by 0058 (keyed on id) as well as the explicit WHERE: A is invisible from B.
      // (The discount half, `billingFromRow`, runs after the transaction in `billingForStore`, never here.)
      expect(await billing.storeBillingRow(T(tx), a.storeId)).toBeNull();
      expect((await billing.storeBillingRow(T(tx), b.storeId))?.suspendedAt).toBeNull();
    });
    await inTxn(async (tx) => {
      const a = await mkStore(tx, "Produk Toko A", "Ani dari A");
      await rows(tx, sql`update stores set suspended_at = now(), suspended_reason = 'uji MCP-1' where id = ${a.storeId}`);
      await asTenant(tx, a.storeId);

      const rowA = await billing.storeBillingRow(T(tx), a.storeId);
      expect(rowA?.suspendedAt).not.toBeNull();
      expect(rowA?.suspendedReason).toBe("uji MCP-1");
    });
  });
});
