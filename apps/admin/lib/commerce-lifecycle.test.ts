import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import postgres, { type Sql } from "postgres";
import { sql } from "drizzle-orm";
import type * as ShippingQuote from "@/lib/shipping-quote";
import type { Tx } from "@/lib/tenant";
import type { Db } from "./ledger-credit";

// ── Task 5.7 / NF-9 + SOM-5 — THE WHOLE COMMERCE LIFECYCLE, END TO END ──────────────────────────
//
// Under Seller-Owned Money (ADR 0023 / SOM-1 + SOM-5), the default payment method is direct bank
// transfer to the seller's own bank account (`method = 'transfer'`, `provider = 'manual'`, Rp0
// platform fee, 0 platform ledger rows). This exercises the full seam against real PostgreSQL:
//   cart → `/api/public/order` → Seller `markTransferPaidInTenant` (under RLS `tokophi_app`)
//   → `applyOrderStatusChange` (`diproses → dikirim → selesai → retur`) → stock + RLS isolation.

vi.mock("@/lib/shipping-quote", async (importOriginal) => {
  const actual = await importOriginal<typeof ShippingQuote>();
  return {
    ...actual,
    quoteShipping: vi.fn(async () => ({
      ok: true as const,
      rates: [{ name: "JNE REG", code: "jne", type: "REG23", cost: 15_000, etd: "2-3 hari", cod: false, group: "reguler" }],
      grams: 1_000,
      billableGrams: 1_000,
      weightFallback: [],
      codEnabled: false,
      origin: 6138,
      originFrom: "pickup" as const,
      originName: "Gudang Life",
    })),
  };
});
vi.mock("@/lib/data/areas", () => ({
  areaById: vi.fn(async () => ({
    id: 2107,
    text: "Mampang Prapatan, Jakarta Selatan, DKI Jakarta",
    district: "Mampang Prapatan",
    city: "Jakarta Selatan",
    province: "DKI Jakarta",
  })),
  resolveDestinationKelurahan: vi.fn(async () => null),
}));

const URL_ = process.env.TEST_DATABASE_URL;
const suite = URL_ ? describe : describe.skip;
const runId = randomUUID().slice(0, 8);

let client: Sql;
let rootDb: Db;
let POST: (req: Request) => Promise<Response>;
let applyOrderStatusChange: typeof import("./order-status").applyOrderStatusChange;
let markTransferPaidInTenant: typeof import("./transfer-payment").markTransferPaidInTenant;

const A = { accountId: "", storeId: "", variantId: "", slug: `life-${runId}-a`, handle: `life-${runId}` };
const B = { accountId: "", storeId: "", slug: `life-${runId}-b` };
let orderId = "";

const PRICE = 100_000;
const QTY = 2;
const SHIPPING = 15_000;

async function seedStore(label: "a" | "b", withProduct: boolean) {
  const t = `${runId}-${label}`;
  const [acc] = await client<{ id: string }[]>`insert into accounts (name) values (${`Life ${t}`}) returning id`;
  const [st] = await client<{ id: string }[]>`
    insert into stores (account_id, name, slug, status, approved_at)
    values (${acc.id}, ${`Life ${t}`}, ${`life-${t}`}, 'active', now()) returning id`;
  await client`
    insert into store_settings (store_id, sender_kecamatan_id, bank_name, bank_account, bank_holder)
    values (${st.id}, 6138, 'Bank Life', '1234567890', ${`Life ${t}`})`;
  await client`
    insert into store_payment_methods (store_id, method, enabled)
    values (${st.id}, 'transfer', true)`;
  if (!withProduct) return { accountId: acc.id, storeId: st.id, variantId: "" };
  const [pr] = await client<{ id: string }[]>`
    insert into products (store_id, title, handle, status, number, length_cm, width_cm, height_cm)
    values (${st.id}, 'Kain', ${A.handle}, 'active', 4001, 10, 10, 10) returning id`;
  const [v] = await client<{ id: string }[]>`
    insert into product_variants (product_id, store_id, title, price_idr, weight_grams, position, seq)
    values (${pr.id}, ${st.id}, 'Default', ${PRICE}, 500, 0, 1) returning id`;
  const [loc] = await client<{ id: string }[]>`
    insert into locations (store_id, name, is_default) values (${st.id}, 'Gudang', true) returning id`;
  await client`insert into inventory_levels (variant_id, location_id, available) values (${v.id}, ${loc.id}, 10)`;
  return { accountId: acc.id, storeId: st.id, variantId: v.id };
}

beforeAll(async () => {
  if (!URL_) return;
  process.env.DATABASE_URL = URL_;
  client = postgres(URL_, { max: 6 });
  ({ POST } = await import("../app/api/public/order/route"));
  ({ applyOrderStatusChange } = await import("./order-status"));
  ({ markTransferPaidInTenant } = await import("./transfer-payment"));
  rootDb = (await import("@tokophi/db")).db;

  Object.assign(A, await seedStore("a", true));
  Object.assign(B, await seedStore("b", false));
});

afterAll(async () => {
  if (!client) return;
  if (A.accountId || B.accountId) {
    const accounts = [A.accountId, B.accountId].filter(Boolean);
    await client.begin(async (sql) => {
      await sql`set local session_replication_role = 'replica'`;
      const stores = sql`select id from stores where account_id in ${sql(accounts)}`;
      await sql`delete from platform_activity where store_id in (${stores})`;
      await sql`delete from ledger_entries where store_id in (${stores})`;
      await sql`delete from payouts where store_id in (${stores})`;
      await sql`delete from tracking_event_deliveries where store_id in (${stores})`;
      await sql`delete from payments where store_id in (${stores})`;
      await sql`delete from order_financials where store_id in (${stores})`;
      await sql`delete from order_line_items li using orders o where li.order_id = o.id and o.store_id in (${stores})`;
      await sql`delete from checkout_sessions where store_id in (${stores})`;
      await sql`delete from orders where store_id in (${stores})`;
      await sql`delete from customer_addresses a using customers c where a.customer_id = c.id and c.store_id in (${stores})`;
      await sql`delete from customers where store_id in (${stores})`;
      await sql`delete from inventory_levels il using product_variants v where il.variant_id = v.id and v.store_id in (${stores})`;
      await sql`delete from product_variants where store_id in (${stores})`;
      await sql`delete from products where store_id in (${stores})`;
      await sql`delete from locations where store_id in (${stores})`;
      await sql`delete from store_payment_methods where store_id in (${stores})`;
      await sql`delete from store_settings where store_id in (${stores})`;
      await sql`delete from stores where account_id in ${sql(accounts)}`;
      await sql`delete from accounts where id in ${sql(accounts)}`;
    });
  }
  await client.end();
});

const stock = async () => {
  const [r] = await client<{ available: number }[]>`
    select available from inventory_levels where variant_id = ${A.variantId}`;
  return Number(r.available);
};
const orderRow = async (oid: string) => {
  const [r] = await client<{ status: string; financial_status: string }[]>`
    select status::text, financial_status::text from orders where id = ${oid}`;
  return r;
};
const paymentRow = async (oid: string) => {
  const [r] = await client<{ status: string; paid_at: Date | null; provider: string | null; method: string }[]>`
    select status::text, paid_at, provider, method::text from payments where order_id = ${oid}`;
  return r;
};

const asTenant = <T>(storeId: string, fn: (tx: Tx) => Promise<T>) =>
  rootDb.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.store_id', ${storeId}, true)`);
    await tx.execute(sql`set local role tokophi_app`);
    return fn(tx as unknown as Tx);
  });

const move = async (status: "diproses" | "dikirim" | "selesai" | "batal" | "retur", returnReason?: string) => {
  const cur = (await orderRow(orderId)).status as "baru" | "diproses" | "dikirim" | "selesai" | "batal" | "retur";
  return asTenant(A.storeId, (tx) =>
    applyOrderStatusChange(tx as unknown as Db, { storeId: A.storeId, order: { id: orderId, status: cur }, status, returnReason }),
  );
};

const post = (body: unknown) =>
  POST(new Request("http://localhost/api/public/order", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9" },
    body: JSON.stringify(body),
  }));

suite("the commerce lifecycle, end to end (real PostgreSQL — Seller-Owned Money)", () => {
  it("cart → transfer order → seller marks paid → delivery → return, with zero platform fee and zero ledger credit", async () => {
    const before = await stock();

    // ① ORDER. Stale cart price is refused (409) with zero writes; valid cart creates a transfer order.
    const cart = (price: number) => ({
      storeSlug: A.slug,
      sessionId: `sess-${runId}`,
      items: [{ handle: A.handle, variant: "Default", qty: QTY, price }],
      customer: { name: "Budi Santoso", phone: "0812 3456 7890" },
      address: { alamat: "Jl. Merdeka No. 10, RT 01/RW 02", kota: "klaim browser", provinsi: "klaim browser", kodepos: "12790" },
      shipping: { destId: 2107, service: "jne", serviceType: "REG23" },
      channelCode: "transfer",
    });
    const stale = await post(cart(1));
    expect(stale.status).toBe(409);
    expect((await stale.json()).repriced).toEqual([{ handle: A.handle, variant: "Default", price: PRICE }]);
    expect((await client<{ n: string }[]>`select count(*)::text as n from orders where store_id = ${A.storeId}`)[0].n).toBe("0");
    expect(await stock()).toBe(before);

    const res = await post(cart(PRICE));
    const body = (await res.json()) as {
      ok: boolean; transfer?: boolean; orderNumber?: string; total?: number; buyerPayable?: number;
    };
    expect(res.status, JSON.stringify(body)).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.transfer).toBe(true);
    expect(body.orderNumber).toBeTruthy();

    const [ord] = await client<{
      id: string; status: string; financial_status: string; subtotal_idr: string; shipping_idr: string;
      tax_idr: string; discount_idr: string; total_idr: string; store_id: string;
    }[]>`select id, status::text, financial_status::text, subtotal_idr, shipping_idr, tax_idr, discount_idr, total_idr, store_id
           from orders where number = ${body.orderNumber!}`;
    orderId = ord.id;
    expect(ord.store_id).toBe(A.storeId);
    expect(ord.status).toBe("baru");
    expect(ord.financial_status).toBe("pending");
    const goods = PRICE * QTY;
    const total = goods + SHIPPING;
    expect([Number(ord.subtotal_idr), Number(ord.shipping_idr), Number(ord.tax_idr), Number(ord.discount_idr), Number(ord.total_idr)])
      .toEqual([goods, SHIPPING, 0, 0, total]);
    const [fin] = await client<{ goods_proceeds_idr: string; order_payable_idr: string; expected_gateway_fee_idr: string }[]>`
      select goods_proceeds_idr, order_payable_idr, expected_gateway_fee_idr from order_financials where order_id = ${ord.id}`;
    expect([Number(fin.goods_proceeds_idr), Number(fin.order_payable_idr), Number(fin.expected_gateway_fee_idr)]).toEqual([goods, total, 0]);
    expect(await paymentRow(ord.id)).toMatchObject({ method: "transfer", provider: "manual", status: "menunggu", paid_at: null });

    // ② STOCK decremented once.
    expect(await stock()).toBe(before - QTY);

    // ③ SELLER CONFIRMS PAYMENT (CAS under RLS) — advances baru → diproses, financial_status = dibayar, 0 ledger rows.
    const mark1 = await asTenant(A.storeId, (tx) =>
      markTransferPaidInTenant(tx, { storeId: A.storeId, orderNumber: body.orderNumber!, actorEmail: "seller@life.test" }),
    );
    expect(mark1).toMatchObject({ ok: true, orderId: ord.id });
    // Second click is refused cleanly (idempotent CAS).
    const mark2 = await asTenant(A.storeId, (tx) =>
      markTransferPaidInTenant(tx, { storeId: A.storeId, orderNumber: body.orderNumber!, actorEmail: "seller@life.test" }),
    );
    expect(mark2).toMatchObject({ ok: false, code: "already_paid" });
    expect(await orderRow(ord.id)).toEqual({ status: "diproses", financial_status: "dibayar" });
    expect((await paymentRow(ord.id)).status).toBe("berhasil");
    expect(await client`select id from ledger_entries where store_id = ${A.storeId}`).toHaveLength(0);

    // ④ TRANSITIONS & ILLEGAL MOVES.
    expect(await move("dikirim")).toEqual({ applied: true });
    expect(await move("selesai")).toEqual({ applied: true });
    expect(await move("dikirim")).toEqual({ applied: false, reason: "transition-not-allowed" });
    expect(await move("batal")).toEqual({ applied: false, reason: "transition-not-allowed" });

    // ⑤ RETURN restores stock, leaves 0 platform ledger/refund rows, and is terminal.
    const beforeReturn = await stock();
    expect(await move("retur", "Paket kembali")).toEqual({ applied: true });
    expect(await stock()).toBe(beforeReturn + QTY);
    expect(await move("selesai")).toEqual({ applied: false, reason: "terminal-order" });
    expect(await move("batal")).toEqual({ applied: false, reason: "terminal-order" });
    expect(await client`select id from ledger_entries where store_id = ${A.storeId}`).toHaveLength(0);
    expect(await client`select id from refunds where store_id = ${A.storeId}`).toHaveLength(0);
  }, 120_000);

  // ⑥ TENANT ISOLATION under RLS (`tokophi_app`).
  it("another store can neither read nor write this store's order under RLS", async () => {
    expect(orderId).toBeTruthy();
    const probe = await client.begin(async (tx) => {
      await tx`select set_config('app.store_id', ${B.storeId}, true)`;
      await tx`set local role tokophi_app`;
      const [orders] = await tx<{ n: string }[]>`select count(*)::text as n from orders where store_id = ${A.storeId}`;
      const [payments] = await tx<{ n: string }[]>`select count(*)::text as n from payments where order_id = ${orderId}`;
      const touched = await tx<{ id: string }[]>`update orders set status = 'batal' where id = ${orderId} returning id`;
      return { orders: Number(orders.n), payments: Number(payments.n), touched: touched.length };
    });
    expect(probe, "store B reached store A's rows").toEqual({ orders: 0, payments: 0, touched: 0 });

    const own = await client.begin(async (tx) => {
      await tx`select set_config('app.store_id', ${A.storeId}, true)`;
      await tx`set local role tokophi_app`;
      return tx<{ status: string }[]>`select status::text from orders where id = ${orderId}`;
    });
    expect(own.map((r) => r.status)).toEqual(["retur"]);
  });
});
