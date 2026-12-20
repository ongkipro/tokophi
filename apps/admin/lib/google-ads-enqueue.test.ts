import { randomUUID, generateKeyPairSync } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres from "postgres";
import type { Sql } from "postgres";

// TRACK-ENGINE T1: the Google Ads server row is queued ONLY when this deployment has TokoΦ's service
// account AND the Seller entered both Ads ids — independent of the GA4 Measurement Protocol switch —
// once per order (its own `:ads` id keeps the unique key honest), and never for a dormant setup, so a
// feature nobody can use never shows up as failures.
const URL = process.env.TEST_DATABASE_URL;
const h = vi.hoisted(() => ({ db: null as unknown as PostgresJsDatabase }));
vi.mock("server-only", () => ({}));
vi.mock("@tokophi/db", async () => ({
  schema: await import("@tokophi/db/schema"),
  get db() {
    return h.db;
  },
}));

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const CREDS = JSON.stringify({ client_email: "ads@example.iam.gserviceaccount.com", private_key: privateKey });

const suite = URL ? describe : describe.skip;
let client: Sql;
let events: typeof import("./tracking-events");
let storeId = "";
let accountId = "";

beforeAll(async () => {
  if (!URL) return;
  client = postgres(URL, { max: 4 });
  h.db = drizzle(client, { casing: "snake_case" });
  events = await import("./tracking-events");
});
beforeEach(async () => {
  if (!URL) return;
  const f = `adsq-${randomUUID()}`;
  const [a] = (await h.db.execute(sql`insert into accounts (name) values (${f}) returning id`)) as unknown as { id: string }[];
  const [s] = (await h.db.execute(sql`insert into stores (account_id, name, slug) values (${a.id}, ${f}, ${f}) returning id`)) as unknown as { id: string }[];
  storeId = s.id;
  accountId = a.id;
});
afterEach(async () => {
  delete process.env.GOOGLE_ADS_DM_CREDENTIALS;
  if (!URL || !storeId) return;
  await h.db.execute(sql`delete from store_tracking_channels where store_id = ${storeId}`).catch(() => {});
  await h.db.execute(sql`delete from tracking_event_deliveries where store_id = ${storeId}`).catch(() => {});
  await h.db.execute(sql`delete from orders where store_id = ${storeId}`).catch(() => {});
  await h.db.execute(sql`delete from stores where id = ${storeId}`).catch(() => {});
  await h.db.execute(sql`delete from accounts where id = ${accountId}`).catch(() => {});
});
afterAll(async () => {
  if (client) await client.end();
});

async function order(): Promise<{ id: string; number: string }> {
  const number = `A-${randomUUID().slice(0, 8)}`;
  const [o] = (await h.db.execute(sql`
    insert into orders (store_id, number, status, subtotal_idr, total_idr, ship_phone)
    values (${storeId}, ${number}, 'baru'::order_status, 100000, 100000, '6281234567890') returning id`)) as unknown as { id: string }[];
  return { id: o.id, number };
}
async function googleRow(ads: { customer: string | null; action: string | null }) {
  await h.db.execute(sql`
    insert into store_tracking_channels (store_id, channel, enabled, pixel_id, ads_customer_id, ads_conversion_action_id)
    values (${storeId}, 'google'::ad_channel_key, false, null, ${ads.customer}, ${ads.action})`);
}
const rows = () =>
  h.db.execute(sql`select channel::text, event_name, event_id from tracking_event_deliveries where store_id = ${storeId} order by event_name`) as unknown as Promise<
    { channel: string; event_name: string; event_id: string }[]
  >;

suite("enqueuePurchase → Google Ads server row", () => {
  it("queues one AdsPurchase row per order when credentials and both ids are set", async () => {
    process.env.GOOGLE_ADS_DM_CREDENTIALS = CREDS;
    await googleRow({ customer: "1234567890", action: "987654321" });
    const o = await order();
    await events.enqueuePurchase(storeId, o.id);
    await events.enqueuePurchase(storeId, o.id); // a retry / double submit
    expect(await rows()).toEqual([{ channel: "google", event_name: "AdsPurchase", event_id: `purchase:${o.number}:ads` }]);
  });

  it("queues nothing while the deployment has no service account", async () => {
    await googleRow({ customer: "1234567890", action: "987654321" });
    const o = await order();
    await events.enqueuePurchase(storeId, o.id);
    expect(await rows()).toEqual([]);
  });

  it("queues nothing with only one of the two ids", async () => {
    process.env.GOOGLE_ADS_DM_CREDENTIALS = CREDS;
    await googleRow({ customer: "1234567890", action: null });
    const o = await order();
    await events.enqueuePurchase(storeId, o.id);
    expect(await rows()).toEqual([]);
  });
});
