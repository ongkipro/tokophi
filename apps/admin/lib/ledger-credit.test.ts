import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { sql } from "drizzle-orm";
import {
  creditSaleForPayment,
  collectCodOnDelivery,
  refundUncreditedPayment,
  settleOrderLedger,
  type Db,
} from "./ledger-credit";

let applyOrderStatusChange: (typeof import("./order-status"))["applyOrderStatusChange"];

// SOM-6a (ADR 0023): TokoΦ's platform ledger is read-only history. This suite exercises real
// PostgreSQL (every test rolls back) to pin:
//   1. `creditSaleForPayment`, `settleOrderLedger`, and `refundUncreditedPayment` write 0 rows;
//   2. `order_seller_entitlements` view stays accurate for reporting (both tax modes + Mengantar);
//   3. `collectCodOnDelivery` flips pending COD payments to `berhasil` + `orders.financial_status = 'dibayar'`;
//   4. `applyOrderStatusChange` state machine: legal moves, illegal moves refused, stock restore once,
//      `diproses` shipping reset moves no stock/payments, `selesai → retur` stays legal, pending
//      payments fail on `batal`/`retur`, and ZERO `ledger_entries` / `refunds` rows are created.

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;

let client: ReturnType<typeof postgres>;
let db: Db;

beforeAll(async () => {
  if (!URL) return;
  process.env.DATABASE_URL = URL;
  client = postgres(URL, { max: 1 });
  db = drizzle(client, { casing: "snake_case" }) as unknown as Db;
  ({ applyOrderStatusChange } = await import("./order-status"));
});
afterAll(async () => {
  await client?.end();
});

const ROLLBACK = Symbol("rollback");
async function inTxn(fn: (tx: Db) => Promise<void>) {
  try {
    await db.transaction(async (tx) => {
      await fn(tx as unknown as Db);
      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) throw e;
  }
}

let seq = 0;
const rows = async (tx: Db, q: ReturnType<typeof sql>) =>
  (await tx.execute(q)) as unknown as Record<string, unknown>[];

async function mkStore(tx: Db): Promise<string> {
  const a = await rows(tx, sql`insert into accounts (name) values ('Test Acc') returning id`);
  const s = await rows(
    tx,
    sql`insert into stores (account_id, name, slug) values (${a[0].id}, 'Test Store', ${"t-" + ++seq}) returning id`,
  );
  return s[0].id as string;
}
async function mkOrder(tx: Db, storeId: string, status = "baru", subtotal = 0): Promise<string> {
  const o = await rows(
    tx,
    sql`insert into orders (store_id, number, status, subtotal_idr) values (${storeId}, ${"T-" + ++seq}, ${status}::order_status, ${subtotal}) returning id`,
  );
  return o[0].id as string;
}
async function mkPayment(
  tx: Db,
  a: { orderId: string; storeId: string; method?: string; amount?: number; total?: number; status?: string },
): Promise<string> {
  const p = await rows(
    tx,
    sql`insert into payments (order_id, store_id, method, amount_idr, total, status)
        values (${a.orderId}, ${a.storeId}, ${a.method ?? "va"}::payment_method, ${a.amount ?? 100_000},
                ${a.total ?? a.amount ?? 100_000}, ${a.status ?? "menunggu"}::payment_status) returning id`,
  );
  return p[0].id as string;
}
async function mkVariantWithStock(tx: Db, storeId: string, available: number): Promise<string> {
  const [p] = await rows(
    tx,
    sql`insert into products (store_id, title, handle, status, number) values (${storeId}, 'Item', ${"item-" + ++seq}, 'active', ${1000 + seq}) returning id`,
  );
  const [v] = await rows(
    tx,
    sql`insert into product_variants (product_id, store_id, title, price_idr, weight_grams, position, seq)
        values (${p.id}, ${storeId}, 'Default', 50000, 500, 0, 1) returning id`,
  );
  const [loc] = await rows(
    tx,
    sql`insert into locations (store_id, name, is_default) values (${storeId}, 'Gudang', true) returning id`,
  );
  await tx.execute(sql`insert into inventory_levels (variant_id, location_id, available) values (${v.id}, ${loc.id}, ${available})`);
  return v.id as string;
}
async function mkLineItem(tx: Db, orderId: string, variantId: string, qty: number) {
  await tx.execute(
    sql`insert into order_line_items (order_id, variant_id, title, qty, price_idr, total_idr)
        values (${orderId}, ${variantId}, 'Item', ${qty}, 50000, ${qty * 50000})`,
  );
}
const stockOf = async (tx: Db, variantId: string) => {
  const [r] = await rows(tx, sql`select available from inventory_levels where variant_id = ${variantId}`);
  return Number(r.available);
};
const payStatus = async (tx: Db, orderId: string) => {
  const [r] = await rows(tx, sql`select status::text from payments where order_id = ${orderId}`);
  return String(r.status);
};
const ledgerOf = (tx: Db, orderId: string) =>
  rows(tx, sql`select kind, status, amount_idr::bigint as amount from ledger_entries where order_id = ${orderId}`);

suite("SOM-6a: retired ledger writers are read-only no-ops", () => {
  it("creditSaleForPayment, settleOrderLedger, and refundUncreditedPayment write 0 rows", async () => {
    await inTxn(async (tx) => {
      const storeId = await mkStore(tx);
      const orderId = await mkOrder(tx, storeId, "diproses", 150_000);
      const payId = await mkPayment(tx, { orderId, storeId, amount: 150_000, status: "berhasil" });

      await creditSaleForPayment(tx, payId);
      await settleOrderLedger(tx, { storeId, orderId, status: "selesai", prevStatus: "diproses" });
      await settleOrderLedger(tx, { storeId, orderId, status: "retur", prevStatus: "selesai" });
      await refundUncreditedPayment(tx, payId);

      expect(await ledgerOf(tx, orderId)).toHaveLength(0);
      expect(await rows(tx, sql`select id from refunds where order_id = ${orderId}`)).toHaveLength(0);
    });
  });

  it("order_seller_entitlements view stays consistent across inclusive/exclusive tax and Mengantar O3 pass-through", async () => {
    await inTxn(async (tx) => {
      const storeId = await mkStore(tx);
      const excl = await mkOrder(tx, storeId, "baru");
      await tx.execute(sql`update orders set tax_idr = 11000, shipping_provider = 'kiriminaja' where id = ${excl}`);
      await tx.execute(sql`insert into order_financials (store_id, order_id, goods_proceeds_idr, included_sales_tax_idr, shipping_charged_idr, order_payable_idr) values (${storeId}, ${excl}, 100000, 0, 20000, 131000)`);
      const incl = await mkOrder(tx, storeId, "baru");
      await tx.execute(sql`update orders set tax_idr = 11000, shipping_provider = 'kiriminaja' where id = ${incl}`);
      await tx.execute(sql`insert into order_financials (store_id, order_id, goods_proceeds_idr, included_sales_tax_idr, shipping_charged_idr, order_payable_idr) values (${storeId}, ${incl}, 111000, 11000, 0, 111000)`);
      const mg = await mkOrder(tx, storeId, "baru");
      await tx.execute(sql`update orders set tax_idr = 11000, shipping_provider = 'mengantar' where id = ${mg}`);
      await tx.execute(sql`insert into order_financials (store_id, order_id, goods_proceeds_idr, included_sales_tax_idr, shipping_charged_idr, order_payable_idr) values (${storeId}, ${mg}, 100000, 0, 20000, 131000)`);

      const vrows = await rows(
        tx,
        sql`select order_id, seller_entitlement_idr::bigint as ent, sales_tax_added_idr::bigint as added, shipping_pass_through_idr::bigint as pass
              from order_seller_entitlements where order_id in (${excl}, ${incl}, ${mg})`,
      );
      const byId = Object.fromEntries(vrows.map((r) => [String(r.order_id), r] as const));
      expect([Number(byId[excl].ent), Number(byId[excl].added), Number(byId[excl].pass)]).toEqual([111_000, 11_000, 0]);
      expect([Number(byId[incl].ent), Number(byId[incl].added), Number(byId[incl].pass)]).toEqual([111_000, 0, 0]);
      expect([Number(byId[mg].ent), Number(byId[mg].added), Number(byId[mg].pass)]).toEqual([131_000, 11_000, 20_000]);
    });
  });

  it("collectCodOnDelivery marks pending COD payments berhasil and orders dibayar idempotently", async () => {
    await inTxn(async (tx) => {
      const storeId = await mkStore(tx);
      const orderId = await mkOrder(tx, storeId, "dikirim", 120_000);
      const payId = await mkPayment(tx, { orderId, storeId, method: "cod", amount: 120_000, status: "menunggu" });

      const first = await collectCodOnDelivery(tx, orderId);
      const second = await collectCodOnDelivery(tx, orderId);
      expect(first).toEqual([payId]);
      expect(second).toEqual([]);
      expect(await payStatus(tx, orderId)).toBe("berhasil");
      const [ord] = await rows(tx, sql`select financial_status::text from orders where id = ${orderId}`);
      expect(ord.financial_status).toBe("dibayar");
      expect(await ledgerOf(tx, orderId)).toHaveLength(0);
    });
  });
});

suite("applyOrderStatusChange — stock, payments, transitions (no platform ledger writes)", () => {
  it("restores stock exactly once on batal/retur and refuses leaving terminal states", async () => {
    await inTxn(async (tx) => {
      const storeId = await mkStore(tx);
      const variantId = await mkVariantWithStock(tx, storeId, 10);
      const orderId = await mkOrder(tx, storeId, "diproses");
      await mkLineItem(tx, orderId, variantId, 5);

      expect(await applyOrderStatusChange(tx, { storeId, order: { id: orderId, status: "diproses" }, status: "batal" }))
        .toEqual({ applied: true });
      expect(await stockOf(tx, variantId)).toBe(15);

      expect(await applyOrderStatusChange(tx, { storeId, order: { id: orderId, status: "batal" }, status: "retur" }))
        .toEqual({ applied: false, reason: "terminal-order" });
      expect(await stockOf(tx, variantId)).toBe(15);
    });
  });

  it("→ diproses (a shipment booking or void) moves NO stock, NO payment and NO ledger rows", async () => {
    await inTxn(async (tx) => {
      const storeId = await mkStore(tx);
      const variantId = await mkVariantWithStock(tx, storeId, 10);
      const orderId = await mkOrder(tx, storeId, "dikirim");
      await mkLineItem(tx, orderId, variantId, 3);
      const cod = await mkPayment(tx, { orderId, storeId, method: "cod", status: "menunggu" });

      await applyOrderStatusChange(tx, { storeId, order: { id: orderId, status: "dikirim" }, status: "diproses" });

      const [o] = await rows(tx, sql`select status from orders where id = ${orderId}`);
      expect(o.status).toBe("diproses");
      expect(await stockOf(tx, variantId)).toBe(10);
      expect(await ledgerOf(tx, orderId)).toHaveLength(0);
      const [p] = await rows(tx, sql`select status from payments where id = ${cod}`);
      expect(p.status).toBe("menunggu");
    });
  });

  it("selesai → retur stays legal and restores stock without touching ledger", async () => {
    await inTxn(async (tx) => {
      const storeId = await mkStore(tx);
      const variantId = await mkVariantWithStock(tx, storeId, 10);
      const orderId = await mkOrder(tx, storeId, "selesai");
      await mkLineItem(tx, orderId, variantId, 2);

      expect(await applyOrderStatusChange(tx, { storeId, order: { id: orderId, status: "selesai" }, status: "retur" }))
        .toEqual({ applied: true });
      expect(await stockOf(tx, variantId)).toBe(12);
      const [o] = await rows(tx, sql`select status from orders where id = ${orderId}`);
      expect(o.status).toBe("retur");
      expect(await ledgerOf(tx, orderId)).toHaveLength(0);
    });
  });

  it("fails a still-pending payment so a cancelled order can't be marked paid later", async () => {
    await inTxn(async (tx) => {
      const storeId = await mkStore(tx);
      const orderId = await mkOrder(tx, storeId, "diproses");
      await mkPayment(tx, { orderId, storeId, method: "cod", status: "menunggu" });
      await applyOrderStatusChange(tx, { storeId, order: { id: orderId, status: "diproses" }, status: "batal" });
      expect(await payStatus(tx, orderId)).toBe("gagal");
    });
  });
});
