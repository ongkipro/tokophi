import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres from "postgres";
import type { Sql } from "postgres";

// TRACK-ENGINE T1: the tracking cron hands a Google Ads server row (event `AdsPurchase`) to the Data
// Manager sender with the Seller's two ids and the ORDER NUMBER — never to GA4 Measurement Protocol —
// while the google GA4 row of the same order still goes to GA4. The whole tick runs inside a
// transaction that is rolled back, so it cannot disturb other suites' rows in the shared test DB.
const URL = process.env.TEST_DATABASE_URL;
const h = vi.hoisted(() => ({
  db: null as unknown as PostgresJsDatabase,
  ads: vi.fn(async () => ({ ok: true, retryable: false })),
  ga4: vi.fn(async () => ({ ok: true, retryable: false })),
}));
vi.mock("server-only", () => ({}));
vi.mock("@tokophi/db", async () => ({
  schema: await import("@tokophi/db/schema"),
  get db() {
    return h.db;
  },
}));
vi.mock("@/lib/cron-auth", () => ({ cronAuthorized: () => true }));
vi.mock("@/app/api/cron/record-run", () => ({ recordCronRun: vi.fn(), cronIntervalSec: () => 60 }));
vi.mock("@/lib/crypto", () => ({ decryptSecret: () => "api-secret", secretScope: () => "scope" }));
vi.mock("@/lib/data/domain", () => ({ systemDomainFor: (s: string) => `${s}.example.test` }));
vi.mock("@/lib/capi", async () => {
  const sanitize = await import("@/lib/capi-sanitize");
  return { sanitize: sanitize.sanitize, sendGa4Purchase: h.ga4, sendMetaPurchase: vi.fn(), sendTiktokPurchase: vi.fn() };
});
vi.mock("@/lib/google-ads-server", () => ({ adsCredentials: () => null, sendGoogleAdsPurchase: h.ads }));

const suite = URL ? describe : describe.skip;
let client: Sql;

beforeAll(async () => {
  if (!URL) return;
  client = postgres(URL, { max: 2 });
});
afterAll(async () => {
  if (client) await client.end();
});

class Rollback extends Error {}

suite("cron/tracking-events → Google Ads server rows", () => {
  it("sends AdsPurchase to the Data Manager sender and the GA4 row to GA4", async () => {
    const root = drizzle(client, { casing: "snake_case" });
    const seen: { adsStatus?: string; ga4Status?: string } = {};
    await root
      .transaction(async (tx) => {
        h.db = tx as unknown as PostgresJsDatabase;
        const f = `adsc-${randomUUID()}`;
        const [a] = (await tx.execute(sql`insert into accounts (name) values (${f}) returning id`)) as unknown as { id: string }[];
        const [s] = (await tx.execute(sql`insert into stores (account_id, name, slug) values (${a.id}, ${f}, ${f}) returning id`)) as unknown as { id: string }[];
        await tx.execute(sql`
          insert into store_tracking_channels (store_id, channel, enabled, pixel_id, capi_enabled, capi_token_ciphertext, ads_customer_id, ads_conversion_action_id)
          values (${s.id}, 'google', true, 'G-ABCD123456', true, 'cipher', '1234567890', '987654321')`);
        const [o] = (await tx.execute(sql`
          insert into orders (store_id, number, status, subtotal_idr, total_idr, ship_phone)
          values (${s.id}, 'TP-ADS-1', 'baru'::order_status, 100000, 100000, '6281234567890') returning id`)) as unknown as { id: string }[];
        const payload = JSON.stringify({ value: 100000, goods: 100000, currency: "IDR", orderNumber: "TP-ADS-1", occurredAt: new Date().toISOString(), client: { gclid: "g-1" } });
        // Due a year ago, so this tick's claim (oldest due first) reaches them before anything else.
        await tx.execute(sql`
          insert into tracking_event_deliveries (store_id, channel, event_name, event_id, order_id, next_attempt_at, payload) values
            (${s.id}, 'google', 'AdsPurchase', 'purchase:TP-ADS-1:ads', ${o.id}, now() - interval '365 days', ${payload}::jsonb),
            (${s.id}, 'google', 'Purchase', 'purchase:TP-ADS-1', ${o.id}, now() - interval '365 days', ${payload}::jsonb)`);

        const { GET } = await import("@/app/api/cron/tracking-events/route");
        const res = await GET(new Request("http://localhost/api/cron/tracking-events") as never);
        expect(res.status).toBe(200);

        const adsCalls = h.ads.mock.calls.filter((c) => (c as unknown as [{ event: { orderNumber: string } }])[0].event.orderNumber === "TP-ADS-1");
        expect(adsCalls).toHaveLength(1);
        expect((adsCalls[0] as unknown as [Record<string, unknown>])[0]).toMatchObject({
          customerId: "1234567890",
          conversionActionId: "987654321",
          event: { orderNumber: "TP-ADS-1", identity: { phone: "6281234567890" }, client: { gclid: "g-1" } },
        });
        const ga4Calls = h.ga4.mock.calls.filter((c) => (c as unknown as [{ event: { orderNumber: string } }])[0].event.orderNumber === "TP-ADS-1");
        expect(ga4Calls).toHaveLength(1);

        const rows = (await tx.execute(sql`select event_name, status::text from tracking_event_deliveries where order_id = ${o.id}`)) as unknown as { event_name: string; status: string }[];
        seen.adsStatus = rows.find((r) => r.event_name === "AdsPurchase")?.status;
        seen.ga4Status = rows.find((r) => r.event_name === "Purchase")?.status;
        throw new Rollback();
      })
      .catch((e) => {
        if (!(e instanceof Rollback)) throw e;
      });
    expect(seen).toEqual({ adsStatus: "succeeded", ga4Status: "succeeded" });
  });
});
