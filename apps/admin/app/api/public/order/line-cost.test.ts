import { randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type * as ShippingQuote from "@/lib/shipping-quote";
import type * as TrackingEvents from "@/lib/tracking-events";

// 0143 (FIN-REPORT-1220): /api/public/order freezes the variant's modal price onto the order line
// (`order_line_items.unit_cost_idr`) from the SAME `product_variants` row that prices it. A later cost
// edit must not move it; a variant without a cost leaves NULL (never Rp0). Real PostgreSQL; the quote,
// area lookup and COD policy are stubbed exactly as `lib/manual-order.test.ts` stubs them.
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
vi.mock("@/lib/tracking-events", async (importOriginal) => {
  const actual = await importOriginal<typeof TrackingEvents>();
  return { ...actual, enqueuePurchase: vi.fn(async () => null) };
});

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
const runId = randomUUID().slice(0, 8);

let client: Sql;
let POST: (req: Request) => Promise<Response>;
let store: { id: string; slug: string };

const order = (variant: string) =>
  POST(
    new Request("http://localhost/api/public/order", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `198.51.100.${Math.floor(Math.random() * 200) + 1}` },
      body: JSON.stringify({
        storeSlug: store.slug,
        items: [{ handle: `cost-${runId}`, variant, qty: 2 }],
        customer: { name: "Budi Santoso", phone: "0812 3456 7890" },
        address: { alamat: "Jl. Merdeka No. 10, RT 01/RW 02", kodepos: "40123" },
        shipping: { service: "spx", serviceType: "1", destId: 321 },
        channelCode: "cod",
      }),
    }),
  );

const lineOf = async (number: string) =>
  (
    await client<{ unit_cost_idr: string | null; price_idr: string; qty: number }[]>`
      select li.unit_cost_idr, li.price_idr, li.qty from order_line_items li join orders o on o.id = li.order_id
       where o.store_id = ${store.id} and o.number = ${number}`
  )[0];

suite("order line HPP snapshot (0143)", () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = URL!;
    client = postgres(URL!, { max: 1 });
    ({ POST } = await import("./route"));
    const slug = `cost-${runId}`;
    const [account] = await client<{ id: string }[]>`insert into accounts (name) values (${`Cost ${runId}`}) returning id`;
    const [s] = await client<{ id: string }[]>`
      insert into stores (account_id, name, slug, status, approved_at) values (${account.id}, 'Cost Store', ${slug}, 'active', now()) returning id`;
    store = { id: s.id, slug };
    const [product] = await client<{ id: string }[]>`
      insert into products (store_id, title, handle, status, number) values (${s.id}, 'Kaos', ${`cost-${runId}`}, 'active', 1) returning id`;
    const [loc] = await client<{ id: string }[]>`insert into locations (store_id, name, is_default) values (${s.id}, 'Gudang', true) returning id`;
    for (const [title, cost, n] of [["Hitam", 40_000, 1], ["Putih", null, 2]] as const) {
      const [v] = await client<{ id: string }[]>`
        insert into product_variants (product_id, store_id, title, price_idr, cost_idr, weight_grams, position, seq)
        values (${product.id}, ${s.id}, ${title}, 100000, ${cost}, 500, ${n}, ${n}) returning id`;
      await client`insert into inventory_levels (variant_id, location_id, available) values (${v.id}, ${loc.id}, 10)`;
    }
  });
  afterAll(async () => {
    await client?.end();
  });

  it("copies the variant's cost at order time, and a later cost change does not move it", async () => {
    const res = await order("Hitam");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { orderNumber: string };
    expect(await lineOf(body.orderNumber)).toMatchObject({ unit_cost_idr: "40000", price_idr: "100000", qty: 2 });

    await client`update product_variants set cost_idr = 55000 where store_id = ${store.id} and title = 'Hitam'`;
    expect((await lineOf(body.orderNumber)).unit_cost_idr).toBe("40000");

    // …and the NEXT order freezes the new cost.
    const next = (await (await order("Hitam")).json()) as { orderNumber: string };
    expect((await lineOf(next.orderNumber)).unit_cost_idr).toBe("55000");
  });

  it("a variant with no cost leaves the snapshot NULL, never Rp0", async () => {
    const res = await order("Putih");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { orderNumber: string };
    expect((await lineOf(body.orderNumber)).unit_cost_idr).toBeNull();
  });
});
