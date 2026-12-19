import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { textWithoutComments } from "../../../test/source-code";
import type * as ShippingQuote from "@/lib/shipping-quote";
import type * as TrackingEvents from "@/lib/tracking-events";

// ORDER-MANUAL against real PostgreSQL. The quote, the area lookup and the COD policy are stubbed the
// same way `app/api/public/order/route.test.ts` stubs them; everything that writes is real.
const h = vi.hoisted(() => ({ enqueue: vi.fn(async () => null) }));

vi.mock("@/lib/shipping-quote", async (importOriginal) => {
  const actual = await importOriginal<typeof ShippingQuote>();
  return {
    ...actual,
    quoteShipping: vi.fn(async () => ({
      ok: true as const,
      rates: [{ name: "SPX Standard", code: "spx", type: "1", cost: 15_000, etd: "2-3 hari", cod: true, group: "regular" }],
      grams: 500,
      billableGrams: 1_000,
      weightFallback: [],
      codEnabled: true,
      provider: "kiriminaja" as const,
      destinationAreaId: null,
      origin: 1,
      originFrom: "pickup" as const,
      originName: "Gudang Test",
    })),
  };
});
vi.mock("@/lib/data/areas", () => ({
  areaById: vi.fn(async () => ({ id: 321, text: "Coblong, Kota Bandung, Jawa Barat", district: "Coblong", city: "Kota Bandung", province: "Jawa Barat" })),
  resolveDestinationKelurahan: vi.fn(async () => null),
}));
vi.mock("@/lib/cod", () => ({ getCodPolicy: vi.fn(async () => ({ reason: () => null })) }));
// One store offers a payment-plugin method, so only the guard in `placeManualOrder` stands between
// a "QRIS" manual order and the handler creating a prepaid one.
const plugin = vi.hoisted(() => ({ stores: new Set<string>() }));
vi.mock("@/lib/plugins/registry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/plugins/registry")>();
  return {
    ...actual,
    listPluginPaymentMethods: vi.fn(async (storeId: string) =>
      plugin.stores.has(storeId) ? [{ pluginId: "test-pay", code: "QRIS", label: "QRIS (test)", kind: "qris" as const }] : [],
    ),
  };
});
vi.mock("@/lib/tracking-events", async (importOriginal) => {
  const actual = await importOriginal<typeof TrackingEvents>();
  return { ...actual, enqueuePurchase: h.enqueue };
});

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
const runId = randomUUID().slice(0, 8);
const handle = `manual-${runId}`;

let client: Sql;
let placeManualOrder: typeof import("./manual-order").placeManualOrder;
let markInternalOrder: typeof import("./internal-order").markInternalOrder;
let POST: (req: Request) => Promise<Response>;
let purchaseFacts: typeof TrackingEvents.purchaseFacts;
const stores: Record<string, { id: string; slug: string }> = {};

async function addStore(key: string) {
  const slug = `manual-${key}-${runId}`;
  const [account] = await client<{ id: string }[]>`insert into accounts (name) values (${`Manual ${key} ${runId}`}) returning id`;
  const [store] = await client<{ id: string }[]>`
    insert into stores (account_id, name, slug, status, approved_at)
    values (${account.id}, ${`Manual ${key}`}, ${slug}, 'active', now()) returning id`;
  const [product] = await client<{ id: string }[]>`
    insert into products (store_id, title, handle, status, number)
    values (${store.id}, 'Produk Manual', ${handle}, 'active', 1001) returning id`;
  const [variant] = await client<{ id: string }[]>`
    insert into product_variants (product_id, store_id, title, price_idr, weight_grams, position, seq)
    values (${product.id}, ${store.id}, 'Default', 100000, 500, 0, 1) returning id`;
  const [location] = await client<{ id: string }[]>`
    insert into locations (store_id, name, is_default) values (${store.id}, 'Gudang', true) returning id`;
  await client`insert into inventory_levels (variant_id, location_id, available) values (${variant.id}, ${location.id}, 3)`;
  stores[key] = { id: store.id, slug };
}

const input = (over: Record<string, unknown> = {}) => ({
  items: [{ handle, variant: "Default", qty: 1 }],
  customer: { name: "Budi Santoso", phone: "0812 3456 7890" },
  address: { alamat: "Jl. Merdeka No. 10, RT 01/RW 02", kodepos: "40123" },
  destId: 321,
  shipping: { service: "spx", serviceType: "1" },
  payment: "cod" as const,
  ...over,
});

const rawRequest = (slug: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/public/order", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `198.51.100.${Math.floor(Math.random() * 200) + 1}`, ...headers },
    body: JSON.stringify({
      storeSlug: slug,
      items: [{ handle, variant: "Default", qty: 1 }],
      customer: { name: "Budi Santoso", phone: "0812 3456 7890" },
      address: { alamat: "Jl. Merdeka No. 10, RT 01/RW 02", kodepos: "40123" },
      shipping: { service: "spx", serviceType: "1", destId: 321 },
      channelCode: "cod",
      ...extra,
    }),
  });

const state = async (storeId: string) => {
  const orders = await client<{ id: string; number: string; channel: string; source: string; total_idr: string; subtotal_idr: string; shipping_idr: string }[]>`
    select id, number, channel::text, source, total_idr, subtotal_idr, shipping_idr from orders where store_id = ${storeId} order by placed_at, id`;
  const [stock] = await client<{ available: number }[]>`
    select il.available from inventory_levels il join product_variants v on v.id = il.variant_id where v.store_id = ${storeId}`;
  const payments = await client<{ method: string; status: string }[]>`
    select method::text, status::text from payments where store_id = ${storeId} order by id`;
  return { orders: [...orders], available: stock.available, payments: [...payments] };
};

suite("manual order (ORDER-MANUAL) — the Seller's door into the one order handler", () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = URL!;
    client = postgres(URL!, { max: 1 });
    ({ placeManualOrder } = await import("./manual-order"));
    ({ markInternalOrder } = await import("./internal-order"));
    ({ POST } = await import("../app/api/public/order/route"));
    // The REAL sink (the mock above only replaces `enqueuePurchase`).
    ({ purchaseFacts } = await vi.importActual<typeof TrackingEvents>("@/lib/tracking-events"));
    for (const k of ["cod", "pub", "forge", "cross", "other", "stock", "plugin", "transfer"]) await addStore(k);
    plugin.stores.add(stores.plugin.id);
    await client`insert into store_settings (store_id, bank_name, bank_account, bank_holder) values (${stores.transfer.id}, 'BCA', '1234567890', 'PT Uji')`;
    await client`insert into store_payment_methods (store_id, method, enabled) values (${stores.transfer.id}, 'transfer', true)`;
  });
  afterAll(async () => {
    await client?.end();
  });
  beforeEach(() => h.enqueue.mockClear());

  it("COD: written by the order handler with server prices, stock decremented, channel other, no conversion", async () => {
    const r = await placeManualOrder(stores.cod.id, input());
    expect(r.ok).toBe(true);
    const s = await state(stores.cod.id);
    expect(s.orders).toHaveLength(1);
    // Price and ongkir are the server's. The total also carries the handler's own COD fee, so it is
    // reconciled against the row the handler wrote, not against a figure restated here.
    expect(s.orders[0]).toMatchObject({ channel: "other", source: "seller", subtotal_idr: "100000", shipping_idr: "15000" });
    expect(r.ok && r.total).toBe(Number(s.orders[0].total_idr));
    expect(Number(s.orders[0].total_idr)).toBeGreaterThanOrEqual(115_000);
    expect(r.ok && r.orderNumber).toBe(s.orders[0].number);
    expect(s.available).toBe(2);
    expect(s.payments).toEqual([{ method: "cod", status: "menunggu" }]);
    expect(h.enqueue).not.toHaveBeenCalled();
    // The durable half: the cron backfill and "Tandai lunas" build their event from `purchaseFacts`
    // long after the request is gone. For a seller order it must answer "no conversion".
    expect(await purchaseFacts(stores.cod.id, s.orders[0].id)).toBeNull();
  });

  it("the tracking cron's backfill query excludes a seller order (0138)", () => {
    // A claim about raw SQL inside a template string, so comments are stripped but strings are kept.
    const sqlText = textWithoutComments(readFileSync(new globalThis.URL("../app/api/cron/tracking-events/route.ts", import.meta.url), "utf8"));
    const backfill = sqlText.slice(sqlText.indexOf("select o.id::text as id, o.store_id::text as store_id"));
    expect(backfill.slice(0, backfill.indexOf("limit 20"))).toMatch(/and\s+o\.source\s*<>\s*'seller'/);
  });

  it("control: the same order arriving over HTTP is a public one (channel organic, conversion enqueued)", async () => {
    const res = await POST(rawRequest(stores.pub.slug));
    expect(res.status).toBe(200);
    const s = await state(stores.pub.id);
    expect(s.orders[0]).toMatchObject({ channel: "organic", source: "storefront" });
    expect(h.enqueue).toHaveBeenCalledTimes(1);
    // …and the same sink DOES build an event for it, so the null above is the rule, not a dead function.
    expect(await purchaseFacts(stores.pub.id, s.orders[0].id)).toMatchObject({ eventId: `purchase:${s.orders[0].number}` });
  });

  it("no header or body field can claim the inside door", async () => {
    const res = await POST(rawRequest(stores.forge.slug, { internal: true, source: "seller", storeId: stores.forge.id }, { "x-internal-order": "1", "x-tokophi-internal": "seller" }));
    expect(res.status).toBe(200);
    expect((await state(stores.forge.id)).orders[0]).toMatchObject({ channel: "organic", source: "storefront" });
    expect(h.enqueue).toHaveBeenCalledTimes(1);
  });

  it("a marked request naming another store's slug is refused and writes nothing", async () => {
    const req = rawRequest(stores.cross.slug);
    markInternalOrder(req, { source: "seller", storeId: stores.other.id });
    const res = await POST(req);
    expect(res.ok).toBe(false);
    for (const k of ["cross", "other"]) {
      const s = await state(stores[k].id);
      expect(s.orders).toHaveLength(0);
      expect(s.available).toBe(3);
    }
  });

  it("more than the stock: refused with the handler's own message, nothing written", async () => {
    const r = await placeManualOrder(stores.stock.id, input({ items: [{ handle, variant: "Default", qty: 4 }] }));
    expect(r).toMatchObject({ ok: false, field: "items" });
    expect(!r.ok && r.error).toMatch(/stok/i);
    const s = await state(stores.stock.id);
    expect(s.orders).toHaveLength(0);
    expect(s.available).toBe(3);
  });

  it("a payment-plugin method is refused before the handler is reached", async () => {
    const r = await placeManualOrder(stores.plugin.id, input({ payment: "QRIS" }) as never);
    expect(r).toMatchObject({ ok: false, field: "payment" });
    expect((await state(stores.plugin.id)).orders).toHaveLength(0);
  });

  it("bank transfer: order and a waiting transfer payment, stock decremented, no conversion", async () => {
    const r = await placeManualOrder(stores.transfer.id, input({ payment: "transfer" }));
    expect(r).toMatchObject({ ok: true, total: 115_000 });
    const s = await state(stores.transfer.id);
    expect(s.orders[0]).toMatchObject({ channel: "other", source: "seller" });
    expect(await purchaseFacts(stores.transfer.id, s.orders[0].id)).toBeNull();
    expect(s.payments).toEqual([{ method: "transfer", status: "menunggu" }]);
    expect(s.available).toBe(2);
    expect(h.enqueue).not.toHaveBeenCalled();
  });

  it("an unknown store id writes nothing", async () => {
    const before = await client<{ n: number }[]>`select count(*)::int as n from orders`;
    expect(await placeManualOrder(randomUUID(), input())).toEqual({ ok: false, error: "Toko tidak ditemukan." });
    const after = await client<{ n: number }[]>`select count(*)::int as n from orders`;
    expect(after[0].n).toBe(before[0].n);
  });
});
