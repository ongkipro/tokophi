// G-09 (Task 9.10) — ONE order, every surface. A buyer orders through the real public API with an affiliate code
// and a voucher; the seller works it through the real server actions; the buyer saves it to their account. After
// EVERY step the same order is read back with the code each screen uses and compared:
//   Seller list, detail, Affiliate screen, transaction report · affiliate dashboard · buyer account · Super Admin.
// Each surface has its own suite; none of them can notice that two surfaces tell different stories.
//
// Only the edges are faked: the session cookie, Next's request scope, and the courier quote / area / COD policy
// (network). Rows are committed, because the actions open their own transactions, and are deleted in `afterAll`.
import { randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays, wibDay } from "@tokophi/lib/date-range";

const h = vi.hoisted(() => ({ session: null as null | Record<string, unknown> }));
vi.mock("@/lib/auth", async (original) => ({ ...(await original<object>()), getSession: async () => h.session }));
vi.mock("next/cache", async (original) => ({ ...(await original<object>()), revalidatePath: () => {} }));
vi.mock("next/server", async (original) => ({ ...(await original<object>()), after: () => {} })); // mail + plugin hooks
vi.mock("@/lib/data/areas", () => ({
  areaById: async () => ({ id: 321, text: "Coblong, Kota Bandung, Jawa Barat", district: "Coblong", city: "Kota Bandung", province: "Jawa Barat" }),
  resolveDestinationKelurahan: async () => null,
}));
vi.mock("@/lib/cod", async (original) => ({ ...(await original<object>()), getCodPolicy: async () => ({ reason: () => null }) }));
vi.mock("@/lib/shipping-quote", async (original) => ({
  ...(await original<object>()),
  quoteShipping: async () => ({
    ok: true, grams: 500, billableGrams: 1000, weightFallback: [], codEnabled: true, provider: "mengantar",
    destinationAreaId: "area-1", origin: 1, originFrom: "pickup", originName: "Gudang",
    rates: [{ name: "SPX Standard", code: "spx", type: "1", cost: 15_000, etd: "2-3 hari", cod: true, group: "regular" }],
  }),
}));

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
const run = randomUUID().slice(0, 8);
const slug = `eco-${run}`;
const handle = `kaos-${run}`;
const CODE = `ECO${run.slice(0, 5).toUpperCase()}`;
const VOUCHER = `HEMAT${run}`.toUpperCase();
const HOLD_DAYS = 3;
const GOODS = 99_000; // Rp100.000 less the Rp1.000 voucher
const COMMISSION = 9_900; // 10% of it

async function modules() {
  const [order, orders, pay, aff, list, detail, affData, report, daily, account, buyer, affiliate, platform] = await Promise.all([
    import("../apps/admin/app/api/public/order/route"),
    import("@/lib/actions/orders"),
    import("@/lib/actions/transfer-payment"),
    import("@/lib/actions/affiliates"),
    import("@/lib/data/orders"),
    import("@/lib/data/order-detail"),
    import("@/lib/data/affiliates"),
    import("@/lib/data/finance-report"),
    import("@/lib/data/analytics"),
    import("../apps/account/src/data/account"),
    import("../apps/account/src/data/orders"),
    import("../apps/affiliate/src/data/affiliate"),
    import("../apps/super-admin/lib/data"),
  ]);
  const { db } = await import("@tokophi/db");
  return { order, orders, pay, aff, list, detail, affData, report, daily, account, buyer, affiliate, platform, db };
}
let m: Awaited<ReturnType<typeof modules>>;
let client: Sql;
const NONE = "00000000-0000-0000-0000-000000000000"; // so the cleanup still runs when the setup fails half way
let accountId = NONE, userId = NONE, storeId = NONE, variantId = NONE, affAccountId = NONE, buyerId = NONE;
let seq = 0;

beforeAll(async () => {
  if (!URL) return;
  process.env.DATABASE_URL = URL; // the app modules open their pool on import
  vi.stubEnv("ACCOUNT_CLAIM_SECRET", "e".repeat(40));
  client = postgres(URL, { max: 1, onnotice: () => {} });
  m = await modules();
  const one = async (q: Promise<unknown>) => ((await q) as { id: string }[])[0]!.id;
  accountId = await one(client`insert into accounts (name) values (${slug}) returning id`);
  storeId = await one(client`insert into stores (account_id, name, slug, status, approved_at, current_period_end, first_invoice_paid)
    values (${accountId}, 'Toko Eko', ${slug}, 'active', now(), now() + interval '30 days', true) returning id`);
  userId = await one(client`insert into users (name, email, password_hash) values ('Pemilik', ${slug + "@demo.local"}, 'x') returning id`);
  await client`insert into store_users (store_id, user_id, role, accepted_at) values (${storeId}, ${userId}, 'owner', now())`;
  h.session = { userId, storeId, role: "owner", email: slug + "@demo.local", name: "Pemilik" };
  await client`insert into store_settings (store_id, affiliate_enabled, affiliate_rate_bps, affiliate_hold_days, bank_name, bank_account, bank_holder)
    values (${storeId}, true, 1000, ${HOLD_DAYS}, 'BCA', '1234567890', 'Toko Eko')`;
  await client`insert into store_payment_methods (store_id, method, enabled) values (${storeId}, 'transfer', true)`;
  const productId = await one(client`insert into products (store_id, title, handle, status, number) values (${storeId}, 'Kaos', ${handle}, 'active', 1001) returning id`);
  variantId = await one(client`insert into product_variants (product_id, store_id, title, price_idr, cost_idr, weight_grams, position, seq)
    values (${productId}, ${storeId}, 'Default', 100000, 40000, 500, 0, 1) returning id`);
  const loc = await one(client`insert into locations (store_id, name, is_default) values (${storeId}, 'Gudang', true) returning id`);
  await client`insert into inventory_levels (variant_id, location_id, available) values (${variantId}, ${loc}, 10)`;
  await client`insert into discounts (store_id, code, kind, value, min_purchase_idr, usage_limit, used_count, status)
    values (${storeId}, ${VOUCHER}, 'nominal', 1000, 0, 10, 0, 'aktif')`;
  affAccountId = await one(client`insert into affiliate_accounts (email, name, phone, password_hash) values (${"aff-" + slug + "@demo.local"}, 'Mitra', '6281111111111', 'x') returning id`);
  await client`insert into affiliates (store_id, account_id, code, name, phone, status) values (${storeId}, ${affAccountId}, ${CODE}, 'Mitra', '6281111111111', 'aktif')`;
  const email = `buyer-${slug}@demo.local`;
  buyerId = (await m.account.upsertAccountBySub(m.db, { sub: `dev:${email}`, email, name: "Budi" }))!;
}, 60_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  if (!client) return;
  await client.begin(async (tx) => {
    await tx`set local session_replication_role = 'replica'`; // financial rows refuse an ordinary DELETE
    await tx`delete from order_line_items where order_id in (select id from orders where store_id = ${storeId})`;
    await tx`delete from fulfillments where order_id in (select id from orders where store_id = ${storeId})`;
    await tx`delete from discount_usages where discount_id in (select id from discounts where store_id = ${storeId})`;
    await tx`delete from inventory_levels where variant_id = ${variantId}`;
    await tx`delete from customer_addresses where customer_id in (select id from customers where store_id = ${storeId})`;
    const scoped = await tx<{ t: string }[]>`select c.table_name as t from information_schema.columns c
      join information_schema.tables b using (table_schema, table_name)
      where c.table_schema = 'public' and c.column_name = 'store_id' and b.table_type = 'BASE TABLE'`;
    for (const { t } of scoped) await tx`delete from ${tx(t)} where store_id = ${storeId}`;
    await tx`delete from buyer_sessions where buyer_id = ${buyerId}`;
    await tx`delete from buyer_accounts where id = ${buyerId}`;
    await tx`delete from affiliate_accounts where id = ${affAccountId}`;
    await tx`delete from stores where id = ${storeId}`;
    await tx`delete from users where id = ${userId}`;
    await tx`delete from accounts where id = ${accountId}`;
  });
  await client.end();
});

/** Checkout, exactly as the storefront posts it, then the buyer saves the order from the success page. */
async function buy(channelCode: "transfer" | "cod") {
  seq += 1;
  const res = await m.order.POST(new Request("http://localhost/api/public/order", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `192.0.2.${seq}` },
    body: JSON.stringify({
      storeSlug: slug, sessionId: `${slug}-${seq}`, affiliateCode: CODE, discountCode: VOUCHER, channelCode,
      items: [{ handle, name: "x", variant: "Default", qty: 1, price: 100000 }],
      customer: { name: "Budi Santoso", phone: "0812 3456 7890", email: "budi@example.test" },
      address: { alamat: "Jl. Merdeka No. 10, RT 01/RW 02", kota: "x", provinsi: "x", kodepos: "40123" },
      shipping: { service: "spx", serviceType: "1", destId: 321 },
    }),
  }));
  const body = (await res.json()) as { ok?: boolean; orderNumber: string; total: number; claimToken: string };
  expect(res.status, JSON.stringify(body)).toBe(200);
  expect(await m.buyer.claimOrder(m.db, buyerId, body.claimToken, "yes")).toEqual({ ok: true, orderNumber: body.orderNumber });
  const [row] = await client<{ total: number }[]>`select total_idr::int as total from orders where store_id = ${storeId} and number = ${body.orderNumber}`;
  return { number: body.orderNumber, total: row!.total };
}

type Expected = { status: string; paid: boolean; payment: string; commission: string; dana: string };
/** Reads the order the way every screen does, and requires one story. */
async function everySurface(o: { number: string; total: number }, want: Expected) {
  const span = { from: addDays(wibDay(new Date()), -1), to: wibDay(new Date()) };
  const list = (await m.list.getOrderList({ pageSize: 50 })).rows.find((r) => r.number === o.number)!;
  const detail = (await m.detail.getOrderDetail(o.number))!;
  const program = await m.affData.getAffiliateProgram();
  const sellerComm = program.commissions.find((c) => c.orderNumber === o.number)!;
  const report = (await m.report.getFinanceReportAll(span)).find((r) => r.number === o.number)!;
  const ledger = await m.affiliate.myCommissions(m.db, affAccountId);
  const mine = ledger.rows.find((r) => r.orderNumber === o.number)!;
  const buyer = (await m.buyer.myOrder(m.db, buyerId, o.number))!;
  const hub = (await m.buyer.myOrders(m.db, buyerId)).find((r) => r.number === o.number)!;

  const at = `${o.number} ${want.status}`;
  expect({ list: list.status, commission: sellerComm.orderStatus, report: report.status, buyer: buyer.status, hub: hub.status }, at)
    .toEqual({ list: want.status, commission: want.status, report: want.status, buyer: want.status, hub: want.status });
  expect({ list: list.total, report: report.total, buyer: buyer.totalIdr, hub: hub.totalIdr }, at)
    .toEqual({ list: o.total, report: o.total, buyer: o.total, hub: o.total });
  expect({ list: list.paid, detail: detail.paid, buyer: buyer.payment!.status, dana: report.dana }, at)
    .toEqual({ list: want.paid, detail: want.paid, buyer: want.payment, dana: want.dana });
  // The commission: same amount, same base, same state on four screens.
  expect({ list: list.affiliate!.state, detail: detail.affiliate!.state, screen: sellerComm.state, affiliate: mine.state }, at)
    .toEqual({ list: want.commission, detail: want.commission, screen: want.commission, affiliate: want.commission });
  for (const c of [detail.affiliate!, sellerComm, mine]) expect({ base: c.baseIdr, amount: c.commissionIdr }, at).toEqual({ base: GOODS, amount: COMMISSION });
  expect(list.affiliate!.commissionIdr).toBe(COMMISSION);
  // What the seller earns is one figure, and the seller never holds more than the buyer paid.
  expect(list.sellerEntitlement, at).toBe(report.entitlement);
  // Totals over every order so far.
  const [row] = program.affiliates;
  const [store] = await m.affiliate.myAffiliateStores(m.db, affAccountId);
  expect({ held: store.heldIdr, ready: store.readyIdr, paid: store.paidIdr, orders: store.orders }, at)
    .toEqual({ held: row.heldIdr, ready: row.owedIdr, paid: row.paidIdr, orders: row.orders });
  expect(program.totals.readyIdr, at).toBe(store.readyIdr);
  return { buyer, mine, report };
}
const act = async (number: string, status: "dikirim" | "selesai" | "retur" | "batal") =>
  expect(await m.orders.setOrderStatus(`#${number}`, status), `${number} → ${status}`).toEqual({ applied: true });
const commissionId = async (number: string) =>
  (await client<{ id: string }[]>`select c.id from affiliate_commissions c join orders o on o.id = c.order_id where o.store_id = ${storeId} and o.number = ${number}`)[0]!.id;
const endHold = (number: string) =>
  client`update affiliate_commissions set eligible_at = now() - interval '1 minute' where order_id = (select id from orders where store_id = ${storeId} and number = ${number})`;
const stock = async () => (await client<{ n: number }[]>`select available::int as n from inventory_levels where variant_id = ${variantId}`)[0]!.n;

suite("one order tells the same story on every surface", () => {
  it("transfer: order → paid → shipped → done → held → ready → commission paid → returned", async () => {
    const o = await buy("transfer");
    expect(await stock()).toBe(9);
    let s = await everySurface(o, { status: "baru", paid: false, payment: "menunggu", commission: "belum_selesai", dana: "belum_dibayar" });
    expect(s.buyer.payment!.transfer).toEqual({ bank: "BCA", account: "1234567890", holder: "Toko Eko" });
    // Nothing can be shipped before the money is confirmed.
    expect(await m.orders.setOrderStatus(o.number, "dikirim")).toEqual({ applied: false, reason: "unpaid-order" });

    expect(await m.pay.markTransferPaid(o.number)).toMatchObject({ ok: true, amountIdr: o.total });
    s = await everySurface(o, { status: "diproses", paid: true, payment: "berhasil", commission: "belum_selesai", dana: "dibayar" });
    expect(s.buyer.payment!.transfer).toBeNull();

    await act(o.number, "dikirim");
    await everySurface(o, { status: "dikirim", paid: true, payment: "berhasil", commission: "belum_selesai", dana: "dibayar" });

    await act(o.number, "selesai");
    s = await everySurface(o, { status: "selesai", paid: true, payment: "berhasil", commission: "ditahan", dana: "dibayar" });
    const held = (s.mine.eligibleAt!.getTime() - Date.now()) / 86_400_000;
    expect(held).toBeGreaterThan(HOLD_DAYS - 0.01);
    expect(held).toBeLessThanOrEqual(HOLD_DAYS + 0.01);
    expect((await m.aff.markCommissionPaid(await commissionId(o.number))).ok).toBe(false); // still inside the return window

    await endHold(o.number);
    await everySurface(o, { status: "selesai", paid: true, payment: "berhasil", commission: "siap", dana: "dibayar" });
    expect(await m.aff.markCommissionPaid(await commissionId(o.number), "Transfer BCA")).toEqual({ ok: true });
    s = await everySurface(o, { status: "selesai", paid: true, payment: "berhasil", commission: "dibayar", dana: "dibayar" });
    expect(s.mine.paidNote).toBe("Transfer BCA");

    // Returned after the affiliate was paid: the seller already sent that money, so it stays `dibayar` everywhere.
    await act(o.number, "retur");
    await everySurface(o, { status: "retur", paid: true, payment: "berhasil", commission: "dibayar", dana: "retur" });
    expect(await stock()).toBe(10);
    expect(await m.orders.setOrderStatus(o.number, "selesai")).toEqual({ applied: false, reason: "terminal-order" });
  }, 60_000);

  it("COD: money and commission appear only on delivery; a return before the payout voids the commission", async () => {
    const o = await buy("cod");
    await everySurface(o, { status: "baru", paid: false, payment: "menunggu", commission: "belum_selesai", dana: "cod_kurir" });
    await act(o.number, "dikirim");
    await everySurface(o, { status: "dikirim", paid: false, payment: "menunggu", commission: "belum_selesai", dana: "cod_kurir" });
    await act(o.number, "selesai");
    await everySurface(o, { status: "selesai", paid: true, payment: "berhasil", commission: "ditahan", dana: "dibayar" });
    await act(o.number, "retur");
    await everySurface(o, { status: "retur", paid: true, payment: "berhasil", commission: "batal", dana: "retur" });
    await endHold(o.number);
    expect((await m.aff.markCommissionPaid(await commissionId(o.number))).ok).toBe(false); // voided is never payable
  }, 60_000);

  it("a cancelled unpaid order is cancelled everywhere, and the store totals agree across Seller and Super Admin", async () => {
    const o = await buy("transfer");
    await act(o.number, "batal");
    const s = await everySurface(o, { status: "batal", paid: false, payment: "gagal", commission: "batal", dana: "batal" });
    expect(s.buyer.payment!.transfer).toBeNull(); // never ask for money on a cancelled order
    expect(await m.pay.markTransferPaid(o.number)).toMatchObject({ ok: false, code: "order_closed" });
    expect(await stock()).toBe(10);

    const live = (await m.list.getOrderList({ pageSize: 50 })).rows.filter((r) => r.status !== "batal");
    const store = (await m.platform.getStoreById(storeId))!;
    expect({ gmv: store.gmv, orders: store.orders }).toEqual({ gmv: live.reduce((n, r) => n + r.total, 0), orders: live.length });
    const today = (await m.daily.getDailyStats()).at(-1)!;
    expect({ sales: today.sales, orders: today.orders }).toEqual({ sales: live.reduce((n, r) => n + r.sellerEntitlement, 0), orders: live.length });
  }, 60_000);
});
