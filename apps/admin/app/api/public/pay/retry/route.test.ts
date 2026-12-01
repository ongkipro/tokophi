import { createHash, randomBytes, randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PaymentMethodOffer, PluginOrderPaymentInput, RetryPluginPaymentResult } from "@/lib/plugins/registry";

// PAY-RETRY + SOM-5 — "Bayar ulang" against REAL PostgreSQL, through the real route and the payment
// plugin seam (`@/lib/plugins/registry`). Platform AutoLaris keys are never used on order paths.
// The claims are about the row lock, advisory lock, WHERE clause, refusal vs unknown-outcome
// distinction, `channel_off` when a store's plugin disables the channel, and `transfer` 404.

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
const runId = randomUUID().slice(0, 8);
const CHANNEL = `QRT${runId}`.toUpperCase();

type VendorAnswer = { kind: "ok"; expired: string } | { kind: "refuse" } | { kind: "throw" };
const vendor = vi.hoisted(() => ({
  enabled: true,
  next: [] as VendorAnswer[],
  calls: [] as { storeId: string; pluginId: string; channelCode: string; order: PluginOrderPaymentInput }[],
  gate: null as null | Promise<void>,
}));

vi.mock("@/lib/plugins/registry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/plugins/registry")>();
  return {
    ...actual,
    listPluginPaymentMethods: vi.fn(async (): Promise<PaymentMethodOffer[]> =>
      vendor.enabled
        ? [{ pluginId: "test-pay", code: CHANNEL, label: "QRIS Uji", kind: "qris" }]
        : [],
    ),
    runPluginRetryPayment: vi.fn(
      async (
        storeId: string,
        pluginId: string,
        channelCode: string,
        order: PluginOrderPaymentInput,
      ): Promise<RetryPluginPaymentResult> => {
        vendor.calls.push({ storeId, pluginId, channelCode, order });
        if (vendor.gate) await vendor.gate;
        const a = vendor.next.shift() ?? { kind: "ok", expired: "2099-01-01T00:00:00.000Z" };
        if (a.kind === "throw") {
          return { ok: false, outcome: "unknown", error: "Metode ini sedang tidak tersedia." };
        }
        if (a.kind === "refuse") {
          return {
            ok: false,
            outcome: "refused",
            error: "Metode ini sedang tidak tersedia.",
            sellerReason: "Saldo merchant tidak cukup (vendor words)",
          };
        }
        return {
          ok: true,
          instruction: {
            provider: "test-pay",
            externalId: `TRX-${randomUUID().slice(0, 8)}`,
            method: "qris",
            channelCode,
            channelLabel: "QRIS Uji",
            channelKind: "qris",
            amountIdr: order.amountIdr,
            adminFeeIdr: order.adminFeeIdr,
            totalIdr: order.totalIdr,
            qr: "00020101021226NEWQR6304ABCD",
            expiresAt: a.expired,
          },
        };
      },
    ),
  };
});

let client: Sql;
let POST: (r: Request) => Promise<Response>;
let accountId = "";
let storeId = "";
let slug = "";
let customerId = "";

const hash = (t: string) => createHash("sha256").update(t, "utf8").digest("hex");
const token = () => randomBytes(32).toString("base64url");

const retry = (body: Record<string, unknown>, ip = "203.0.113.7") =>
  POST(
    new Request("http://admin.test/api/public/pay/retry", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(body),
    }),
  );

/** An order the checkout created: one QRIS attempt (reff = order number), and its shopper token. */
async function makeOrder(opts: {
  status?: string;
  financial?: string;
  placedHoursAgo?: number;
  first?: { status?: string; expiresAt?: Date | null; method?: string } | null;
} = {}) {
  const number = `PHI-${randomUUID().slice(0, 12).toUpperCase()}`;
  const t = token();
  const [o] = await client<{ id: string }[]>`
    insert into orders (store_id, customer_id, number, status, financial_status, total_idr, placed_at, pay_token_hash)
    values (${storeId}, ${customerId}, ${number}, ${opts.status ?? "baru"}, ${opts.financial ?? "pending"}, 100000,
            ${new Date(Date.now() - (opts.placedHoursAgo ?? 3) * 3600_000)}, ${hash(t)})
    returning id`;
  if (opts.first !== null) {
    const f = opts.first ?? {};
    await client`
      insert into payments (order_id, store_id, method, amount_idr, admin_fee, total, status, provider, reff_id, channel_code, qr, expires_at)
      values (${o.id}, ${storeId}, ${f.method ?? "qris"}, 100000, 0, 100000, ${f.status ?? "menunggu"}, 'test-pay', ${number},
              ${CHANNEL}, '00020101021226OLDQR6304ABCD',
              ${f.expiresAt === undefined ? new Date(Date.now() - 3600_000) : f.expiresAt})`;
  }
  return { id: o.id, number, token: t };
}

const rowsOf = (orderId: string) =>
  client<{
    reff_id: string; status: string; request_state: string | null; request_error: string | null;
    amount_idr: string; admin_fee: string; total: string; channel_code: string; qr: string | null;
    expires_at: Date | null; trx_id: string | null; provider: string | null;
  }[]>`
    select reff_id, status, request_state, request_error, amount_idr, admin_fee, total, channel_code, qr, expires_at, trx_id, provider
      from payments where order_id = ${orderId} order by created_at, id`;

beforeAll(async () => {
  if (!URL) return;
  process.env.DATABASE_URL = URL;
  client = postgres(URL, { max: 6 });
  ({ POST } = await import("./route"));
  const [acc] = await client<{ id: string }[]>`insert into accounts (name) values (${`Retry ${runId}`}) returning id`;
  accountId = acc.id;
  slug = `retry-${runId}`;
  const [s] = await client<{ id: string }[]>`
    insert into stores (account_id, name, slug, status) values (${accountId}, ${`Retry ${runId}`}, ${slug}, 'active') returning id`;
  storeId = s.id;
  const [c] = await client<{ id: string }[]>`
    insert into customers (store_id, name, email, phone) values (${storeId}, 'Siti Pembeli', 'siti@example.test', '6281234567890') returning id`;
  customerId = c.id;
});

afterAll(async () => {
  if (!client) return;
  await client`delete from payments where store_id = ${storeId}`;
  await client`delete from orders where store_id = ${storeId}`;
  await client`delete from customers where store_id = ${storeId}`;
  await client`delete from stores where id = ${storeId}`;
  await client`delete from accounts where id = ${accountId}`;
  await client.end();
});

beforeEach(() => {
  vendor.enabled = true;
  vendor.next = [];
  vendor.calls = [];
  vendor.gate = null;
});

suite("POST /api/public/pay/retry (real PostgreSQL, payment plugin seam)", () => {
  it("expired QRIS → ONE new instruction for the same order, same money, fresh reference; the old row is closed", async () => {
    const o = await makeOrder();
    vendor.next.push({ kind: "ok", expired: "2099-11-13T09:45:00.000Z" });
    const res = await retry({ storeSlug: slug, orderNumber: o.number, token: o.token }, "203.0.113.10");
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.payment.qr).toBe("00020101021226NEWQR6304ABCD");
    expect(json.payment.total).toBe(100000);
    expect(json.payment.expiresAt).toBe("2099-11-13T09:45:00.000Z");

    expect(vendor.calls).toHaveLength(1);
    expect(vendor.calls[0].pluginId).toBe("test-pay");
    expect(vendor.calls[0].channelCode).toBe(CHANNEL);
    expect(vendor.calls[0].order.reffId).toBe(`${o.number}-2`);
    expect(vendor.calls[0].order.totalIdr).toBe(100000);

    const rows = await rowsOf(o.id);
    expect(rows.map((r) => [r.reff_id, r.status])).toEqual([
      [o.number, "gagal"],
      [`${o.number}-2`, "menunggu"],
    ]);
    const n = rows[1];
    expect(n.provider).toBe("test-pay");
    expect(n.request_state).toBe("accepted");
    expect([Number(n.amount_idr), Number(n.admin_fee), Number(n.total)]).toEqual([100000, 0, 100000]);
    expect(n.expires_at?.toISOString()).toBe("2099-11-13T09:45:00.000Z");
    expect(n.trx_id).toMatch(/^TRX-/);
  });

  it("a second press while the new bill is live re-shows THAT bill — no second plugin call, no second row", async () => {
    const o = await makeOrder();
    await retry({ storeSlug: slug, orderNumber: o.number, token: o.token }, "203.0.113.11");
    const again = await (await retry({ storeSlug: slug, orderNumber: o.number, token: o.token }, "203.0.113.11")).json();
    expect(again).toMatchObject({ ok: true, reused: true });
    expect(again.payment.qr).toBe("00020101021226NEWQR6304ABCD");
    expect(vendor.calls).toHaveLength(1);
    expect(await rowsOf(o.id)).toHaveLength(2);
  });

  it("two simultaneous presses → exactly one new bill (the order's row lock decides)", async () => {
    const o = await makeOrder();
    let open!: () => void;
    vendor.gate = new Promise<void>((r) => (open = r));
    const a = retry({ storeSlug: slug, orderNumber: o.number, token: o.token }, "203.0.113.12");
    const b = retry({ storeSlug: slug, orderNumber: o.number, token: o.token }, "203.0.113.13");
    await new Promise((r) => setTimeout(r, 300));
    open();
    const answers = await Promise.all([a, b].map(async (p) => (await p).json()));
    expect(vendor.calls).toHaveLength(1);
    expect(await rowsOf(o.id)).toHaveLength(2);
    const codes = answers.map((j) => (j.ok ? (j.reused ? "reused" : "new") : j.code)).sort();
    expect(codes).toContain("new");
    expect(["in_progress", "reused"]).toContain(codes.find((c) => c !== "new"));
  });

  it("a live first bill is handed back, not replaced", async () => {
    const o = await makeOrder({ first: { expiresAt: new Date(Date.now() + 3600_000) } });
    const j = await (await retry({ storeSlug: slug, orderNumber: o.number, token: o.token }, "203.0.113.14")).json();
    expect(j).toMatchObject({ ok: true, reused: true });
    expect(j.payment.qr).toBe("00020101021226OLDQR6304ABCD");
    expect(vendor.calls).toHaveLength(0);
  });

  it("the order number alone opens nothing: no token, a wrong token, another store → the same 404", async () => {
    const o = await makeOrder();
    for (const body of [
      { storeSlug: slug, orderNumber: o.number },
      { storeSlug: slug, orderNumber: o.number, token: token() },
      { storeSlug: "toko-lain", orderNumber: o.number, token: o.token },
    ]) {
      const res = await retry(body, "203.0.113.15");
      expect(res.status).toBe(404);
      expect((await res.json()).code).toBe("not_found");
    }
    expect(vendor.calls).toHaveLength(0);
    expect(await rowsOf(o.id)).toHaveLength(1);
  });

  it("refuses a paid, a cancelled, an already-processed and a too-old order — and writes nothing", async () => {
    const cases: [Parameters<typeof makeOrder>[0], string][] = [
      [{ first: { status: "berhasil" } }, "already_paid"],
      [{ status: "batal" }, "order_closed"],
      [{ status: "diproses" }, "order_closed"],
      [{ placedHoursAgo: 23.9 }, "order_expired"],
      [{ first: { expiresAt: null }, placedHoursAgo: 3 }, "unknown_outcome"],
    ];
    for (const [opts, code] of cases) {
      const o = await makeOrder(opts);
      const res = await retry({ storeSlug: slug, orderNumber: o.number, token: o.token }, "203.0.113.16");
      expect(res.status, code).toBe(409);
      expect((await res.json()).code).toBe(code);
      expect(await rowsOf(o.id), code).toHaveLength(1);
    }
    expect(vendor.calls).toHaveLength(0);
  });

  it("a plugin REFUSAL fails the attempt (retryable) and never shows the vendor's words", async () => {
    const o = await makeOrder();
    vendor.next.push({ kind: "refuse" });
    const res = await retry({ storeSlug: slug, orderNumber: o.number, token: o.token }, "203.0.113.17");
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).not.toContain("vendor words");
    expect(JSON.parse(text).error).toBe("Pembayaran tidak dapat dimulai. Hubungi penjual dengan nomor pesanan ini.");
    const rows = await rowsOf(o.id);
    expect(rows[1]).toMatchObject({ status: "gagal", request_state: "failed" });
    expect(rows[1].request_error).toContain("vendor words"); // kept for the Seller
    const ok = await (await retry({ storeSlug: slug, orderNumber: o.number, token: o.token }, "203.0.113.17")).json();
    expect(ok.ok).toBe(true);
    expect(vendor.calls.at(-1)?.order.reffId).toBe(`${o.number}-3`);
  });

  it("a THROWN call is an unknown outcome: no further bill until it is bounded", async () => {
    const o = await makeOrder();
    vendor.next.push({ kind: "throw" });
    expect((await retry({ storeSlug: slug, orderNumber: o.number, token: o.token }, "203.0.113.18")).status).toBe(502);
    const rows = await rowsOf(o.id);
    expect(rows[1]).toMatchObject({ status: "menunggu", request_state: "failed", expires_at: null });
    const next = await retry({ storeSlug: slug, orderNumber: o.number, token: o.token }, "203.0.113.18");
    expect(next.status).toBe(409);
    expect((await next.json()).code).toBe("unknown_outcome");
    expect(vendor.calls).toHaveLength(1);
  });

  it("stops at MAX_PAY_ATTEMPTS", async () => {
    const o = await makeOrder();
    for (let i = 0; i < 4; i++) vendor.next.push({ kind: "refuse" });
    const codes: string[] = [];
    for (let i = 0; i < 5; i++) {
      const j = await (await retry({ storeSlug: slug, orderNumber: o.number, token: o.token }, `203.0.113.${40 + i}`)).json();
      codes.push(j.ok ? "ok" : j.code);
    }
    expect(codes).toEqual(["payment_start_failed", "payment_start_failed", "payment_start_failed", "payment_start_failed", "attempt_limit"]);
    expect(await rowsOf(o.id)).toHaveLength(5);
  });

  it("a channel with no active payment plugin is refused with channel_off (never falls back to platform AutoLaris)", async () => {
    const o = await makeOrder();
    vendor.enabled = false;
    const res = await retry({ storeSlug: slug, orderNumber: o.number, token: o.token }, "203.0.113.19");
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("channel_off");
    expect(await rowsOf(o.id)).toHaveLength(1);
  });

  it("refuses manual bank transfer orders with 404 (both with NULL token hash and even if a hash were stored)", async () => {
    const numNull = `PHI-${randomUUID().slice(0, 12).toUpperCase()}`;
    const [oNull] = await client<{ id: string }[]>`
      insert into orders (store_id, customer_id, number, status, financial_status, total_idr, placed_at, pay_token_hash)
      values (${storeId}, ${customerId}, ${numNull}, 'baru', 'pending', 100000, ${new Date(Date.now() - 3 * 3600_000)}, null)
      returning id`;
    await client`
      insert into payments (order_id, store_id, method, amount_idr, admin_fee, total, status, provider, reff_id, channel_code)
      values (${oNull.id}, ${storeId}, 'transfer', 100000, 0, 100000, 'menunggu', 'manual', ${numNull}, 'transfer')`;
    const r1 = await retry({ storeSlug: slug, orderNumber: numNull, token: token() }, "203.0.113.20");
    expect(r1.status).toBe(404);
    expect((await r1.json()).code).toBe("not_found");

    const oHashed = await makeOrder({ first: { method: "transfer", status: "menunggu", expiresAt: new Date(Date.now() - 3600_000) } });
    const r2 = await retry({ storeSlug: slug, orderNumber: oHashed.number, token: oHashed.token }, "203.0.113.21");
    expect(r2.status).toBe(404);
    expect((await r2.json()).code).toBe("not_found");
    expect(await rowsOf(oHashed.id)).toHaveLength(1);
    expect(vendor.calls).toHaveLength(0);
  });
});
