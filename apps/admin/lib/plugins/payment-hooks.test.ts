import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres, { type Sql } from "postgres";

const h = vi.hoisted(() => ({
  db: null as unknown as PostgresJsDatabase,
}));

vi.mock("server-only", () => ({}));
vi.mock("@tokophi/db", async () => ({
  schema: await import("@tokophi/db/schema"),
  db: new Proxy(
    {},
    {
      get(_target, prop) {
        return Reflect.get(h.db as object, prop);
      },
    },
  ),
}));

import {
  listPluginPaymentMethods,
  runPluginCallback,
  runPluginRetryPayment,
  runPluginStartPayment,
  type Plugin,
  type PluginOrderPaymentInput,
} from "./registry";

// Always bind strictly to TEST_DATABASE_URL (`*_test`), never DATABASE_URL (which in CI points at
// an unmigrated `tokophi` database and locally points at the shared dev copy).
const testDbUrl = process.env.TEST_DATABASE_URL;
const SAMPLE_ORDER: PluginOrderPaymentInput = {
  orderId: "00000000-0000-4000-8000-000000000001",
  orderNumber: "PHI-PLUG-001",
  reffId: "PHI-PLUG-001",
  amountIdr: 120_000,
  adminFeeIdr: 0,
  totalIdr: 120_000,
  customer: { name: "Budi", phone: "6281234567890", email: "budi@example.invalid" },
};

describe.skipIf(!testDbUrl)("plugin payment hooks — dormant=zero-effect & failure isolation (SOM-3)", () => {
  let client: Sql;
  let db: PostgresJsDatabase;
  let accountId: string;
  let activeStoreId: string;
  let dormantStoreId: string;
  let disabledStoreId: string;
  let brokenStoreId: string;

  beforeAll(async () => {
    if (!testDbUrl) return;
    client = postgres(testDbUrl, { max: 4 });
    db = drizzle(client, { casing: "snake_case" });
    h.db = db;

    const [acc] = (await db.execute(sql`
      insert into accounts (name) values ('Plugin Payment Hook Test') returning id
    `)) as unknown as { id: string }[];
    accountId = acc!.id;

    const mkStore = async (slug: string) => {
      const [s] = (await db.execute(sql`
        insert into stores (account_id, name, slug, status)
        values (${accountId}, ${slug}, ${slug}, 'active')
        returning id
      `)) as unknown as { id: string }[];
      return s!.id;
    };

    const suffix = Math.random().toString(36).slice(2, 8);
    activeStoreId = await mkStore(`plug-act-${suffix}`);
    dormantStoreId = await mkStore(`plug-drm-${suffix}`);
    disabledStoreId = await mkStore(`plug-dis-${suffix}`);
    brokenStoreId = await mkStore(`plug-brk-${suffix}`);

    await db.execute(sql`
      insert into store_plugins (store_id, plugin, enabled, activated_at, broken_at)
      values
        (${activeStoreId}, 'noop-pay', true, now(), null),
        (${disabledStoreId}, 'noop-pay', false, now(), null),
        (${brokenStoreId}, 'noop-pay', true, now(), now())
    `);
  });

  afterAll(async () => {
    if (accountId && db) {
      await db.execute(sql`delete from store_plugins where store_id in (${activeStoreId}, ${dormantStoreId}, ${disabledStoreId}, ${brokenStoreId})`);
      await db.execute(sql`delete from stores where account_id = ${accountId}`);
      await db.execute(sql`delete from accounts where id = ${accountId}`);
    }
    if (client) await client.end();
  });

  it("calls the test payment plugin ONLY for an activating, enabled, unbroken store", async () => {
    const seenMethods: string[] = [];
    const seenStart: string[] = [];
    const seenRetry: string[] = [];

    const noopPay: Plugin = {
      id: "noop-pay",
      name: "No-op Test Payment",
      description: "Test plugin",
      navLabel: "Uji",
      settingsHref: "/plugin",
      uninstall: async () => {},
      paymentMethods: async ({ storeId }) => {
        seenMethods.push(storeId);
        return [{ pluginId: "noop-pay", code: "TEST_QRIS", label: "Test QRIS", kind: "qris" }];
      },
      startPayment: async ({ storeId }, order, channelCode) => {
        seenStart.push(storeId);
        return {
          provider: "noop-pay",
          method: "qris",
          channelCode,
          channelLabel: "Test QRIS",
          channelKind: "qris",
          amountIdr: order.amountIdr,
          adminFeeIdr: 0,
          totalIdr: order.totalIdr,
          qr: "000201010212",
        };
      },
      retryPayment: async ({ storeId }, order, channelCode) => {
        seenRetry.push(storeId);
        return {
          provider: "noop-pay",
          method: "qris",
          channelCode,
          channelLabel: "Test QRIS",
          channelKind: "qris",
          amountIdr: order.amountIdr,
          adminFeeIdr: 0,
          totalIdr: order.totalIdr,
          qr: "000201010212-RETRY",
        };
      },
    };

    // Dormant, disabled, and broken stores MUST NOT invoke the plugin at all.
    for (const storeId of [dormantStoreId, disabledStoreId, brokenStoreId]) {
      expect(await listPluginPaymentMethods(storeId, { plugins: [noopPay] })).toEqual([]);
      expect(await runPluginStartPayment(storeId, "TEST_QRIS", SAMPLE_ORDER, { plugins: [noopPay] })).toEqual({
        handled: false,
      });
      expect(await runPluginRetryPayment(storeId, "noop-pay", "TEST_QRIS", SAMPLE_ORDER, { plugins: [noopPay] })).toEqual({
        ok: false,
        outcome: "refused",
        error: "Metode ini sedang tidak tersedia.",
      });
    }
    expect(seenMethods).toEqual([]);
    expect(seenStart).toEqual([]);
    expect(seenRetry).toEqual([]);

    // Active, unbroken store invokes every hook cleanly.
    const methods = await listPluginPaymentMethods(activeStoreId, { plugins: [noopPay] });
    expect(methods).toHaveLength(1);
    expect(methods[0]).toMatchObject({ pluginId: "noop-pay", code: "TEST_QRIS", kind: "qris" });

    const started = await runPluginStartPayment(activeStoreId, "TEST_QRIS", SAMPLE_ORDER, { plugins: [noopPay] });
    expect(started).toMatchObject({ handled: true, ok: true, pluginId: "noop-pay" });

    const retried = await runPluginRetryPayment(activeStoreId, "noop-pay", "TEST_QRIS", SAMPLE_ORDER, {
      plugins: [noopPay],
    });
    expect(retried).toMatchObject({ ok: true });

    expect(seenMethods).toEqual([activeStoreId, activeStoreId]);
    expect(seenStart).toEqual([activeStoreId]);
    expect(seenRetry).toEqual([activeStoreId]);
  });

  it("isolates throwing paymentMethods, startPayment, retryPayment, and handleCallback without throwing", async () => {
    const throwingMethods: Plugin = {
      id: "noop-pay",
      name: "Throwing Methods",
      description: "Throws in paymentMethods",
      navLabel: "Uji",
      settingsHref: "/plugin",
      uninstall: async () => {},
      paymentMethods: async () => {
        throw new Error("provider down");
      },
    };
    expect(await listPluginPaymentMethods(activeStoreId, { plugins: [throwingMethods] })).toEqual([]);

    const throwingStart: Plugin = {
      id: "noop-pay",
      name: "Throwing Start",
      description: "Throws in startPayment/retryPayment/handleCallback",
      navLabel: "Uji",
      settingsHref: "/plugin",
      uninstall: async () => {},
      paymentMethods: async () => [{ pluginId: "noop-pay", code: "TEST_VA", label: "Test VA", kind: "va" }],
      startPayment: async () => {
        throw new Error("upstream 502");
      },
      retryPayment: async () => {
        throw new Error("upstream 502");
      },
      handleCallback: async () => {
        throw new Error("bad json");
      },
    };

    const startRes = await runPluginStartPayment(activeStoreId, "TEST_VA", SAMPLE_ORDER, {
      plugins: [throwingStart],
    });
    expect(startRes).toEqual({
      handled: true,
      ok: false,
      pluginId: "noop-pay",
      outcome: "unknown",
      error: "Metode ini sedang tidak tersedia.",
      sellerReason: undefined,
    });

    const retryRes = await runPluginRetryPayment(activeStoreId, "noop-pay", "TEST_VA", SAMPLE_ORDER, {
      plugins: [throwingStart],
    });
    expect(retryRes).toEqual({
      ok: false,
      outcome: "unknown",
      error: "Metode ini sedang tidak tersedia.",
      sellerReason: undefined,
    });

    const cbRes = await runPluginCallback("noop-pay", new Request("https://example.invalid/cb"), "handle-1", {
      plugins: [throwingStart],
    });
    expect(cbRes).toEqual({ kind: "refused", status: 400, error: "Callback tidak dapat diproses." });
  });
});
