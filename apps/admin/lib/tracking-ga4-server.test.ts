import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres from "postgres";
import type { Sql } from "postgres";
import { isGa4Id } from "./gtm";

// The google row's tag id may be Google Ads alone (`AW-…`, MKT-PLATFORM-1220). Its server path is GA4
// Measurement Protocol, which answers 204 to ANY measurement_id — so an `AW-` id there would be marked
// "terkirim" while nothing is recorded anywhere. Both the save (setTrackingChannel) and the sink
// (enqueuePurchase) refuse it; Meta/TikTok are untouched.
const URL = process.env.TEST_DATABASE_URL;
const h = vi.hoisted(() => ({ storeId: "", accountId: "", db: null as unknown as PostgresJsDatabase, tenant: null as unknown as <T>(s: string, fn: (db: PostgresJsDatabase) => Promise<T>) => Promise<T> }));

vi.mock("server-only", () => ({}));
vi.mock("@tokophi/db", async () => ({
  schema: await import("@tokophi/db/schema"),
  get db() { return h.db; },
}));
vi.mock("@/lib/rbac", () => ({ requireCapability: async () => ({ storeId: h.storeId }) }));
vi.mock("@/lib/tenant", () => ({ withTenant: <T>(s: string, fn: (db: PostgresJsDatabase) => Promise<T>) => h.tenant(s, fn) }));
vi.mock("@/lib/capi", () => ({ probeGa4: vi.fn(), probeMeta: vi.fn(), probeTiktok: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describe("isGa4Id", () => {
  it("accepts a GA4 Measurement ID and nothing else", () => {
    for (const ok of ["G-ABC1234567", " g-abcd1234 "]) expect(isGa4Id(ok)).toBe(true);
    for (const no of ["AW-123456789", "GTM-ABC1234", "", "G-", "UA-1234-1"]) expect(isGa4Id(no)).toBe(false);
  });
});

const suite = URL ? describe : describe.skip;
let client: Sql;
let actions: typeof import("./actions/tracking");
let events: typeof import("./tracking-events");

beforeAll(async () => {
  if (!URL) return;
  client = postgres(URL, { max: 4 });
  h.db = drizzle(client, { casing: "snake_case" });
  h.tenant = (storeId, fn) =>
    h.db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.store_id', ${storeId}, true)`);
      await tx.execute(sql`set local role tokophi_app`);
      return fn(tx as unknown as PostgresJsDatabase);
    });
  actions = await import("./actions/tracking");
  events = await import("./tracking-events");
});

beforeEach(async () => {
  if (!URL) return;
  const fixture = `ga4s-${randomUUID()}`;
  const [account] = (await h.db.execute(sql`insert into accounts (name) values (${fixture}) returning id`)) as unknown as { id: string }[];
  const [store] = (await h.db.execute(sql`insert into stores (account_id, name, slug) values (${account.id}, ${fixture}, ${fixture}) returning id`)) as unknown as { id: string }[];
  h.storeId = store.id;
  h.accountId = account.id;
});

// The channel rows carry a (dummy) token ciphertext, and `seed-guard.test.ts` counts every stored
// CAPI token in this shared test database — so this file leaves none behind.
afterEach(async () => {
  if (!URL || !h.storeId) return;
  const id = h.storeId;
  // Token rows first, each statement on its own, so one failing cannot strand the ciphertext.
  await h.db.execute(sql`delete from store_tracking_channels where store_id = ${id}`).catch(() => {});
  await h.db.execute(sql`delete from tracking_event_deliveries where store_id = ${id}`).catch(() => {});
  await h.db.execute(sql`delete from orders where store_id = ${id}`).catch(() => {});
  await h.db.execute(sql`delete from platform_activity where store_id = ${id}`).catch(() => {});
  await h.db.execute(sql`delete from stores where id = ${id}`).catch(() => {});
  await h.db.execute(sql`delete from accounts where id = ${h.accountId}`).catch(() => {});
});

afterAll(async () => {
  if (client) await client.end();
});

// A channel row as a Seller could have left it, written directly (the save refuses this shape now —
// the sink must hold on its own for a row that predates that rule).
const channel = (ch: string, pixelId: string) =>
  h.db.execute(sql`insert into store_tracking_channels (store_id, channel, enabled, pixel_id, capi_enabled, capi_token_ciphertext)
    values (${h.storeId}, ${ch}::ad_channel_key, true, ${pixelId}, true, 'cipher')`);
const order = async () =>
  ((await h.db.execute(sql`insert into orders (store_id, number, status, subtotal_idr, total_idr) values (${h.storeId}, ${"G-" + randomUUID().slice(0, 8)}, 'baru'::order_status, 100000, 100000) returning id`)) as unknown as { id: string }[])[0].id;
const queued = async () =>
  ((await h.db.execute(sql`select channel::text from tracking_event_deliveries where store_id = ${h.storeId} order by 1`)) as unknown as { channel: string }[]).map((r) => r.channel);

suite("google server path needs a GA4 id (real Postgres)", () => {
  it("setTrackingChannel refuses Measurement Protocol on an Ads-only tag, and accepts it with a G- id", async () => {
    const adsOnly = await actions.setTrackingChannel({ channel: "google", enabled: true, pixelId: "AW-123456789", adsSendTo: "AW-123456789/AbCdEf12", capiEnabled: true, testEventCode: "" });
    expect(adsOnly.ok).toBe(false);
    expect(adsOnly.error).toMatch(/Measurement ID GA4/);
    // Ads alone with the server path off is a normal, valid setup.
    expect((await actions.setTrackingChannel({ channel: "google", enabled: true, pixelId: "AW-123456789", adsSendTo: "AW-123456789/AbCdEf12", capiEnabled: false, testEventCode: "" })).ok).toBe(true);
    // …and a GA4 id keeps the server path available.
    // (MP also needs a stored secret; written directly, as the cipher format is not under test here.)
    await h.db.execute(sql`update store_tracking_channels set capi_token_ciphertext = 'cipher' where store_id = ${h.storeId} and channel = 'google'`);
    expect((await actions.setTrackingChannel({ channel: "google", enabled: true, pixelId: "G-ABCD123456", capiEnabled: true, testEventCode: "" })).ok).toBe(true);
    const [r] = (await h.db.execute(sql`select pixel_id, capi_enabled from store_tracking_channels where store_id = ${h.storeId} and channel = 'google'`)) as unknown as { pixel_id: string; capi_enabled: boolean }[];
    expect(r).toEqual({ pixel_id: "G-ABCD123456", capi_enabled: true });
  });

  it("enqueuePurchase queues no google delivery for an AW- tag, but does for G- and for meta", async () => {
    await channel("google", "AW-123456789");
    await channel("meta", "1023456789012345");
    await events.enqueuePurchase(h.storeId, await order());
    expect(await queued()).toEqual(["meta"]);

    // A bare `G-` is not a Measurement ID either.
    await h.db.execute(sql`update store_tracking_channels set pixel_id = 'G-' where store_id = ${h.storeId} and channel = 'google'`);
    await h.db.execute(sql`delete from tracking_event_deliveries where store_id = ${h.storeId}`);
    await events.enqueuePurchase(h.storeId, await order());
    expect(await queued()).toEqual(["meta"]);

    await h.db.execute(sql`update store_tracking_channels set pixel_id = ' G-ABCD123456' where store_id = ${h.storeId} and channel = 'google'`);
    await h.db.execute(sql`delete from tracking_event_deliveries where store_id = ${h.storeId}`);
    await events.enqueuePurchase(h.storeId, await order());
    expect(await queued()).toEqual(["google", "meta"].sort());
  });
});
