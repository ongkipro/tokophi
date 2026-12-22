import { createHash, randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type * as ShippingQuote from "@/lib/shipping-quote";
import { verifyClaimToken } from "@tokophi/lib/claim-token";
import { SHIPPING_QUOTE_UNAVAILABLE } from "@/lib/public-guard";

const h = vi.hoisted(() => {
  const state = {
    beforeQuote: null as null | ((storeId: string) => Promise<void>),
    // SHIP-MENGANTAR: a per-store quote override, so a fixture can be priced "by Mengantar".
    quotes: new Map<string, unknown>(),
    codPolicies: new Map<string, { reason: (req: { courier?: string | null; providerRateCod?: boolean }) => string | null }>(),
  };
  const quoteShipping = vi.fn(async (input: { storeId: string }) => {
    await state.beforeQuote?.(input.storeId);
    if (state.quotes.has(input.storeId)) return state.quotes.get(input.storeId);
    return {
      ok: true as const,
      rates: [
        {
          name: "SPX Standard",
          code: "spx",
          type: "1",
          cost: 15_000,
          etd: "2-3 hari",
          cod: true,
          group: "regular",
        },
      ],
      grams: 500,
      billableGrams: 1_000,
      weightFallback: [],
      codEnabled: true,
      provider: "kiriminaja" as const,
      destinationAreaId: null,
      origin: 1,
      originFrom: "pickup" as const,
      originName: "Gudang Test",
    };
  });
  return { state, quoteShipping };
});

vi.mock("@/lib/data/areas", () => ({
  areaById: vi.fn(async () => ({
    id: 321,
    text: "Coblong, Kota Bandung, Jawa Barat",
    district: "Coblong",
    city: "Kota Bandung",
    province: "Jawa Barat",
  })),
  // The destination subdistrict is resolved against the district (Task 8.17). These fixtures name no
  // kelurahan, which is the ORDINARY case — the checkout only asks where the postcode is ambiguous —
  // so the honest stub is "nothing resolved" and the order stores NULL for both columns.
  resolveDestinationKelurahan: vi.fn(async () => null),
}));
vi.mock("@/lib/cod", () => ({
  getCodPolicy: vi.fn(async (storeId: string) => h.state.codPolicies.get(storeId) ?? { reason: () => null }),
}));
// SOM-5: Buyer order paths never import or call platform AutoLaris. Prepaid non-transfer channels
// arrive through active per-store payment plugins (`@/lib/plugins/registry`). `gateway.mode` toggles
// the test plugin's response per test:
//   · "off"    → plugin offers `mgChannel` at preflight, returns `{ handled: false }` (503 after commit)
//   · "refuse" → explicit provider refusal (`outcome: "refused"`, marks shell `gagal`, 502)
//   · "throw"  → unknown transport error (`outcome: "unknown"`, leaves shell `menunggu`, 502)
const gateway = vi.hoisted(() => ({
  mode: "off" as "off" | "refuse" | "throw",
  pluginStores: new Set<string>(),
}));
vi.mock("@/lib/plugins/registry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/plugins/registry")>();
  return {
    ...actual,
    listPluginPaymentMethods: vi.fn(async (storeId: string) =>
      gateway.pluginStores.has(storeId)
        ? [{ pluginId: "test-pay", code: mgChannel, label: "QRIS (test)", kind: "qris" as const }]
        : [],
    ),
    runPluginStartPayment: vi.fn(async () => {
      if (gateway.mode === "refuse") {
        return {
          handled: true as const,
          ok: false as const,
          pluginId: "test-pay",
          outcome: "refused" as const,
          error: "Metode ini sedang tidak tersedia.",
          sellerReason: "rc=07 kata-kata vendor",
        };
      }
      if (gateway.mode === "throw") {
        return {
          handled: true as const,
          ok: false as const,
          pluginId: "test-pay",
          outcome: "unknown" as const,
          error: "Metode ini sedang tidak tersedia.",
        };
      }
      return { handled: false as const };
    }),
  };
});
vi.mock("@/lib/shipping-quote", async (importOriginal) => {
  const actual = await importOriginal<typeof ShippingQuote>();
  return { ...actual, quoteShipping: h.quoteShipping };
});

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
const runId = randomUUID().slice(0, 8);
const handle = `availability-${runId}`;
const discountCode = `ORDER-${runId}`;
const sessionId = `checkout-${runId}`;
const AFF_CODE = `MITRA${runId.slice(0, 4).toUpperCase()}`;
const SELF_CODE = `SELF${runId.slice(0, 4).toUpperCase()}`;
/** The canonical form of the request's "0812 3456 7890" — what the route must hand to attribution. */
const BUYER_PHONE = "6281234567890";
const mgChannel = `MGT${runId}`;

let client: Sql;
let POST: (request: Request) => Promise<Response>;
let accountId = "";

type Fixture = {
  id: string;
  slug: string;
  customerId: string;
};
const fixtures: Record<string, Fixture> = {};

async function addStore(
  key: string,
  lifecycle: {
    status: "trial" | "active" | "past_due" | "suspended";
    approvedAt: Date | null;
    suspendedAt: Date | null;
  },
) {
  const slug = `order-${key}-${runId}`;
  const [store] = await client<{ id: string }[]>`
    insert into stores (
      account_id, name, slug, status, approved_at, suspended_at
    ) values (
      ${accountId}, ${`Order ${key}`}, ${slug}, ${lifecycle.status},
      ${lifecycle.approvedAt}, ${lifecycle.suspendedAt}
    ) returning id
  `;
  const [product] = await client<{ id: string }[]>`
    insert into products (store_id, title, handle, status, number)
    values (${store.id}, 'Produk Batas Toko', ${handle}, 'active', 1001)
    returning id
  `;
  const [variant] = await client<{ id: string }[]>`
    insert into product_variants (
      product_id, store_id, title, price_idr, weight_grams, position, seq
    ) values (
      ${product.id}, ${store.id}, 'Default', 100000, 500, 0, 1
    ) returning id
  `;
  const [location] = await client<{ id: string }[]>`
    insert into locations (store_id, name, is_default)
    values (${store.id}, 'Gudang Test', true)
    returning id
  `;
  await client`
    insert into inventory_levels (variant_id, location_id, available)
    values (${variant.id}, ${location.id}, 10)
  `;
  await client`
    insert into discounts (
      store_id, code, kind, value, min_purchase_idr, usage_limit, used_count, status
    ) values (${store.id}, ${discountCode}, 'nominal', 1000, 0, 10, 0, 'aktif')
  `;
  const [customer] = await client<{ id: string }[]>`
    insert into customers (store_id, name, email, phone, city, province)
    values (
      ${store.id}, 'Nama Lama', 'lama@example.test', '6281234567890',
      'Kota Lama', 'Provinsi Lama'
    ) returning id
  `;
  await client`
    insert into checkout_sessions (
      store_id, session_id, name, phone, items, status, step
    ) values (
      ${store.id}, ${sessionId}, 'Nama Lama', '6281234567890',
      ${client.json([{ handle, variant: "Default", qty: 1, price: 100000 }])},
      'aktif', 'pembayaran'
    )
  `;
  fixtures[key] = { id: store.id, slug, customerId: customer.id };
}

async function mutationState(storeId: string) {
  const [
    checkoutSessions,
    customers,
    orders,
    orderLines,
    orderFinancials,
    payments,
    inventory,
    discounts,
    discountUsages,
    trackingDeliveries,
  ] = await Promise.all([
    client`
      select session_id, status::text, customer_id, recovered_order_id,
             recovered_at, updated_at
        from checkout_sessions
       where store_id = ${storeId}
       order by id
    `,
    client`
      select id, name, email, phone, city, province
        from customers
       where store_id = ${storeId}
       order by id
    `,
    client`
      select id, number, customer_id, subtotal_idr, discount_idr,
             shipping_idr, tax_idr, total_idr
        from orders
       where store_id = ${storeId}
       order by id
    `,
    client`
      select li.id, li.order_id, li.variant_id, li.qty, li.price_idr, li.total_idr
        from order_line_items li
        join orders o on o.id = li.order_id
       where o.store_id = ${storeId}
       order by li.id
    `,
    client`
      select f.id, f.order_id, f.order_payable_idr
        from order_financials f
       where f.store_id = ${storeId}
       order by f.id
    `,
    client`
      select id, order_id, method::text, status::text, amount_idr, total
        from payments
       where store_id = ${storeId}
       order by id
    `,
    client`
      select il.id, il.available
        from inventory_levels il
        join product_variants v on v.id = il.variant_id
       where v.store_id = ${storeId}
       order by il.id
    `,
    client`
      select id, used_count
        from discounts
       where store_id = ${storeId}
       order by id
    `,
    client`
      select u.id, u.discount_id, u.order_id
        from discount_usages u
        join discounts d on d.id = u.discount_id
       where d.store_id = ${storeId}
       order by u.id
    `,
    client`
      select id, order_id, channel::text, event_name, event_id, status::text
        from tracking_event_deliveries
       where store_id = ${storeId}
       order by id
    `,
  ]);

  return {
    checkoutSessions: [...checkoutSessions],
    customers: [...customers],
    orders: [...orders],
    orderLines: [...orderLines],
    orderFinancials: [...orderFinancials],
    payments: [...payments],
    inventory: [...inventory],
    discounts: [...discounts],
    discountUsages: [...discountUsages],
    trackingDeliveries: [...trackingDeliveries],
  };
}

function orderRequest(
  key: string,
  opts: {
    channelCode?: string;
    shipping?: { service: string; serviceType: string };
    ip?: string;
    sessionId?: string;
    affiliateCode?: string;
    refCode?: string;
    refUtm?: { source?: string; campaign?: string };
  } = {},
) {
  const fixture = fixtures[key]!;
  return new Request("http://localhost/api/public/order", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      // Own IP per Mengantar case: the route allows 10 orders/min per IP and this file makes more.
      "x-forwarded-for": opts.ip ?? "203.0.113.42",
    },
    body: JSON.stringify({
      ...(opts.affiliateCode === undefined ? {} : { affiliateCode: opts.affiliateCode }),
      ...(opts.refCode === undefined ? {} : { refCode: opts.refCode }),
      ...(opts.refUtm === undefined ? {} : { refUtm: opts.refUtm }),
      storeSlug: fixture.slug,
      sessionId: opts.sessionId ?? sessionId,
      items: [
        {
          handle,
          name: "Nama dari browser diabaikan",
          variant: "Default",
          qty: 1,
          price: 100000,
        },
      ],
      customer: {
        name: "Budi Santoso",
        phone: "0812 3456 7890",
        email: "budi@example.test",
      },
      address: {
        alamat: "Jl. Merdeka No. 10, RT 01/RW 02",
        kota: "klaim browser",
        provinsi: "klaim browser",
        kodepos: "40123",
      },
      shipping: {
        ...(opts.shipping ?? { service: "spx", serviceType: "1" }),
        destId: 321,
      },
      channelCode: opts.channelCode ?? "cod",
      discountCode,
    }),
  });
}

beforeAll(async () => {
  if (!URL) return;
  process.env.DATABASE_URL = URL;
  client = postgres(URL, { max: 1 });
  // The route owns a module-level database pool, so it must be loaded only after DATABASE_URL points
  // at the isolated test database. A static import would connect during module evaluation too early.
  ({ POST } = await import("./route"));

  const [account] = await client<{ id: string }[]>`
    insert into accounts (name) values (${`Order availability ${runId}`}) returning id
  `;
  accountId = account.id;
  const lockedAt = new Date("2026-08-18T00:00:00.000Z");
  const approvedAt = new Date("2026-08-01T00:00:00.000Z");
  await addStore("active", {
    status: "active",
    approvedAt,
    suspendedAt: null,
  });
  await addStore("pending", {
    status: "trial",
    approvedAt: null,
    suspendedAt: lockedAt,
  });
  // Deliberately leave the denormalized status active: suspended_at is the public lock.
  await addStore("suspended", {
    status: "active",
    approvedAt,
    suspendedAt: lockedAt,
  });
  await addStore("race", {
    status: "active",
    approvedAt,
    suspendedAt: null,
  });
  for (const key of ["mgPrepaid", "mgCod", "mgGone", "mgRefused", "kaStamp", "alRefused", "alThrew"]) {
    await addStore(key, { status: "active", approvedAt, suspendedAt: null });
  }
  for (const key of ["mgPrepaid", "mgGone", "mgRefused", "alRefused", "alThrew"]) {
    gateway.pluginStores.add(fixtures[key]!.id);
  }
  // SOM-5 proof: even with a live row in `platform_payment_channels`, a store with no active
  // payment plugin MUST be refused (400) before any order is written.
  await client`
    insert into platform_payment_channels (channel, label, kind, enabled, active)
    values (${mgChannel}, 'QRIS (test)', 'qris', true, true)
  `;
  // Affiliate wiring (0125, ADR 0022): one store with the programme ON, one with it OFF.
  for (const [key, enabled] of [["aff", true], ["affoff", false]] as const) {
    await addStore(key, { status: "active", approvedAt, suspendedAt: null });
    const storeId = fixtures[key]!.id;
    await client`
      insert into store_settings (store_id, affiliate_enabled, affiliate_rate_bps, affiliate_hold_days)
      values (${storeId}, ${enabled}, 1000, 3)
    `;
    await client`
      insert into affiliates (store_id, code, name, phone, status) values
        (${storeId}, ${AFF_CODE}, 'Mitra', '6281111111111', 'aktif'),
        (${storeId}, ${SELF_CODE}, 'Pembeli Sendiri', ${BUYER_PHONE}, 'aktif')
    `;
  }
  // SOM-1a (0128): manual bank transfer fixtures — complete+enabled, method disabled, incomplete bank.
  await addStore("transferOk", { status: "active", approvedAt, suspendedAt: null });
  await client`
    insert into store_settings (store_id, bank_name, bank_account, bank_holder)
    values (${fixtures.transferOk!.id}, 'BCA', '1234567890', 'PT Toko Nusantara')
  `;
  await client`
    insert into store_payment_methods (store_id, method, enabled)
    values (${fixtures.transferOk!.id}, 'transfer', true)
  `;

  await addStore("transferOff", { status: "active", approvedAt, suspendedAt: null });
  await client`
    insert into store_settings (store_id, bank_name, bank_account, bank_holder)
    values (${fixtures.transferOff!.id}, 'BRI', '999888777', 'Toko Off')
  `;
  await client`
    insert into store_payment_methods (store_id, method, enabled)
    values (${fixtures.transferOff!.id}, 'transfer', false)
  `;

  await addStore("transferNoBank", { status: "active", approvedAt, suspendedAt: null });
  await client`
    insert into store_settings (store_id, bank_name, bank_account, bank_holder)
    values (${fixtures.transferNoBank!.id}, 'Mandiri', '', 'Tanpa Rekening')
  `;
  await client`
    insert into store_payment_methods (store_id, method, enabled)
    values (${fixtures.transferNoBank!.id}, 'transfer', true)
  `;
});

beforeEach(() => {
  h.state.beforeQuote = null;
  h.state.quotes.clear();
  h.quoteShipping.mockClear();
});

afterAll(async () => {
  if (!client || !accountId) return;
  await client.begin(async (sql) => {
    // Test-only cleanup: immutable financial rows deliberately reject ordinary DELETE.
    await sql`set local session_replication_role = 'replica'`;
    await sql`
      delete from ledger_entries
       where store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from affiliate_commissions
       where store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from affiliates
       where store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from order_emails
       where store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from tracking_event_deliveries
       where store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from discount_usages u using discounts d
       where u.discount_id = d.id
         and d.store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from fulfillments f using orders o
       where f.order_id = o.id
         and o.store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from shipment_bookings
       where store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from payments
       where store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from order_financials
       where store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from order_line_items li using orders o
       where li.order_id = o.id
         and o.store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from checkout_sessions
       where store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from orders
       where store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from customer_addresses a using customers c
       where a.customer_id = c.id
         and c.store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from customers
       where store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from inventory_levels il using product_variants v
       where il.variant_id = v.id
         and v.store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from product_variants
       where store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from products
       where store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from locations
       where store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from discounts
       where store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from store_payment_methods
       where store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`
      delete from store_settings
       where store_id in (select id from stores where account_id = ${accountId})
    `;
    await sql`delete from stores where account_id = ${accountId}`;
    await sql`delete from platform_payment_channels where channel = ${mgChannel}`;
    await sql`delete from accounts where id = ${accountId}`;
  });
  await client.end();
});

suite("POST /api/public/order — public store availability", () => {
  it("keeps the active-store order flow reachable through every persisted mutation", async () => {
    const fixture = fixtures.active!;
    const before = await mutationState(fixture.id);

    const response = await POST(orderRequest("active"));
    const payload = await response.json();
    const after = await mutationState(fixture.id);

    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(payload).toMatchObject({ ok: true, cod: true });
    expect(h.quoteShipping).toHaveBeenCalledTimes(1);
    expect(after.checkoutSessions).toEqual([
      expect.objectContaining({
        status: "pulih",
        customer_id: fixture.customerId,
        recovered_order_id: expect.any(String),
        recovered_at: expect.any(Date),
      }),
    ]);
    expect(after.customers).toEqual([
      expect.objectContaining({
        id: fixture.customerId,
        name: "Budi Santoso",
        email: "budi@example.test",
        city: "Kota Bandung",
        province: "Jawa Barat",
      }),
    ]);
    expect(after.orders).toHaveLength(before.orders.length + 1);
    expect(after.orderLines).toHaveLength(before.orderLines.length + 1);
    expect(after.orderFinancials).toHaveLength(
      before.orderFinancials.length + 1,
    );
    expect(after.payments).toHaveLength(before.payments.length + 1);
    expect(after.discountUsages).toHaveLength(
      before.discountUsages.length + 1,
    );
    expect(after.inventory[0].available).toBe(
      before.inventory[0].available - 1,
    );
    expect(after.discounts[0].used_count).toBe(
      before.discounts[0].used_count + 1,
    );
    expect(after.trackingDeliveries).toEqual(before.trackingDeliveries);
  });

  it("freezes the typed email on the order and queues no email while the seller's switch is off (0149)", async () => {
    const [o] = await client`
      select o.buyer_email, (select count(*)::int from order_emails e where e.order_id = o.id) as queued
        from orders o where o.store_id = ${fixtures.active!.id} order by o.placed_at desc limit 1`;
    expect(o).toEqual({ buyer_email: "budi@example.test", queued: 0 });
  });

  it.each([
    { key: "pending", label: "pending/unapproved" },
    { key: "suspended", label: "suspended" },
  ])(
    "returns the public not-found response and leaves every mutation target unchanged for a $label store",
    async ({ key }) => {
      const fixture = fixtures[key]!;
      const before = await mutationState(fixture.id);

      const response = await POST(orderRequest(key));

      expect(response.status).toBe(404);
      expect(response.headers.get("access-control-allow-origin")).toBe("*");
      expect(await response.json()).toEqual({
        ok: false,
        error: "Toko tidak ditemukan.",
      });
      expect(h.quoteShipping).not.toHaveBeenCalled();
      expect(await mutationState(fixture.id)).toEqual(before);
    },
  );

  // ── Task 4.8: one checkout session buys at most once, and the DATABASE is what says so ────────
  //
  // The route already refused a resubmitted checkout — with a PREFLIGHT READ taken before the write
  // transaction opens. Two submissions racing (a double tap, a retried request, a connection the
  // browser retries on the shopper's behalf) both read "no order yet", both passed, and both wrote:
  // the buyer billed twice and the stock decremented twice. `orders_one_per_checkout_session`
  // (migration 0097) is the rule; the read is only an early exit.
  //
  // Fired through the REAL handler against real Postgres, concurrently, because the claim is about
  // what two transactions do to each other — the one thing a sequential test cannot observe.
  it("two concurrent submissions of one checkout produce ONE order and ONE decrement", async () => {
    const key = "concurrent";
    await addStore(key, { status: "active", approvedAt: new Date(), suspendedAt: null });
    const fixture = fixtures[key]!;
    const before = await mutationState(fixture.id);

    const [a, b] = await Promise.all([
      POST(orderRequest(key)),
      POST(orderRequest(key)),
    ]);
    const [bodyA, bodyB] = await Promise.all([a.json(), b.json()]);
    const after = await mutationState(fixture.id);

    // ONE order, whichever request won.
    expect(after.orders.length, JSON.stringify({ bodyA, bodyB })).toBe(1);
    const created = after.orders[0]!;

    // ONE decrement: the loser's whole transaction rolled back, so it moved no stock.
    const stockBefore = Number(before.inventory[0]?.available ?? 0);
    const stockAfter = Number(after.inventory[0]?.available ?? 0);
    expect(stockBefore - stockAfter).toBe(1);

    // A STABLE IDENTITY: both callers are told about the same order — one as the creator, the other
    // as a duplicate — and neither is left holding a number that does not exist.
    const numbers = [bodyA, bodyB]
      .map((body) => (body as { orderNumber?: string }).orderNumber)
      .filter(Boolean);
    expect(numbers).toHaveLength(2);
    expect(new Set(numbers).size, "both callers must name the same order").toBe(1);
    expect(numbers[0]).toBe(created.number);

    // Exactly one of the two is the duplicate answer, and it says so in a code the storefront can act on.
    const codes = [bodyA, bodyB].map((body) => (body as { code?: string }).code);
    expect(codes.filter((code) => code === "order_already_created")).toHaveLength(1);
  }, 60_000);

  // Retry after the fact — the same session submitted again, long after the first order committed.
  // This is the path the preflight already covered; it must keep working, because the constraint
  // makes the preflight redundant rather than wrong.
  it("a later resubmission of the same checkout is refused with the same order", async () => {
    const key = "replay";
    await addStore(key, { status: "active", approvedAt: new Date(), suspendedAt: null });
    const fixture = fixtures[key]!;

    const first = await POST(orderRequest(key));
    const firstBody = (await first.json()) as { orderNumber?: string };
    const second = await POST(orderRequest(key));
    const secondBody = (await second.json()) as { orderNumber?: string; code?: string };

    const after = await mutationState(fixture.id);
    expect(after.orders.length).toBe(1);
    expect(secondBody.code).toBe("order_already_created");
    expect(secondBody.orderNumber).toBe(firstBody.orderNumber);
  }, 60_000);

  // BUYER-ACCOUNT-P1 (ADR 0016) — "buying never requires an account". With the account feature switched
  // ON (claim secret set), a guest order with NO account, NO session and NO buyer field in the body is
  // still created, exactly as before; the only addition is a claim token bound to THAT order, on the
  // success answer only. Nothing in the order path writes a buyer row — linking happens later, in
  // apps/account, only if the shopper chooses to.
  it("guest checkout with the account feature ON: order created, no account touched, claim token for this order only", async () => {
    const secret = "t".repeat(40);
    vi.stubEnv("ACCOUNT_CLAIM_SECRET", secret);
    try {
      const key = "claim";
      await addStore(key, { status: "active", approvedAt: new Date(), suspendedAt: null });
      const fixture = fixtures[key]!;
      const accountsBefore = await client`select count(*)::int n from buyer_accounts`;

      const first = await POST(orderRequest(key, { ip: "203.0.113.77" }));
      const firstBody = (await first.json()) as { ok?: boolean; orderNumber?: string; claimToken?: string };
      const [created] = (await mutationState(fixture.id)).orders as { id: string; number: string }[];
      expect(first.status).toBe(200);
      expect(firstBody).toMatchObject({ ok: true, orderNumber: created.number });
      expect(verifyClaimToken(firstBody.claimToken!, secret, Date.now(), created.id)).not.toBeNull();

      const [claims] = await client`select count(*)::int n from buyer_order_claims where store_id = ${fixture.id}`;
      const [links] = await client`select count(*)::int n from buyer_store_links where store_id = ${fixture.id}`;
      const [accountsAfter] = await client`select count(*)::int n from buyer_accounts`;
      expect([claims.n, links.n, accountsAfter.n]).toEqual([0, 0, accountsBefore[0].n]);

      // The duplicate answer (reachable by replaying a session id) never carries a token.
      const replay = (await (await POST(orderRequest(key, { ip: "203.0.113.77" }))).json()) as Record<string, unknown>;
      expect(replay.code).toBe("order_already_created");
      expect(replay).not.toHaveProperty("claimToken");
    } finally {
      vi.unstubAllEnvs();
    }
  }, 60_000);

  it("with the account feature OFF the success answer carries no claim token", async () => {
    vi.stubEnv("ACCOUNT_CLAIM_SECRET", "");
    try {
      const key = "noclaim";
      await addStore(key, { status: "active", approvedAt: new Date(), suspendedAt: null });
      const body = (await (await POST(orderRequest(key, { ip: "203.0.113.78" }))).json()) as Record<string, unknown>;
      expect(body).toMatchObject({ ok: true });
      expect(body.claimToken).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  }, 60_000);

  it("re-checks the store lock inside the transaction before the customer upsert", async () => {
    const fixture = fixtures.race!;
    const before = await mutationState(fixture.id);
    h.state.beforeQuote = async (storeId) => {
      expect(storeId).toBe(fixture.id);
      await client`
        update stores
           set suspended_at = ${new Date("2026-08-18T01:00:00.000Z")}
         where id = ${fixture.id}
      `;
    };

    const response = await POST(orderRequest("race"));

    expect(response.status).toBe(404);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(await response.json()).toEqual({
      ok: false,
      error: "Toko tidak ditemukan.",
    });
    expect(h.quoteShipping).toHaveBeenCalledTimes(1);
    expect(await mutationState(fixture.id)).toEqual(before);
  });
});

// ── SHIP-MENGANTAR: the order follows the quote it RE-MADE, and phase 1 is NON-COD ────────────────
// `quoteShipping` is stubbed per store with the shape the Mengantar branch produces (provider,
// destination area, estimate-key service types, `cod: false`). What is under test is the ROUTE: what
// it stamps, what it refuses, and that a provider's words never reach the shopper.
const MG_AREA = "5f1d0c0e2b3a4c5d6e7f8a9b";
const mgQuote = {
  ok: true as const,
  rates: [
    { name: "JNE", code: "jne", type: "JNE", cost: 18_000, etd: "2-3 hari", cod: false, group: "regular" },
    { name: "Shopee Express (SPX)", code: "spx", type: "spx", cost: 12_000, etd: "", cod: false, group: "regular" },
  ],
  grams: 500,
  billableGrams: 1_000,
  weightFallback: [],
  codEnabled: false,
  provider: "mengantar" as const,
  destinationAreaId: MG_AREA,
  origin: 1,
  originFrom: "pickup" as const,
  originName: "Gudang Test",
};

async function stampOf(storeId: string) {
  return client<{ shipping_provider: string | null; ship_mengantar_area_id: string | null; courier: string | null; service_type: string | null; shipping_idr: string }[]>`
    select shipping_provider, ship_mengantar_area_id, courier, service_type, shipping_idr::text
      from orders where store_id = ${storeId} order by id
  `;
}

suite("POST /api/public/order — a Rp0 item is refused, never given away (G-19)", () => {
  it.each(["variant", "flash"] as const)("%s price 0 → 400 with a sentence, nothing written", async (kind) => {
    const key = `zero-${kind}`;
    await addStore(key, { status: "active", approvedAt: new Date(), suspendedAt: null });
    const { id } = fixtures[key]!;
    let saleId: string | null = null;
    if (kind === "variant") await client`update product_variants set price_idr = 0 where store_id = ${id}`;
    else {
      const [sale] = await client<{ id: string }[]>`
        insert into flash_sales (store_id, name, starts_at, ends_at, status)
        values (${id}, 'Salah harga', now() - interval '1 hour', now() + interval '1 hour', 'aktif') returning id`;
      saleId = sale.id;
      await client`insert into flash_sale_items (flash_sale_id, product_id, sale_price_idr)
        select ${sale.id}, p.id, 0 from products p where p.store_id = ${id}`;
    }
    try {
      const before = await mutationState(id);
      // The cart holds the same Rp0 the row does, which is exactly the case the moved-price check lets through.
      const base = orderRequest(key, { ip: kind === "variant" ? "203.0.113.91" : "203.0.113.92" });
      const body = (await base.clone().json()) as { items: { price: number }[] };
      body.items[0]!.price = 0;
      const res = await POST(new Request(base.url, { method: "POST", headers: base.headers, body: JSON.stringify(body) }));
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ ok: false, field: "items", error: expect.stringContaining("belum diatur oleh toko") });
      expect(await mutationState(id)).toEqual(before);
    } finally {
      if (saleId) {
        await client`delete from flash_sale_items where flash_sale_id = ${saleId}`;
        await client`delete from flash_sales where id = ${saleId}`;
      }
    }
  });
});

suite("POST /api/public/order — Mengantar quote (SHIP-MENGANTAR phase 1)", () => {
  it("stamps shipping_provider + ship_mengantar_area_id from the re-made quote, at OUR price", async () => {
    const f = fixtures.mgPrepaid!;
    h.state.quotes.set(f.id, mgQuote);
    const res = await POST(orderRequest("mgPrepaid", { ip: "203.0.113.71", channelCode: mgChannel, shipping: { service: "jne", serviceType: "JNE" } }));
    const body = await res.json();
    // Gateway not configured in this suite → 503 AFTER the order is written (see the autolaris mock).
    expect(body).toMatchObject({ orderCreated: true, shipping: 18_000 });
    expect(await stampOf(f.id)).toEqual([
      { shipping_provider: "mengantar", ship_mengantar_area_id: MG_AREA, courier: "jne", service_type: "JNE", shipping_idr: "18000" },
    ]);
    // PAY-RETRY: a prepaid order hands its browser the one-order secret, and stores ONLY its hash.
    expect(body.payToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const [o] = await client<{ pay_token_hash: string | null }[]>`select pay_token_hash from orders where store_id = ${f.id}`;
    expect(o.pay_token_hash).toBe(createHash("sha256").update(body.payToken, "utf8").digest("hex"));
    expect(o.pay_token_hash).not.toContain(body.payToken);
  });

  it("SOM-8: accepts COD on a Mengantar quote when rate.cod is true and courier is enabled, and refuses when courier is disabled or rate.cod is false", async () => {
    const f = fixtures.mgCod!;
    await client`update stores set shipping_provider = 'mengantar' where id = ${f.id}`;
    await client`update store_settings set cod_enabled = true, cod_couriers = array['spx']::text[] where store_id = ${f.id}`;
    h.state.codPolicies.set(f.id, {
      reason: ({ courier, providerRateCod }) =>
        providerRateCod === false
          ? "Layanan pengiriman yang dipilih tidak mendukung COD untuk rute ini."
          : courier !== "spx"
            ? "Kurir yang dipilih belum diaktifkan untuk COD oleh toko ini."
            : null,
    });

    // 1. Disabled courier (`jne` not in store_settings.cod_couriers) → 403 cod_not_allowed, zero writes
    h.state.quotes.set(f.id, { ...mgQuote, codEnabled: true, rates: mgQuote.rates.map((r) => ({ ...r, cod: true })) });
    const before = await mutationState(f.id);
    const rOff = await POST(orderRequest("mgCod", { ip: "203.0.113.72", channelCode: "cod", shipping: { service: "jne", serviceType: "JNE" } }));
    expect(rOff.status).toBe(403);
    expect(await rOff.json()).toMatchObject({ ok: false, code: "cod_not_allowed" });
    expect(await mutationState(f.id)).toEqual(before);

    // 2. Live route refusal (`rate.cod === false`) on enabled courier `spx` → 403 cod_not_allowed, zero writes
    h.state.quotes.set(f.id, { ...mgQuote, codEnabled: true, rates: mgQuote.rates.map((r) => ({ ...r, cod: false })) });
    const rRoute = await POST(orderRequest("mgCod", { ip: "203.0.113.72", channelCode: "cod", shipping: { service: "spx", serviceType: "spx" } }));
    expect(rRoute.status).toBe(403);
    expect(await rRoute.json()).toMatchObject({ ok: false, code: "cod_not_allowed" });
    expect(await mutationState(f.id)).toEqual(before);

    // 3. Enabled courier `spx` with `rate.cod === true` → 200 and order stamped shipping_provider='mengantar'
    h.state.quotes.set(f.id, { ...mgQuote, codEnabled: true, rates: mgQuote.rates.map((r) => ({ ...r, cod: r.code === "spx" })) });
    const rOk = await POST(orderRequest("mgCod", { ip: "203.0.113.72", channelCode: "cod", shipping: { service: "spx", serviceType: "spx" } }));
    expect(rOk.status).toBe(200);
    const saved = await client<{ shipping_provider: string | null; courier: string | null }[]>`
      select shipping_provider, courier from orders where store_id = ${f.id}`;
    expect(saved).toEqual([{ shipping_provider: "mengantar", courier: "spx" }]);
  });

  it("rejects a service missing from the fresh Mengantar quote (no silent re-pick)", async () => {
    const f = fixtures.mgGone!;
    h.state.quotes.set(f.id, mgQuote);
    const before = await mutationState(f.id);
    const res = await POST(orderRequest("mgGone", { ip: "203.0.113.73", channelCode: mgChannel, shipping: { service: "sicepat", serviceType: "SiCepat" } }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/tidak tersedia lagi/);
    expect(await mutationState(f.id)).toEqual(before);
  });

  it("never hands the provider's own words to the shopper", async () => {
    const f = fixtures.mgRefused!;
    const providerWords = "Mengantar: origin_id 5f1d tidak ditemukan [internal]";
    h.state.quotes.set(f.id, { ok: false, error: providerWords, fromProvider: true });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(orderRequest("mgRefused", { ip: "203.0.113.74", channelCode: mgChannel, shipping: { service: "jne", serviceType: "JNE" } }));
    spy.mockRestore();
    const text = await res.text();
    expect(text).not.toContain("origin_id");
    expect(text).not.toMatch(/mengantar/i);
    expect(JSON.parse(text).error).toBe(SHIPPING_QUOTE_UNAVAILABLE);
  });

  it("stamps kiriminaja when the KiriminAja branch priced the order", async () => {
    const f = fixtures.kaStamp!;
    const res = await POST(orderRequest("kaStamp", { ip: "203.0.113.75" }));
    expect(res.status).toBe(200);
    // COD has no instruction to renew: no secret minted, none stored (PAY-RETRY).
    expect((await res.json()).payToken ?? null).toBeNull();
    const [o] = await client<{ pay_token_hash: string | null }[]>`select pay_token_hash from orders where store_id = ${f.id}`;
    expect(o.pay_token_hash).toBeNull();
    expect(await stampOf(f.id)).toEqual([
      expect.objectContaining({ shipping_provider: "kiriminaja", ship_mengantar_area_id: null, courier: "spx", service_type: "1" }),
    ]);
  });
});

// ── PAY-RETRY: a REFUSED first bill is failed; a THROWN one stays pending (its outcome is unknown) ─
// A refused bill used to stay `menunggu` with no instruction at all: it blocked the Seller's re-bill
// and would block the shopper's retry, while nothing anywhere could be paid. A thrown call is
// different — the vendor may have created the bill before the socket died — so it must NOT be
// declared dead (a second bill on top of a live one is a double charge).
suite("POST /api/public/order — the first bill's failure modes (PAY-RETRY)", () => {
  const payRows = (storeId: string) =>
    client<{ status: string; request_error: string | null }[]>`
      select status::text, request_error from payments where store_id = ${storeId}`;

  it("gateway REFUSAL → the shell is `gagal` (retryable), the shopper gets a token, 'Metode ini sedang tidak tersedia.' and transferFallback when bank transfer is enabled", async () => {
    const f = fixtures.alRefused!;
    await client`
      insert into store_settings (store_id, bank_name, bank_account, bank_holder)
      values (${f.id}, 'BCA', '1234567890', 'PT Batik Nusantara')
      on conflict (store_id) do update
        set bank_name = excluded.bank_name, bank_account = excluded.bank_account, bank_holder = excluded.bank_holder`;
    await client`
      insert into store_payment_methods (store_id, method, enabled)
      values (${f.id}, 'transfer', true)
      on conflict (store_id, method) do update set enabled = true`;
    gateway.mode = "refuse";
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await POST(orderRequest("alRefused", { ip: "203.0.113.81", channelCode: mgChannel }));
      const text = await res.text();
      expect(res.status).toBe(502);
      expect(text).not.toContain("kata-kata vendor");
      const body = JSON.parse(text);
      expect(body).toMatchObject({
        orderCreated: true,
        code: "payment_start_failed",
        payError: "Metode ini sedang tidak tersedia.",
        transferFallback: {
          bank: "BCA",
          account: "1234567890",
          holder: "PT Batik Nusantara",
          amount: body.total,
        },
      });
      expect(body.payToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect([...(await payRows(f.id))]).toEqual([{ status: "gagal", request_error: "rc=07 kata-kata vendor" }]);
    } finally {
      spy.mockRestore();
      gateway.mode = "off";
    }
  });

  it("gateway THROW → the shell stays `menunggu` (unknown outcome, no second bill on top)", async () => {
    const f = fixtures.alThrew!;
    gateway.mode = "throw";
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await POST(orderRequest("alThrew", { ip: "203.0.113.82", channelCode: mgChannel }));
      expect(res.status).toBe(502);
      expect([...(await payRows(f.id))]).toEqual([{ status: "menunggu", request_error: null }]);
    } finally {
      spy.mockRestore();
      gateway.mode = "off";
    }
  });
});

suite("POST /api/public/order — affiliate attribution wiring (0125, ADR 0022)", () => {
  let n = 0;
  /** A fresh checkout session + client IP per order, so idempotency and the per-IP limit stay out of the way. */
  async function place(key: string, o: { affiliateCode?: string; refCode?: string; refUtm?: { source?: string; campaign?: string } } = {}) {
    n += 1;
    const res = await POST(orderRequest(key, { ...o, sessionId: `aff-${runId}-${n}`, ip: `198.51.100.${n}` }));
    const body = (await res.json()) as { ok?: boolean; orderNumber?: string };
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    const [order] = await client<{ id: string }[]>`
      select id from orders where store_id = ${fixtures[key]!.id} and number = ${body.orderNumber ?? ""}
    `;
    expect(order).toBeDefined();
    return client<{ code: string; source: string; base_idr: string; commission_idr: string; status: string }[]>`
      select a.code, c.source, c.base_idr::text, c.commission_idr::text, c.status::text
        from affiliate_commissions c join affiliates a on a.id = c.affiliate_id and a.store_id = c.store_id
       where c.order_id = ${order!.id}
    `;
  }

  it("queues the 'diterima' email with the order when the seller's switch is on (0149)", async () => {
    const storeId = fixtures.aff!.id;
    await client`update store_settings set buyer_email_enabled = true where store_id = ${storeId}`;
    try {
      await place("aff");
      const rows = await client`
        select e.kind, e.status from order_emails e join orders o on o.id = e.order_id
         where o.store_id = ${storeId}`;
      expect(rows.map((r) => `${r.kind}:${r.status}`)).toEqual(["diterima:antre"]);
    } finally {
      await client`update store_settings set buyer_email_enabled = false where store_id = ${storeId}`;
    }
  });

  it("a typed code attaches ONE pending commission: 10% of goods after the voucher (Rp100.000 − Rp1.000)", async () => {
    const rows = await place("aff", { affiliateCode: AFF_CODE.toLowerCase() });
    expect([...rows]).toEqual([{ code: AFF_CODE, source: "kode", base_idr: "99000", commission_idr: "9900", status: "pending" }]);
  });

  it("a captured ?ref= alone attributes as `link`", async () => {
    const rows = await place("aff", { refCode: AFF_CODE });
    expect(rows.map((r) => [r.code, r.source])).toEqual([[AFF_CODE, "link"]]);
  });

  it("the UTM captured with the ?ref= is frozen on the commission (F-A19)", async () => {
    await place("aff", { refCode: AFF_CODE, refUtm: { source: "instagram", campaign: "promo-gajian" } });
    const [row] = await client`select utm_source, utm_campaign from affiliate_commissions where store_id = ${fixtures.aff!.id} and utm_source is not null`;
    expect(row).toEqual({ utm_source: "instagram", utm_campaign: "promo-gajian" });
  });

  it("a typed code beats the captured ?ref=; an unknown typed code falls back to the ?ref=", async () => {
    expect((await place("aff", { affiliateCode: AFF_CODE, refCode: SELF_CODE })).map((r) => r.code)).toEqual([AFF_CODE]);
    expect((await place("aff", { affiliateCode: "TIDAKADA", refCode: AFF_CODE })).map((r) => [r.code, r.source])).toEqual([[AFF_CODE, "link"]]);
  });

  it("a bad code never costs the sale: the order is created, with no commission", async () => {
    expect([...(await place("aff", { affiliateCode: "TIDAKADA" }))]).toEqual([]);
    expect([...(await place("aff", { affiliateCode: "x".repeat(500), refCode: "<script>" }))]).toEqual([]);
  });

  it("self-referral is caught from the RAW checkout phone (the route passes the canonical 62… form)", async () => {
    expect([...(await place("aff", { affiliateCode: SELF_CODE }))]).toEqual([]);
  });

  it("programme OFF: a valid code is ignored and the order still goes through", async () => {
    expect([...(await place("affoff", { affiliateCode: AFF_CODE }))]).toEqual([]);
  });

  // F-A13: `/lp/<slug>?ref=CODE` → the landing funnel (components/OrderFunnel.astro) posts ITS OWN body
  // shape — no checkout session, no item name/price, no voucher, COD, plus the captured `refCode`. That
  // exact shape must attribute like checkout. (The storefront half — that the funnel sends `refCode` at
  // all — is `apps/storefront/src/lib/order-forms-affiliate-ref.test.ts`.)
  it("an /lp landing-funnel order carrying the captured ?ref= creates ONE `link` commission", async () => {
    const fixture = fixtures.aff!;
    const res = await POST(
      new Request("http://localhost/api/public/order", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.250" },
        body: JSON.stringify({
          storeSlug: fixture.slug,
          refCode: AFF_CODE,
          trackingCookies: { fbp: "", fbc: "", ga: "", gcl: "", ttp: "", ttclid: "" },
          items: [{ handle, variant: "Default", qty: 1 }],
          customer: { name: "Pembeli Landing", phone: "0813 2222 3333", email: undefined },
          address: { alamat: "Jl. Merdeka No. 10, RT 01/RW 02", kota: "x", provinsi: "x", kodepos: "40123" },
          shipping: { label: "SPX", service: "spx", serviceType: "1", destId: 321 },
          destId: 321,
          channelCode: "cod",
        }),
      }),
    );
    const body = (await res.json()) as { ok?: boolean; orderNumber?: string; error?: string };
    expect(res.status, body.error).toBe(200);
    const rows = await client<{ code: string; source: string; base_idr: string; commission_idr: string }[]>`
      select a.code, c.source, c.base_idr::text, c.commission_idr::text
        from affiliate_commissions c
        join affiliates a on a.id = c.affiliate_id and a.store_id = c.store_id
        join orders o on o.id = c.order_id and o.store_id = c.store_id
       where o.store_id = ${fixture.id} and o.number = ${body.orderNumber ?? ""}
    `;
    // No voucher on this path, so the base is the full goods value: 10% of Rp100.000.
    expect([...rows]).toEqual([{ code: AFF_CODE, source: "link", base_idr: "100000", commission_idr: "10000" }]);
  });
});

suite("POST /api/public/order — manual bank transfer (SOM-1a, 0128)", () => {
  it("accepts transfer when enabled + bank account complete: fee 0, snapshot written, no payToken, no AutoLaris call", async () => {
    const fixture = fixtures.transferOk!;
    // Even if AutoLaris were configured, manual transfer must never call it.
    gateway.mode = "refuse";
    try {
      const res = await POST(
        orderRequest("transferOk", {
          channelCode: "transfer",
          sessionId: "",
          ip: "198.51.100.241",
        }),
      );
      const body = (await res.json()) as {
        ok?: boolean;
        transfer?: boolean;
        orderNumber?: string;
        total?: number;
        buyerPayable?: number;
        payToken?: string;
        tracking?: { browserPurchase?: boolean } | null;
        payment?: {
          channel?: { code: string; label: string; kind: string };
          transferDestination?: { bank: string; account: string; holder: string };
          amount?: number;
          admin?: number;
          total?: number;
          expiresAt?: string;
        };
      };
      expect(res.status).toBe(200);
      expect(body.ok).toBe(true);
      expect(body.transfer).toBe(true);
      expect(body.payToken).toBeUndefined();
      // 100.000 goods - 1.000 voucher + 15.000 shipping = 114.000; 0 gateway fee
      expect(body.total).toBe(114_000);
      expect(body.buyerPayable).toBe(114_000);
      expect(body.payment).toMatchObject({
        channel: { code: "transfer", label: "Transfer Bank", kind: "transfer" },
        transferDestination: { bank: "BCA", account: "1234567890", holder: "PT Toko Nusantara" },
        amount: 114_000,
        admin: 0,
        total: 114_000,
      });
      expect(body.payment?.expiresAt).toBeTruthy();

      const [ord] = await client<{ id: string; pay_token_hash: string | null }[]>`
        select id, pay_token_hash from orders where store_id = ${fixture.id} and number = ${body.orderNumber ?? ""}
      `;
      expect(ord).toBeDefined();
      expect(ord!.pay_token_hash).toBeNull();

      const [pay] = await client<{
        method: string;
        provider: string | null;
        status: string;
        amount_idr: string;
        admin_fee: string;
        total: string;
        channel_code: string | null;
        transfer_destination: { bank: string; account: string; holder: string } | null;
        expires_at: Date | null;
      }[]>`
        select method::text, provider, status::text, amount_idr::text, admin_fee::text, total::text,
               channel_code, transfer_destination, expires_at
          from payments where order_id = ${ord!.id}
      `;
      expect(pay).toMatchObject({
        method: "transfer",
        provider: "manual",
        status: "menunggu",
        amount_idr: "114000",
        admin_fee: "0",
        total: "114000",
        channel_code: "transfer",
        transfer_destination: { bank: "BCA", account: "1234567890", holder: "PT Toko Nusantara" },
      });
      expect(pay?.expires_at).toBeInstanceOf(Date);

      // Editing the store's bank account later must not mutate the historic payment's snapshot.
      await client`
        update store_settings set bank_account = '0000000000', bank_holder = 'Berubah'
         where store_id = ${fixture.id}
      `;
      const [afterEdit] = await client<{ transfer_destination: { bank: string; account: string; holder: string } | null }[]>`
        select transfer_destination from payments where order_id = ${ord!.id}
      `;
      expect(afterEdit?.transfer_destination).toEqual({
        bank: "BCA",
        account: "1234567890",
        holder: "PT Toko Nusantara",
      });
    } finally {
      gateway.mode = "off";
    }
  });

  it("refuses transfer (400) with zero mutations when store_payment_methods(transfer) is disabled or bank account is incomplete", async () => {
    for (const [key, ip] of [["transferOff", "198.51.100.242"], ["transferNoBank", "198.51.100.243"]] as const) {
      const fixture = fixtures[key]!;
      const before = await mutationState(fixture.id);
      const res = await POST(
        orderRequest(key, { channelCode: "transfer", sessionId: "", ip }),
      );
      const body = (await res.json()) as { ok?: boolean; field?: string };
      expect(res.status, key).toBe(400);
      expect(body.ok).toBe(false);
      expect(body.field).toBe("payment");
      expect(await mutationState(fixture.id)).toEqual(before);
    }
  });

  it("SOM-5: refuses a platform_payment_channels code (400) when the store has no active payment plugin", async () => {
    const fixture = fixtures.transferOff!;
    const before = await mutationState(fixture.id);
    const res = await POST(
      orderRequest("transferOff", { channelCode: mgChannel, sessionId: "", ip: "198.51.100.244" }),
    );
    const body = (await res.json()) as { ok?: boolean; field?: string };
    expect(res.status).toBe(400);
    expect(body.ok).toBe(false);
    expect(body.field).toBe("payment");
    expect(await mutationState(fixture.id)).toEqual(before);
  });
});
