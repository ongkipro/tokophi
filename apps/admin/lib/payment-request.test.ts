import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres from "postgres";
import type { Sql } from "postgres";
import type { CreateOrderPaymentResult } from "./actions/payments";
import type { PaymentMethodOffer, PluginOrderPaymentInput, RetryPluginPaymentResult } from "./plugins/registry";

type TenantRunner = <T>(
  storeId: string,
  fn: (db: PostgresJsDatabase) => Promise<T>,
) => Promise<T>;

const h = vi.hoisted(() => ({
  storeId: "",
  tenant: null as unknown as TenantRunner,
  offers: [] as PaymentMethodOffer[],
  retryPlugin: vi.fn(),
  transactionCompleted: (() => {}) as (count: number) => void,
  transactionCount: 0,
}));

// The hoisted mock must load only the schema subpath: importing @tokophi/db itself would create a
// process-global client and make the module-reload assertion observe process memory, not stored state.
vi.mock("@tokophi/db", async () => ({
  schema: await import("@tokophi/db/schema"),
}));
vi.mock("@/lib/rbac", () => ({
  requireCapability: async () => ({ storeId: h.storeId }),
}));
vi.mock("@/lib/tenant", () => ({
  withTenant: <T>(
    storeId: string,
    fn: (db: PostgresJsDatabase) => Promise<T>,
  ) => h.tenant(storeId, fn),
}));
vi.mock("@/lib/plugins/registry", () => ({
  listPluginPaymentMethods: async () => h.offers,
  runPluginRetryPayment: (
    storeId: string,
    pluginId: string,
    channelCode: string,
    order: PluginOrderPaymentInput,
  ): Promise<RetryPluginPaymentResult> =>
    h.retryPlugin({ storeId, pluginId, channelCode, order }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
let client: Sql;
let db: PostgresJsDatabase;
let createOrderPayment: (
  orderNumber: string,
  channelCode: string,
  requestKey: string,
) => Promise<CreateOrderPaymentResult>;

beforeAll(async () => {
  if (!URL) return;
  client = postgres(URL, { max: 8 });
  db = drizzle(client, { casing: "snake_case" });
  h.tenant = async <T>(
    storeId: string,
    fn: (tenantDb: PostgresJsDatabase) => Promise<T>,
  ) => {
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.store_id', ${storeId}, true)`);
      await tx.execute(sql`set local role tokophi_app`);
      return fn(tx as unknown as PostgresJsDatabase);
    });
    h.transactionCount += 1;
    h.transactionCompleted(h.transactionCount);
    return result;
  };
  // Dynamic on purpose: the test reloads this exact module later and proves replay survives its cache.
  ({ createOrderPayment } = await import("./actions/payments"));
});

afterAll(async () => {
  if (client) await client.end();
});

suite("createOrderPayment durable request identity via payment plugin (real Postgres)", () => {
  it("coordinates one owner, rejects intent mismatch, and replays accepted and failed state after reload", async () => {
    const fixture = `pay-request-${randomUUID()}`;
    const [account] = (await db.execute(sql`
      insert into accounts (name) values (${fixture}) returning id
    `)) as unknown as { id: string }[];
    const [store] = (await db.execute(sql`
      insert into stores (account_id, name, slug)
      values (${account.id}, ${fixture}, ${fixture}) returning id
    `)) as unknown as { id: string }[];
    const [customer] = (await db.execute(sql`
      insert into customers (store_id, name, email, phone)
      values (${store.id}, 'Payment Test', 'pay@example.test', '6281234567890') returning id
    `)) as unknown as { id: string }[];
    const orderNumber = `PAY-${randomUUID()}`;
    const otherOrderNumber = `PAY-${randomUUID()}`;
    const [order] = (await db.execute(sql`
      insert into orders (store_id, customer_id, number, status, financial_status, total_idr)
      values (${store.id}, ${customer.id}, ${orderNumber}, 'baru', 'pending', 100000) returning id
    `)) as unknown as { id: string }[];
    await db.execute(sql`
      insert into orders (store_id, customer_id, number, status, financial_status, total_idr)
      values (${store.id}, ${customer.id}, ${otherOrderNumber}, 'baru', 'pending', 100000)
    `);
    h.storeId = store.id;
    h.offers = [
      { pluginId: "test-pay", code: "VABCA", label: "VA BCA", kind: "va" },
      { pluginId: "test-pay", code: "QRIS", label: "QRIS", kind: "qris" },
    ];

    try {
      h.retryPlugin.mockReset();
      const providerStarted = deferred<void>();
      const releaseProvider = deferred<void>();
      const secondClaimCommitted = deferred<void>();
      h.transactionCount = 0;
      h.transactionCompleted = (count) => {
        if (count === 2) secondClaimCommitted.resolve(undefined);
      };
      h.retryPlugin.mockImplementationOnce(async () => {
        providerStarted.resolve(undefined);
        await releaseProvider.promise;
        return {
          ok: true as const,
          instruction: {
            provider: "test-pay",
            externalId: "trx-concurrent-1",
            method: "va" as const,
            channelCode: "VABCA",
            channelLabel: "VA BCA",
            channelKind: "va" as const,
            amountIdr: 100000,
            adminFeeIdr: 0,
            totalIdr: 100000,
            virtualAccount: "880012345678",
          },
        };
      });

      const requestKey = randomUUID();
      const first = createOrderPayment(orderNumber, "VABCA", requestKey);
      await providerStarted.promise;
      const second = createOrderPayment(orderNumber, "VABCA", requestKey);
      await secondClaimCommitted.promise;
      releaseProvider.resolve(undefined);
      const accepted = await Promise.all([first, second]);

      expect(accepted[0]).toEqual(accepted[1]);
      expect(accepted[0]).toMatchObject({ ok: true });
      if (!accepted[0].ok) {
        throw new Error(`Expected acceptance, received ${accepted[0].code}`);
      }
      expect(h.retryPlugin).toHaveBeenCalledTimes(1);
      expect(h.retryPlugin).toHaveBeenCalledWith(
        expect.objectContaining({
          storeId: store.id,
          pluginId: "test-pay",
          channelCode: "VABCA",
          order: expect.objectContaining({
            reffId: requestKey,
            amountIdr: 100000,
            adminFeeIdr: 0,
            totalIdr: 100000,
          }),
        }),
      );
      const [bill] = (await db.execute(sql`
        select amount_idr::int as amount, admin_fee::int as fee, total::int as total, provider
          from payments where order_id = ${order.id}
      `)) as unknown as { amount: number; fee: number; total: number; provider: string }[];
      expect(bill).toEqual({ amount: 100000, fee: 0, total: 100000, provider: "test-pay" });
      const rows = (await db.execute(sql`
        select id::text as id, status::text as status, request_state::text as state
          from payments
         where order_id = ${order.id}
      `)) as unknown as { id: string; status: string; state: string }[];
      expect(rows).toEqual([
        {
          id: accepted[0].paymentId,
          status: "menunggu",
          state: "accepted",
        },
      ]);

      const channelMismatch = await createOrderPayment(
        orderNumber,
        "QRIS",
        requestKey,
      );
      expect(channelMismatch).toMatchObject({
        ok: false,
        code: "idempotency_conflict",
      });
      await db.execute(sql`
        update orders set total_idr = 110000 where id = ${order.id}
      `);
      const amountMismatch = await createOrderPayment(
        orderNumber,
        "VABCA",
        requestKey,
      );
      expect(amountMismatch).toMatchObject({
        ok: false,
        code: "idempotency_conflict",
      });
      await db.execute(sql`
        update orders set total_idr = 100000 where id = ${order.id}
      `);
      const orderMismatch = await createOrderPayment(
        otherOrderNumber,
        "VABCA",
        requestKey,
      );
      expect(orderMismatch).toMatchObject({
        ok: false,
        code: "idempotency_conflict",
      });
      expect(h.retryPlugin).toHaveBeenCalledTimes(1);

      // Reload the action module while retaining only PostgreSQL and the explicit adapter seams.
      vi.resetModules();
      ({ createOrderPayment } = await import("./actions/payments"));
      const reloadedAccepted = await createOrderPayment(
        orderNumber,
        "VABCA",
        requestKey,
      );
      expect(reloadedAccepted).toEqual(accepted[0]);
      expect(h.retryPlugin).toHaveBeenCalledTimes(1);

      h.retryPlugin.mockResolvedValueOnce({
        ok: false,
        outcome: "refused",
        error: "Metode ini sedang tidak tersedia.",
        sellerReason: "Gateway menolak",
      });
      const failedKey = randomUUID();
      const failed = await createOrderPayment(
        otherOrderNumber,
        "QRIS",
        failedKey,
      );
      expect(failed).toMatchObject({
        ok: false,
        code: "request_failed",
        error: "Gateway menolak",
        terminal: true,
      });
      // A second reload proves terminal failure is replayed rather than calling the plugin again.
      vi.resetModules();
      ({ createOrderPayment } = await import("./actions/payments"));
      const reloadedFailure = await createOrderPayment(
        otherOrderNumber,
        "QRIS",
        failedKey,
      );
      expect(reloadedFailure).toEqual(failed);
      expect(h.retryPlugin).toHaveBeenCalledTimes(2);
    } finally {
      h.transactionCompleted = () => {};
      await db.execute(sql`delete from payments where store_id = ${store.id}`);
      await db.execute(sql`delete from orders where store_id = ${store.id}`);
      await db.execute(sql`delete from customers where store_id = ${store.id}`);
      await db.execute(sql`delete from stores where id = ${store.id}`);
      await db.execute(sql`delete from accounts where id = ${account.id}`);
    }
  });

  it("refuses re-bill when no active payment plugin offers the channel, and expired bill still allows plugin re-bill", async () => {
    const fixture = `pay-retry-seller-${randomUUID()}`;
    const channel = `VAT${randomUUID().slice(0, 6)}`.toUpperCase();
    const [account] = (await db.execute(sql`insert into accounts (name) values (${fixture}) returning id`)) as unknown as { id: string }[];
    const [store] = (await db.execute(sql`
      insert into stores (account_id, name, slug) values (${account.id}, ${fixture}, ${fixture}) returning id
    `)) as unknown as { id: string }[];
    h.storeId = store.id;
    const mk = async (payment: { method: string; status: string; expiresAt: Date | null }) => {
      const number = `PAY-${randomUUID()}`;
      const [o] = (await db.execute(sql`
        insert into orders (store_id, number, status, financial_status, total_idr)
        values (${store.id}, ${number}, 'baru', 'pending', 100000) returning id
      `)) as unknown as { id: string }[];
      await db.execute(sql`
        insert into payments (order_id, store_id, method, status, amount_idr, provider, reff_id, expires_at)
        values (${o.id}, ${store.id}, ${payment.method}::payment_method, ${payment.status}::payment_status, 100000, 'test-pay', ${number}, ${payment.expiresAt?.toISOString() ?? null}::timestamptz)
      `);
      return { id: o.id, number };
    };
    try {
      h.retryPlugin.mockReset();
      const expired = await mk({ method: "va", status: "menunggu", expiresAt: new Date(Date.now() - 60_000) });
      const live = await mk({ method: "va", status: "menunggu", expiresAt: new Date(Date.now() + 3_600_000) });
      const cod = await mk({ method: "cod", status: "menunggu", expiresAt: null });
      const paidOrder = await mk({ method: "va", status: "berhasil", expiresAt: null });

      // No active plugin -> refused without calling any provider.
      h.offers = [];
      expect(await createOrderPayment(expired.number, channel, `SB-${randomUUID().slice(0, 16)}`)).toMatchObject({
        ok: false,
        code: "invalid_request",
      });

      // Active plugin offers `channel` -> expired bill can be re-billed; live/cod/paid still blocked.
      h.offers = [{ pluginId: "test-pay", code: channel, label: "VA Uji", kind: "va" }];
      h.retryPlugin.mockResolvedValue({
        ok: true,
        instruction: {
          provider: "test-pay",
          externalId: "trx-seller-rebill",
          method: "va",
          channelCode: channel,
          channelLabel: "VA Uji",
          channelKind: "va",
          amountIdr: 100000,
          adminFeeIdr: 0,
          totalIdr: 100000,
          virtualAccount: "880099",
          expiresAt: "2099-01-01T00:00:00.000Z",
        },
      });
      const ok = await createOrderPayment(expired.number, channel, `SB-${randomUUID().slice(0, 16)}`);
      expect(ok).toMatchObject({ ok: true });
      const rows = (await db.execute(sql`
        select status, request_state, expires_at from payments where order_id = ${expired.id} order by created_at, id
      `)) as unknown as { status: string; request_state: string | null; expires_at: Date | null }[];
      expect(rows.map((r) => r.status)).toEqual(["gagal", "menunggu"]);
      expect(rows[1].request_state).toBe("accepted");
      expect(new Date(rows[1].expires_at!).toISOString()).toBe("2099-01-01T00:00:00.000Z");

      expect(await createOrderPayment(live.number, channel, `SB-${randomUUID().slice(0, 16)}`)).toMatchObject({ ok: false, code: "active_payment" });
      expect(await createOrderPayment(cod.number, channel, `SB-${randomUUID().slice(0, 16)}`)).toMatchObject({ ok: false, code: "active_payment" });
      expect(await createOrderPayment(paidOrder.number, channel, `SB-${randomUUID().slice(0, 16)}`)).toMatchObject({ ok: false, code: "already_paid" });
      expect(h.retryPlugin).toHaveBeenCalledTimes(1);
    } finally {
      await db.execute(sql`delete from payments where store_id = ${store.id}`);
      await db.execute(sql`delete from orders where store_id = ${store.id}`);
      await db.execute(sql`delete from stores where id = ${store.id}`);
      await db.execute(sql`delete from accounts where id = ${account.id}`);
    }
  });
});
