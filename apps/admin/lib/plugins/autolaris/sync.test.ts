import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres, { type Sql } from "postgres";
import * as dbSchema from "@tokophi/db/schema";
import { codeOnly, textWithoutComments } from "../../../../../test/source-code";

const h = vi.hoisted(() => ({
  db: null as unknown as PostgresJsDatabase<typeof dbSchema>,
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

import { activatePlugin, uninstallPlugin } from "../registry";
import { settlePluginPaymentCallback } from "@/lib/plugin-payment-settlement";
import {
  autolarisSettingsView,
  checkAutolarisOrderAdvice,
  createAutolarisStorePayment,
  handleAutolarisCallback,
  listAutolarisPaymentMethods,
  loadAutolarisStore,
  saveAutolarisConnection,
  setAutolarisChannelEnabled,
  sweepAutolarisStoreAdvice,
  syncAutolarisChannels,
} from "./sync";

const testDbUrl = process.env.TEST_DATABASE_URL;
const TEST_ENC_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const SAMPLE_CHANNELS = {
  rc: "00",
  ket: "Sukses",
  data: [
    { channel_code: "COD", name: "COD", admin: "0.0", tipe_admin: "fix" },
    { channel_code: "QRIS", name: "QRIS", admin: "0.7", tipe_admin: "persen" },
    { channel_code: "VABCA", name: "Bank BCA", admin: "6500.0", tipe_admin: "fix" },
    { channel_code: "VABNI", name: "Bank BNI", admin: "3000.0", tipe_admin: "fix" },
  ],
};

describe("SOM-4 source guards — no platform AutoLaris key & strict cross-store SQL boundary", () => {
  const dir = __dirname;
  const pluginFiles = ["wire.ts", "sync.ts", "index.ts"].map((f) => ({
    name: f,
    raw: readFileSync(join(dir, f), "utf8"),
  }));

  const FORBIDDEN_PLATFORM =
    /\b(getProviderConfig|providerConfigSync|autolarisConfigured|platformPaymentChannels|AUTOLARIS_API_KEY|AUTOLARIS_CALLBACK_SECRET)\b/;

  it("plugin files never read TokoΦ platform AutoLaris credentials or callback secrets", () => {
    for (const f of pluginFiles) {
      expect(codeOnly(f.raw), `${f.name} must not read platform credentials`).not.toMatch(FORBIDDEN_PLATFORM);
      expect(textWithoutComments(f.raw), `${f.name} must not reference platform env vars`).not.toMatch(
        /AUTOLARIS_API_KEY|AUTOLARIS_CALLBACK_SECRET|platform_payment_channels/,
      );
    }
  });

  it("mutation proof: goes RED if sync.ts reads platform AutoLaris key or drops store_id scope in callback lookup", () => {
    const syncRaw = pluginFiles.find((f) => f.name === "sync.ts")!.raw;
    const mutatedPlatform = `${syncRaw}\nconst leaked = getProviderConfig().autolaris.key;\n`;
    expect(codeOnly(mutatedPlatform)).toMatch(FORBIDDEN_PLATFORM);

    // Callback lookup must filter BOTH `p.store_id =` and `o.store_id =` and `p.provider =`.
    const cbIdx = syncRaw.indexOf("export async function handleAutolarisCallback");
    const cbSlice = textWithoutComments(syncRaw.slice(cbIdx));
    const hasStoreBoundary = (s: string) =>
      /p\s*\.\s*store_id\s*=/.test(s) && /o\s*\.\s*store_id\s*=/.test(s) && /p\s*\.\s*provider\s*=/.test(s);

    expect(hasStoreBoundary(cbSlice)).toBe(true);
    const mutatedNoTenant = cbSlice.replace(/p\s*\.\s*store_id\s*=/g, "true or");
    expect(mutatedNoTenant).not.toBe(cbSlice);
    expect(hasStoreBoundary(mutatedNoTenant)).toBe(false);
  });
});

describe.skipIf(!testDbUrl)("AutoLaris per-seller payment plugin (SOM-4, real Postgres)", () => {
  let client: Sql;
  let db: PostgresJsDatabase<typeof dbSchema>;
  let accountId: string;
  let storeA: string;
  let storeB: string;
  let orderAId: string;
  let orderBId: string;
  let orderANumber: string;
  let orderBNumber: string;
  let prevEncKey: string | undefined;

  beforeAll(async () => {
    if (!testDbUrl) return;
    prevEncKey = process.env.INTEGRATION_TOKEN_KEY;
    process.env.INTEGRATION_TOKEN_KEY = TEST_ENC_KEY;

    client = postgres(testDbUrl, { max: 4 });
    db = drizzle(client, { schema: dbSchema, casing: "snake_case" });
    h.db = db;

    const suffix = Math.random().toString(36).slice(2, 8);
    const [acc] = (await db.execute(
      sql`insert into accounts (name) values (${`SOM4 Test ${suffix}`}) returning id`,
    )) as unknown as { id: string }[];
    accountId = acc!.id;

    const mkStore = async (name: string, slug: string) => {
      const [s] = (await db.execute(
        sql`insert into stores (account_id, name, slug, status)
            values (${accountId}, ${name}, ${slug}, 'active')
            returning id`,
      )) as unknown as { id: string }[];
      return s!.id;
    };

    storeA = await mkStore("Toko Alpha", `som4-a-${suffix}`);
    storeB = await mkStore("Toko Beta", `som4-b-${suffix}`);

    orderANumber = `PHI-A-${suffix.toUpperCase()}`;
    orderBNumber = `PHI-B-${suffix.toUpperCase()}`;

    const mkOrder = async (storeId: string, num: string, totalIdr: number) => {
      const [o] = (await db.execute(
        sql`insert into orders (store_id, number, status, financial_status, subtotal_idr, shipping_idr, discount_idr, total_idr)
            values (${storeId}, ${num}, 'baru', 'pending', ${totalIdr}, 0, 0, ${totalIdr})
            returning id`,
      )) as unknown as { id: string }[];
      return o!.id;
    };

    orderAId = await mkOrder(storeA, orderANumber, 150_000);
    orderBId = await mkOrder(storeB, orderBNumber, 225_000);
  });

  afterAll(async () => {
    if (prevEncKey === undefined) delete process.env.INTEGRATION_TOKEN_KEY;
    else process.env.INTEGRATION_TOKEN_KEY = prevEncKey;

    if (accountId && db) {
      await db.execute(sql`delete from platform_activity where store_id in (${storeA}, ${storeB})`);
      await db.execute(sql`delete from payments where store_id in (${storeA}, ${storeB})`);
      await db.execute(sql`delete from orders where store_id in (${storeA}, ${storeB})`);
      await db.execute(sql`delete from store_plugins where store_id in (${storeA}, ${storeB})`);
      await db.execute(sql`delete from stores where account_id = ${accountId}`);
      await db.execute(sql`delete from accounts where id = ${accountId}`);
    }
    if (client) await client.end();
  });

  it("saves sealed key only after list_payment succeeds, hides plaintext, and preserves toggles on rotation", async () => {
    await activatePlugin(db, storeA, "autolaris");
    await activatePlugin(db, storeB, "autolaris");

    // 1. Refused key stores nothing.
    const badRes = await saveAutolarisConnection(
      db,
      storeA,
      { apiKey: "al_bad_key_12345" },
      async () => jsonResp({ rc: "01", ket: "Unauthorized." }, 401),
    );
    expect(badRes.ok).toBe(false);
    expect((await autolarisSettingsView(db, storeA)).configured).toBe(false);

    // 2. Account with COD-only is refused (AutoLaris is payment gateway only).
    const codOnly = await saveAutolarisConnection(
      db,
      storeA,
      { apiKey: "al_cod_only_12345" },
      async () =>
        jsonResp({ rc: "00", ket: "Sukses", data: [{ channel_code: "COD", name: "COD", admin: "0", tipe_admin: "fix" }] }),
    );
    expect(codOnly.ok).toBe(false);
    expect((await autolarisSettingsView(db, storeA)).configured).toBe(false);

    // 3. Valid key connects Store A & Store B independently.
    let seenAuthHeader = "";
    const okA = await saveAutolarisConnection(db, storeA, { apiKey: "al_store_a_secret_key_1111" }, async (_url, init) => {
      seenAuthHeader = String((init?.headers as Record<string, string>)?.Authorization ?? "");
      return jsonResp(SAMPLE_CHANNELS);
    });
    expect(okA).toEqual({ ok: true, message: expect.stringContaining("3 channel"), channelCount: 3 });
    expect(seenAuthHeader).toBe("Bearer al_store_a_secret_key_1111");

    const okB = await saveAutolarisConnection(db, storeB, { apiKey: "al_store_b_secret_key_2222" }, async () =>
      jsonResp(SAMPLE_CHANNELS),
    );
    expect(okB.ok).toBe(true);

    // Settings view never leaks apiKey or callbackSecret.
    const viewA = await autolarisSettingsView(db, storeA);
    expect(viewA.configured).toBe(true);
    expect(viewA.keyLast4).toBe("1111");
    expect(viewA.availableChannels.map((c) => c.code)).toEqual(["QRIS", "VABCA", "VABNI"]);
    expect(viewA.enabledChannelCodes).toEqual(["QRIS", "VABCA", "VABNI"]);
    expect(JSON.stringify(viewA)).not.toContain("al_store_a_secret_key_1111");

    // Disable VABNI, then rotate API key — callback handle, callback secret, and VABNI=off MUST survive.
    const beforeRotate = await loadAutolarisStore(db, storeA);
    const tog = await setAutolarisChannelEnabled(db, storeA, "VABNI", false);
    expect(tog).toEqual({ ok: true, enabled: false });

    const rotated = await saveAutolarisConnection(db, storeA, { apiKey: "al_store_a_rotated_key_9999" }, async () =>
      jsonResp(SAMPLE_CHANNELS),
    );
    expect(rotated.ok).toBe(true);

    const afterRotate = await loadAutolarisStore(db, storeA);
    expect(afterRotate?.apiKey).toBe("al_store_a_rotated_key_9999");
    expect(afterRotate?.callbackHandle).toBe(beforeRotate?.callbackHandle);
    expect(afterRotate?.callbackSecret).toBe(beforeRotate?.callbackSecret);
    expect((await listAutolarisPaymentMethods(db, storeA)).map((m) => m.code)).toEqual(["QRIS", "VABCA"]);
  });

  it("creates QRIS & VA bills with the store's own key and settles via per-store callback while refusing cross-store attacks", async () => {
    const cfgA = (await loadAutolarisStore(db, storeA))!;
    const cfgB = (await loadAutolarisStore(db, storeB))!;
    expect(cfgA.callbackHandle).not.toBe(cfgB.callbackHandle);
    expect(cfgA.callbackSecret).not.toBe(cfgB.callbackSecret);

    // Create QRIS bill for Store A and VABCA bill for Store B.
    let cbUrlA = "";
    let usedKeyA = "";
    const instA = await createAutolarisStorePayment(
      db,
      storeA,
      {
        orderId: orderAId,
        orderNumber: orderANumber,
        reffId: orderANumber,
        amountIdr: 150_000,
        adminFeeIdr: 0,
        totalIdr: 150_000,
        customer: { name: "Pembeli A", phone: "628111111111", email: "a@example.invalid" },
      },
      "QRIS",
      {
        baseUrl: "https://app.tokophi.com",
        fetch: async (_url, init) => {
          usedKeyA = String((init?.headers as Record<string, string>)?.Authorization ?? "");
          const payload = JSON.parse(String(init?.body)) as { callback_url: string; courir_id: number; cod_value: string };
          expect(payload.courir_id).toBe(1);
          expect(payload.cod_value).toBe("0");
          cbUrlA = payload.callback_url;
          return jsonResp({
            rc: "00",
            ket: "Sukses",
            data: {
              transaction_id: "TRX-A-1001",
              channel_code: "QRIS",
              total: 150_000,
              biaya_admin: 1050,
              payment_info: { qr: "000201010212-QRIS-A", expired: "2026-12-03 18:00:00" },
            },
          });
        },
      },
    );
    expect(usedKeyA).toBe("Bearer al_store_a_rotated_key_9999");
    expect(instA).toMatchObject({
      provider: "autolaris",
      externalId: "TRX-A-1001",
      method: "qris",
      channelCode: "QRIS",
      adminFeeIdr: 0,
      totalIdr: 150_000,
      qr: "000201010212-QRIS-A",
    });

    let cbUrlB = "";
    const instB = await createAutolarisStorePayment(
      db,
      storeB,
      {
        orderId: orderBId,
        orderNumber: orderBNumber,
        reffId: orderBNumber,
        amountIdr: 225_000,
        adminFeeIdr: 0,
        totalIdr: 225_000,
        customer: { name: "Pembeli B", phone: "628222222222", email: "b@example.invalid" },
      },
      "VABCA",
      {
        baseUrl: "https://app.tokophi.com",
        fetch: async (_url, init) => {
          const payload = JSON.parse(String(init?.body)) as { callback_url: string };
          cbUrlB = payload.callback_url;
          return jsonResp({
            rc: "00",
            ket: "Sukses",
            data: {
              transaction_id: "TRX-B-2002",
              channel_code: "VABCA",
              total: 225_000,
              biaya_admin: 6500,
              payment_info: { va: "88001122334455", expired: "2026-12-03 18:00:00" },
            },
          });
        },
      },
    );
    expect(instB).toMatchObject({ provider: "autolaris", externalId: "TRX-B-2002", method: "va", virtualAccount: "88001122334455" });

    // Persist both payment rows as /api/public/order does.
    await db.execute(sql`
      insert into payments (order_id, store_id, method, channel_code, amount_idr, admin_fee, total, status, provider, reff_id, trx_id, qr, virtual_account)
      values
        (${orderAId}, ${storeA}, 'qris', 'QRIS', 150000, 0, 150000, 'menunggu', 'autolaris', ${orderANumber}, 'TRX-A-1001', '000201010212-QRIS-A', null),
        (${orderBId}, ${storeB}, 'va', 'VABCA', 225000, 0, 225000, 'menunggu', 'autolaris', ${orderBNumber}, 'TRX-B-2002', null, '88001122334455')
    `);

    const postCb = (url: string, body: unknown, headers?: Record<string, string>) =>
      new Request(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
      });

    // CROSS-STORE ATTACK 1: Store A's valid signed URL replayed with Store B's trx_id → 403 REFUSED.
    const crossTrx = await handleAutolarisCallback(
      db,
      postCb(cbUrlA, { trx_id: "TRX-B-2002", status: "PAID", amount: 225_000 }),
      cfgA.callbackHandle,
    );
    expect(crossTrx).toMatchObject({ kind: "refused", status: 403 });

    // CROSS-STORE ATTACK 2: Store B's signed ?cb= posted to Store A's handle → 401 REFUSED.
    const cbParamB = new URL(cbUrlB).searchParams.get("cb")!;
    const crossSig = await handleAutolarisCallback(
      db,
      postCb(`https://app.tokophi.com/api/public/pay/callback/autolaris/${cfgA.callbackHandle}?cb=${encodeURIComponent(cbParamB)}`, {
        trx_id: "TRX-B-2002",
        status: "PAID",
        amount: 225_000,
      }),
      cfgA.callbackHandle,
    );
    expect(crossSig).toMatchObject({ kind: "refused", status: 401 });

    // CROSS-STORE ATTACK 3: Store A's header secret posted with Store B's reff_id → 404 REFUSED.
    const crossHeader = await handleAutolarisCallback(
      db,
      postCb(
        `https://app.tokophi.com/api/public/pay/callback/autolaris/${cfgA.callbackHandle}`,
        { reff_id: orderBNumber, status: "PAID", amount: 225_000 },
        { "x-callback-token": cfgA.callbackSecret },
      ),
      cfgA.callbackHandle,
    );
    expect(crossHeader).toMatchObject({ kind: "refused", status: 404 });

    // LEGACY ?token= DOOR MUST BE REFUSED (401).
    const legacyToken = await handleAutolarisCallback(
      db,
      postCb(
        `https://app.tokophi.com/api/public/pay/callback/autolaris/${cfgA.callbackHandle}?token=${cfgA.callbackSecret}`,
        { trx_id: "TRX-A-1001", status: "PAID", amount: 150_000 },
      ),
      cfgA.callbackHandle,
    );
    expect(legacyToken).toMatchObject({ kind: "refused", status: 401 });

    // AMOUNT MISMATCH → IGNORED (payment stays menunggu).
    const badAmt = await handleAutolarisCallback(
      db,
      postCb(cbUrlA, { trx_id: "TRX-A-1001", status: "PAID", amount: 149_999 }),
      cfgA.callbackHandle,
    );
    expect(badAmt).toEqual({ kind: "ignored", reason: "amount mismatch" });

    // GENERIC / SHIPPING WORDING → IGNORED.
    const delivered = await handleAutolarisCallback(
      db,
      postCb(cbUrlA, { trx_id: "TRX-A-1001", status: "DELIVERED", amount: 150_000 }),
      cfgA.callbackHandle,
    );
    expect(delivered).toEqual({ kind: "ignored", reason: "non-terminal status" });

    // GENUINE PAID CALLBACK FOR STORE A → SETTLED ATOMICALLY, ZERO LEDGER ENTRIES.
    const validA = await handleAutolarisCallback(
      db,
      postCb(cbUrlA, { trx_id: "TRX-A-1001", reff_id: orderANumber, status: "PAID", amount: 150_000 }),
      cfgA.callbackHandle,
    );
    expect(validA).toMatchObject({
      kind: "settled",
      storeId: storeA,
      orderNumber: orderANumber,
      reffId: orderANumber,
      outcome: "paid",
      amountPaidIdr: 150_000,
    });
    if (validA.kind !== "settled") throw new Error("expected settled");

    const settled = await settlePluginPaymentCallback(db, "autolaris", validA);
    expect(settled).toEqual({ settled: true, paid: true, orderId: orderAId, orderNumber: orderANumber });

    // SQL read-back: Store A is paid & diproses with ZERO ledger entries; Store B is still untouched!
    const [rowA] = (await db.execute(sql`
      select o.status, o.financial_status, p.status as pay_status, p.paid_at,
             (select count(*)::int from ledger_entries l where l.store_id = ${storeA}) as ledger_count
        from orders o join payments p on p.order_id = o.id
       where o.id = ${orderAId}
    `)) as unknown as { status: string; financial_status: string; pay_status: string; paid_at: Date | null; ledger_count: number }[];
    expect(rowA).toMatchObject({ status: "diproses", financial_status: "dibayar", pay_status: "berhasil", ledger_count: 0 });
    expect(rowA?.paid_at).not.toBeNull();

    const [rowB] = (await db.execute(sql`
      select o.status, p.status as pay_status from orders o join payments p on p.order_id = o.id where o.id = ${orderBId}
    `)) as unknown as { status: string; pay_status: string }[];
    expect(rowB).toEqual({ status: "baru", pay_status: "menunggu" });

    // Duplicate replay → idempotent; late EXPIRED never downgrades `berhasil`.
    const replay = await settlePluginPaymentCallback(db, "autolaris", validA);
    expect(replay).toEqual({ settled: false, paid: false, reason: "already_paid" });

    const lateExp = await settlePluginPaymentCallback(db, "autolaris", { ...validA, outcome: "expired" });
    expect(lateExp).toEqual({ settled: false, paid: false, reason: "not_pending" });
  });

  it("reconciles 00/PAID via Advice strictly within expiry, marks broken_at on 401, and uninstall wipes everything", async () => {
    // 1. Advice 02/PENDING → asked=1, outcomes=[] (never settles).
    let adviceAuth = "";
    const pendingSweep = await sweepAutolarisStoreAdvice(db, storeB, {
      fetch: async (_url, init) => {
        adviceAuth = String((init?.headers as Record<string, string>)?.Authorization ?? "");
        return jsonResp({ rc: "02", ket: "PENDING", data: { awb: "" } });
      },
    });
    expect(pendingSweep).toEqual({ asked: 1, outcomes: [] });
    expect(adviceAuth).toBe("Bearer al_store_b_secret_key_2222");

    // 2. Advice 00/PAID AFTER expiry (or null expiry) → held for manual seller confirmation (2d3a937).
    await db.execute(sql`
      update payments set expires_at = now() - interval '1 hour' where order_id = ${orderBId}
    `);
    const postExpiry = await checkAutolarisOrderAdvice(db, storeB, orderBNumber, {
      fetch: async () => jsonResp({ rc: "00", ket: "PAID", data: { awb: "" } }),
    });
    expect(postExpiry.ok).toBe(true);
    if (postExpiry.ok) {
      expect(postExpiry.verdict.outcome).toBe("needs_manual");
      expect(postExpiry.settled).toBeUndefined();
    }
    const postExpirySweep = await sweepAutolarisStoreAdvice(db, storeB, {
      fetch: async () => jsonResp({ rc: "00", ket: "PAID", data: { awb: "" } }),
    });
    expect(postExpirySweep).toEqual({ asked: 1, outcomes: [] });

    // 3. Advice 00/PAID WITHIN expiry → produces a verified settled outcome for core to apply.
    await db.execute(sql`
      update payments set expires_at = now() + interval '2 hours' where order_id = ${orderBId}
    `);
    const inWindow = await sweepAutolarisStoreAdvice(db, storeB, {
      fetch: async () => jsonResp({ rc: "00", ket: "PAID", data: { awb: "" } }),
    });
    expect(inWindow.asked).toBe(1);
    expect(inWindow.outcomes).toHaveLength(1);
    expect(inWindow.outcomes[0]).toMatchObject({
      kind: "settled",
      storeId: storeB,
      orderNumber: orderBNumber,
      reffId: orderBNumber,
      outcome: "paid",
      externalId: "TRX-B-2002",
      amountPaidIdr: 225_000,
    });

    // 4. Key rejection during payment creation marks broken_at and hides channels for Store B only.
    await expect(
      createAutolarisStorePayment(
        db,
        storeB,
        {
          orderId: orderBId,
          orderNumber: orderBNumber,
          reffId: `${orderBNumber}-2`,
          amountIdr: 225_000,
          adminFeeIdr: 0,
          totalIdr: 225_000,
          customer: { name: "Pembeli B", phone: "628222222222", email: "b@example.invalid" },
        },
        "QRIS",
        { fetch: async () => jsonResp({ rc: "01", ket: "Unauthorized." }, 401) },
      ),
    ).rejects.toThrow();

    expect((await autolarisSettingsView(db, storeB)).brokenAt).not.toBeNull();
    expect(await listAutolarisPaymentMethods(db, storeB)).toEqual([]);
    // Store A is unaffected!
    expect((await listAutolarisPaymentMethods(db, storeA)).map((m) => m.code)).toEqual(["QRIS", "VABCA"]);

    // Syncing once the key works again clears broken_at cleanly.
    const synced = await syncAutolarisChannels(db, storeB, async () => jsonResp(SAMPLE_CHANNELS));
    expect(synced.ok).toBe(true);
    expect((await autolarisSettingsView(db, storeB)).brokenAt).toBeNull();
    expect((await listAutolarisPaymentMethods(db, storeB)).length).toBe(3);

    // Uninstall wipes store_plugins row and invalidates old callback handle.
    const oldHandle = (await loadAutolarisStore(db, storeB))!.callbackHandle;
    await uninstallPlugin(db, storeB, "autolaris");
    expect((await autolarisSettingsView(db, storeB)).installed).toBe(false);
    expect(await listAutolarisPaymentMethods(db, storeB)).toEqual([]);
    const afterUninstall = await handleAutolarisCallback(
      db,
      new Request(`https://app.tokophi.com/api/public/pay/callback/autolaris/${oldHandle}`, {
        method: "POST",
        body: JSON.stringify({ trx_id: "TRX-B-2002", status: "PAID", amount: 225_000 }),
      }),
      oldHandle,
    );
    expect(afterUninstall).toMatchObject({ kind: "refused", status: 404 });
  });
});
