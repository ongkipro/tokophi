import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { sql } from "drizzle-orm";
import { addDays, wibDay } from "@tokophi/lib/date-range";
import type { Tx } from "@/lib/tenant";
import { summarize } from "./finance-report-model";

// LAPORAN TRANSAKSI (FIN-REPORT-1220) against real Postgres, under the tenant role, rolled back.
// The report is driven through the seam the page and the CSV use (`financeReportRows`), never re-typed.
// Pinned: totals = Σ rows; Hak Seller reconciles with Penghasilan (`earningsRows`) and with the Dashboard
// producer (`dailyStatsRows`: sales − uncollected); unpaid / cancelled are visible with the right Dana
// but out of every collected total; HPP is unknown when a variant has no cost; another store is invisible.
const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;

let client: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle>;
type Db = typeof db;
let financeReportRows: (typeof import("./finance-report"))["financeReportRows"];
let affiliateInvoice: (typeof import("./affiliate-invoice"))["affiliateInvoice"];
let earningsRows: (typeof import("./finance"))["earningsRows"];
let dailyStatsRows: (typeof import("./analytics"))["dailyStatsRows"];

beforeAll(async () => {
  if (!URL) return;
  process.env.DATABASE_URL ??= URL;
  ({ financeReportRows } = await import("./finance-report"));
  ({ affiliateInvoice } = await import("./affiliate-invoice"));
  ({ earningsRows } = await import("./finance"));
  ({ dailyStatsRows } = await import("./analytics"));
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

async function mkStore(tx: Db) {
  const a = await rows(tx, sql`insert into accounts (name) values ('Report Acc') returning id`);
  const s = await rows(tx, sql`insert into stores (account_id, name, slug) values (${a[0].id}, 'Report Store', ${"fr-" + ++seq}) returning id`);
  const storeId = s[0].id as string;
  const [p] = await rows(tx, sql`insert into products (store_id, title, handle, number) values (${storeId}, 'Kaos', ${"kaos-" + seq}, 1) returning id`);
  const variant = async (cost: number | null, n: number) =>
    (await rows(tx, sql`insert into product_variants (product_id, store_id, title, price_idr, cost_idr, position, seq)
      values (${p.id}, ${storeId}, ${"V" + n}, 100000, ${cost}, ${n}, ${n}) returning id`))[0].id as string;
  return { storeId, withCost: await variant(40_000, 1), noCost: await variant(null, 2) };
}

type OrderOpts = {
  status?: string;
  financial?: string;
  method?: "transfer" | "cod";
  mengantar?: boolean;
  financials?: boolean;
  lines?: { variantId: string; qty: number; unitCost?: number | null }[];
};
/** An order the way /api/public/order writes it: orders + order_financials + payment + line items. */
async function mkOrder(tx: Db, storeId: string, goods: number, ship: number, o: OrderOpts = {}) {
  const cod = o.method === "cod";
  const codFee = cod ? Math.max(2_500, Math.round((goods + ship) * 0.03)) : 0;
  const codVat = Math.round(codFee * 0.11);
  const total = goods + ship + codFee + codVat;
  const [ord] = await rows(tx, sql`
    insert into orders (store_id, number, status, financial_status, placed_at, subtotal_idr, shipping_idr, total_idr, shipping_provider)
    values (${storeId}, ${"FR-" + ++seq}, ${o.status ?? "selesai"}::order_status, ${o.financial ?? "dibayar"}::financial_status,
            now() - interval '1 hour', ${goods}, ${ship}, ${total}, ${o.mengantar === false ? null : "mengantar"})
    returning id, number`);
  if (o.financials !== false) {
    await rows(tx, sql`
      insert into order_financials (store_id, order_id, goods_proceeds_idr, shipping_charged_idr,
        cod_fee_before_vat_idr, cod_fee_vat_idr, cod_fee_final_idr, order_payable_idr)
      values (${storeId}, ${ord.id}, ${goods}, ${ship}, ${codFee}, ${codVat}, ${codFee + codVat}, ${total}) returning id`);
  }
  await rows(tx, sql`
    insert into payments (order_id, store_id, method, amount_idr, status, provider, admin_fee, total, paid_at)
    values (${ord.id}, ${storeId}, ${o.method ?? "transfer"}::payment_method, ${total},
            ${o.financial === "dibayar" || o.financial == null ? "berhasil" : "menunggu"}::payment_status,
            ${cod ? "cod" : "manual"}, 0, ${total}, ${o.financial === "dibayar" || o.financial == null ? sql`now()` : null}) returning id`);
  for (const l of o.lines ?? []) {
    await rows(tx, sql`
      insert into order_line_items (order_id, variant_id, title, qty, price_idr, total_idr, unit_cost_idr)
      values (${ord.id}, ${l.variantId}, 'Kaos', ${l.qty}, 100000, ${100000 * l.qty}, ${l.unitCost ?? null}) returning id`);
  }
  return { id: ord.id as string, number: ord.number as string, total };
}
const asTenant = (tx: Db, storeId: string) =>
  tx.execute(sql`select set_config('app.store_id', ${storeId}, true)`).then(() => tx.execute(sql`set local role tokophi_app`));
const T = (tx: Db) => tx as unknown as Tx;
const today = () => wibDay(new Date());
const span = () => ({ from: addDays(today(), -6), to: today() });

suite("Laporan Transaksi (real Postgres, under RLS)", () => {
  it("totals = Σ collected rows; unpaid / cancelled / COD-in-transit are visible but excluded; HPP snapshot vs estimate vs unknown", async () => {
    await inTxn(async (tx) => {
      const { storeId, withCost, noCost } = await mkStore(tx);
      // 1 — paid transfer, cost SNAPSHOT at order time (35.000) differs from today's cost (40.000).
      const a = await mkOrder(tx, storeId, 200_000, 20_000, { lines: [{ variantId: withCost, qty: 2, unitCost: 35_000 }] });
      // 2 — delivered COD, no snapshot (pre-0143 line) → falls back to today's cost → "estimasi".
      const b = await mkOrder(tx, storeId, 100_000, 15_000, { method: "cod", lines: [{ variantId: withCost, qty: 1 }] });
      // 3 — paid, but one line's variant has no cost at all → HPP unknown, margin "—".
      const c = await mkOrder(tx, storeId, 300_000, 10_000, { lines: [{ variantId: withCost, qty: 1, unitCost: 35_000 }, { variantId: noCost, qty: 2 }] });
      // 4 — VA/transfer never paid.
      const d = await mkOrder(tx, storeId, 500_000, 25_000, { status: "baru", financial: "pending" });
      // 5 — paid, then cancelled.
      const e = await mkOrder(tx, storeId, 70_000, 9_000, { status: "batal", financial: "dibayar" });
      // 6 — COD still with the courier.
      const f = await mkOrder(tx, storeId, 90_000, 12_000, { status: "dikirim", financial: "pending", method: "cod" });
      // 7 — legacy: no order_financials, no Mengantar stamp.
      const g = await mkOrder(tx, storeId, 60_000, 8_000, { financials: false, mengantar: false });
      // affiliate commissions: pending on #1, batal on #5
      const [aff] = await rows(tx, sql`insert into affiliates (store_id, name, phone, code) values (${storeId}, 'Rina', '6281234567890', ${"RINA" + seq}) returning id`);
      await rows(tx, sql`insert into affiliate_commissions (store_id, affiliate_id, order_id, source, base_idr, commission_idr, status)
        values (${storeId}, ${aff.id}, ${a.id}, 'kode', 200000, 20000, 'pending'), (${storeId}, ${aff.id}, ${e.id}, 'kode', 70000, 7000, 'batal') returning id`);

      // Another store's paid order on the same day must never appear.
      const other = await mkStore(tx);
      const foreign = await mkOrder(tx, other.storeId, 999_000, 1_000);

      await asTenant(tx, storeId);
      const report = await financeReportRows(T(tx), storeId, span());
      const byNumber = new Map(report.map((r) => [r.number, r]));

      expect(report).toHaveLength(7);
      expect(byNumber.has(foreign.number)).toBe(false);
      // Even naming the other store's id cannot read it: RLS returns nothing for a foreign tenant.
      expect(await financeReportRows(T(tx), other.storeId, span())).toHaveLength(0);

      expect(byNumber.get(a.number)).toMatchObject({ dana: "dibayar", destination: "rekening_seller", collected: true, hpp: 70_000, hppState: "snapshot", commissionOwed: 20_000 });
      expect(byNumber.get(b.number)).toMatchObject({ dana: "dibayar", destination: "mengantar_seller", hpp: 40_000, hppState: "estimasi" });
      expect(byNumber.get(c.number)).toMatchObject({ hpp: null, hppState: "unknown", margin: null });
      expect(byNumber.get(d.number)).toMatchObject({ dana: "belum_dibayar", collected: false });
      expect(byNumber.get(e.number)).toMatchObject({ dana: "batal", collected: false, commissionOwed: 0 });
      expect(byNumber.get(f.number)).toMatchObject({ dana: "cod_kurir", collected: false });
      expect(byNumber.get(g.number)).toMatchObject({ arm: "lama", goodsDiscount: null, taxAdded: null, codFee: null });

      // Mengantar identity (spec B.3 #4): Hak Seller = what the buyer paid.
      for (const o of [a, b, c]) expect(byNumber.get(o.number)!.entitlement).toBe(o.total);
      // Margin = net − commission − HPP.
      const ra = byNumber.get(a.number)!;
      expect(ra.margin).toBe(ra.netEst - 20_000 - 70_000);

      const t = summarize(report);
      const collected = report.filter((r) => r.collected);
      expect(collected.map((r) => r.number).sort()).toEqual([a, b, c, g].map((o) => o.number).sort());
      const sum = (k: "entitlement" | "netEst" | "total" | "subtotal" | "shippingCharged") => collected.reduce((s, r) => s + r[k], 0);
      expect(t.collected.orders).toBe(4);
      expect(t.collected.entitlement).toBe(sum("entitlement"));
      expect(t.collected.netEst).toBe(sum("netEst"));
      expect(t.collected.buyerTotal).toBe(sum("total"));
      expect(t.collected.goods).toBe(sum("subtotal"));
      expect(t.collected.shippingCharged).toBe(sum("shippingCharged"));
      expect(t.collected.deductionsEst).toBe(t.collected.entitlement - t.collected.netEst);
      expect(t.collected.hpp).toBe(70_000 + 40_000 + 60_000 * 0); // the legacy order has no lines → unknown
      expect(t.collected.hppOrders).toBe(2);
      expect(t.collected.hppUnknownOrders).toBe(2);
      expect(t.collected.commissionOwed).toBe(20_000);
      // Per affiliate: the same set K, so it adds up to the total; the cancelled order's commission counts nowhere.
      expect(t.byAffiliate).toEqual({
        [aff.id as string]: { orders: 1, total: a.total, entitlement: ra.entitlement, netEst: ra.netEst, name: "Rina", code: ra.affiliateCode, commission: 20_000, commissionPaid: 0 },
      });
      // The invoice lists every order of that affiliate, and only a non-cancelled one is owed.
      const inv = (await affiliateInvoice(T(tx), storeId, aff.id as string, span()))!;
      expect(inv.lines.map((l) => [l.number, l.commission, l.state]).sort()).toEqual([[a.number, 20_000, "belum_selesai"], [e.number, 7_000, "batal"]].sort());
      expect(inv.totals).toEqual({ orders: 1, base: 200_000, commission: 20_000, dibayar: 0, ditahan: 20_000, siap: 0 });
      // Another store cannot open it, and a malformed id is a 404 rather than a query error.
      expect(await affiliateInvoice(T(tx), other.storeId, aff.id as string, span())).toBeNull();
      expect(await affiliateInvoice(T(tx), storeId, "x", span())).toBeNull();
      expect(t.unpaid).toEqual({ orders: 1, total: d.total });
      expect(t.codInTransit).toEqual({ orders: 1, total: f.total });
      expect(t.cancelled).toBe(1);
      expect(Object.values(t.byMethod).reduce((s, x) => s + x.entitlement, 0)).toBe(t.collected.entitlement);
      expect(Object.values(t.byDestination).reduce((s, x) => s + (x?.total ?? 0), 0)).toBe(t.collected.buyerTotal);

      // Reconciliation with Penghasilan: the same set K, the same view, the same WIB days.
      const days = await earningsRows(T(tx), span());
      expect(days.reduce((s, x) => s + x.gross, 0)).toBe(t.collected.entitlement);
      // …and with the Dashboard producer: order-based sales minus the labelled "belum dibayar/retur".
      const series = (await dailyStatsRows(T(tx))).filter((x) => x.date >= span().from && x.date <= span().to);
      const dash = series.reduce((s, x) => s + x.sales, 0);
      const uncollected = series.reduce((s, x) => s + x.uncollected, 0);
      expect(dash - uncollected).toBe(t.collected.entitlement);
      expect(uncollected).toBe(d.total + f.total);
    });
  });

  it("a retur order is visible as Retur and leaves both Keuangan and the Dashboard's collected figure", async () => {
    await inTxn(async (tx) => {
      const { storeId } = await mkStore(tx);
      const paid = await mkOrder(tx, storeId, 100_000, 10_000);
      const back = await mkOrder(tx, storeId, 80_000, 10_000, { status: "retur", financial: "dibayar" });
      await asTenant(tx, storeId);
      const report = await financeReportRows(T(tx), storeId, span());
      expect(report.find((r) => r.number === back.number)).toMatchObject({ dana: "retur", collected: false });
      const t = summarize(report);
      expect(t.collected.entitlement).toBe(paid.total);
      expect(t.returned).toBe(1);
      const series = (await dailyStatsRows(T(tx))).filter((x) => x.date >= span().from && x.date <= span().to);
      expect(series.reduce((s, x) => s + x.sales - x.uncollected, 0)).toBe(paid.total);
    });
  });
});
