import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres from "postgres";
import type { Sql } from "postgres";
import { sharePct } from "./engine-keys";

// TRACK-ENGINE T2: the Pemasaran "Kesehatan konversi" panel. Its numbers must reconcile with the rows:
// web orders only (a Seller-recorded order is not a conversion), the 7-day window, held prepaid rows
// counted as held (not failed, not pending), match keys counted per delivery, and nothing from
// another store — run under the restricted role, as the page runs it.
const URL = process.env.TEST_DATABASE_URL;
const h = vi.hoisted(() => ({ db: null as unknown as PostgresJsDatabase }));

vi.mock("server-only", () => ({}));
vi.mock("@tokophi/db", async () => ({
  schema: await import("@tokophi/db/schema"),
  get db() {
    return h.db;
  },
}));
vi.mock("@/lib/tenant", () => ({ withCurrentTenant: vi.fn(), withTenant: vi.fn() }));
vi.mock("@/lib/crypto", () => ({ decryptSecret: vi.fn(), secretScope: vi.fn() }));

describe("sharePct", () => {
  it("is a whole percent, and null (rendered —) when there is nothing to divide by", () => {
    expect(sharePct(1, 3)).toBe(33);
    expect(sharePct(2, 3)).toBe(67);
    expect(sharePct(0, 5)).toBe(0);
    expect(sharePct(0, 0)).toBeNull();
  });
});

const suite = URL ? describe : describe.skip;
let client: Sql;
let data: typeof import("./data/tracking");
const made: { stores: string[]; accounts: string[] } = { stores: [], accounts: [] };

async function makeStore(): Promise<string> {
  const fixture = `eng-${randomUUID()}`;
  const [a] = (await h.db.execute(sql`insert into accounts (name) values (${fixture}) returning id`)) as unknown as { id: string }[];
  const [s] = (await h.db.execute(sql`insert into stores (account_id, name, slug) values (${a.id}, ${fixture}, ${fixture}) returning id`)) as unknown as { id: string }[];
  made.accounts.push(a.id);
  made.stores.push(s.id);
  return s.id;
}

async function order(storeId: string, o: { daysAgo?: number; source?: string; customerId?: string | null; phone?: string | null } = {}): Promise<string> {
  const [row] = (await h.db.execute(sql`
    insert into orders (store_id, number, status, subtotal_idr, total_idr, placed_at, source, customer_id, ship_phone)
    values (${storeId}, ${"E-" + randomUUID().slice(0, 8)}, 'baru'::order_status, 100000, 100000,
            now() - make_interval(days => ${o.daysAgo ?? 0}), ${o.source ?? "storefront"}, ${o.customerId ?? null}, ${o.phone ?? null})
    returning id`)) as unknown as { id: string }[];
  return row.id;
}

async function delivery(storeId: string, orderId: string, channel: string, status: string, client: Record<string, string> = {}, held = false, ads = false, eventId?: string) {
  await h.db.execute(sql`
    insert into tracking_event_deliveries (store_id, channel, event_name, event_id, order_id, status, next_attempt_at, payload)
    values (${storeId}, ${channel}::ad_channel_key, ${ads ? "AdsPurchase" : "Purchase"}, ${eventId ?? "purchase:" + orderId + (ads ? ":ads" : "")}, ${orderId},
            ${status}::tracking_delivery_status,
            ${held ? sql`'2126-01-01T00:00:00Z'::timestamptz` : sql`now()`},
            ${JSON.stringify({ client })}::jsonb)`);
}

beforeAll(async () => {
  if (!URL) return;
  client = postgres(URL, { max: 4 });
  h.db = drizzle(client, { casing: "snake_case" });
  data = await import("./data/tracking");
});

beforeEach(() => {
  made.stores = [];
  made.accounts = [];
});

afterEach(async () => {
  if (!URL) return;
  for (const id of made.stores) {
    await h.db.execute(sql`delete from tracking_event_deliveries where store_id = ${id}`).catch(() => {});
    await h.db.execute(sql`delete from orders where store_id = ${id}`).catch(() => {});
    await h.db.execute(sql`delete from customers where store_id = ${id}`).catch(() => {});
    await h.db.execute(sql`delete from stores where id = ${id}`).catch(() => {});
  }
  for (const id of made.accounts) await h.db.execute(sql`delete from accounts where id = ${id}`).catch(() => {});
});

afterAll(async () => {
  if (client) await client.end();
});

/** The page's path: a tenant transaction under the restricted role. */
function asTenant<T>(storeId: string, fn: (db: PostgresJsDatabase) => Promise<T>): Promise<T> {
  return h.db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.store_id', ${storeId}, true)`);
    await tx.execute(sql`set local role tokophi_app`);
    return fn(tx as unknown as PostgresJsDatabase);
  });
}

suite("engineSummaryIn", () => {
  it("reconciles web orders, statuses and match keys for this store only", async () => {
    const storeId = await makeStore();
    const other = await makeStore();
    const [cust] = (await h.db.execute(sql`
      insert into customers (store_id, name, email) values (${storeId}, 'Pembeli', 'a@example.test') returning id`)) as unknown as { id: string }[];

    const o1 = await order(storeId, { customerId: cust.id, phone: "6281234567890" });
    const o2 = await order(storeId, { phone: "6281234567891" });
    const o3 = await order(storeId);
    const sellerOrder = await order(storeId, { source: "seller" }); // hand-recorded: not a website order
    const old = await order(storeId, { daysAgo: 10 }); // outside the window

    await delivery(storeId, o1, "meta", "succeeded", { fbp: "fb.1.1.1", fbc: "fb.1.1.abc" });
    await delivery(storeId, o2, "meta", "dead_letter", { fbp: "fb.1.1.2" });
    await delivery(storeId, o3, "meta", "queued", {}, true); // prepaid, waiting on payment
    await delivery(storeId, o1, "google", "succeeded", { gaClientId: "1.2", gbraid: "xyz" });
    await delivery(storeId, o2, "google", "queued", { gaClientId: "1.3" });
    // Google Ads server rows share the google channel and must land in their own column (T1).
    await delivery(storeId, o1, "google", "succeeded", { gaClientId: "1.2", gclid: "g1" }, false, true);
    await delivery(storeId, o2, "google", "dead_letter", {}, false, true);
    // An old row: created 10 days ago, so outside the window.
    await delivery(storeId, old, "tiktok", "succeeded", { ttp: "t" });
    await h.db.execute(sql`update tracking_event_deliveries set created_at = now() - interval '10 days' where order_id = ${old}`);
    // Counted by the ORDER, not the row (review 2026-12-20): a row backfilled TODAY for the 10-day-old
    // order, and a row on the seller-recorded one, would read "N of 3" with N > 3 otherwise.
    await delivery(storeId, old, "tiktok", "succeeded", { ttp: "t" }, false, false, "purchase:old-backfill");
    await delivery(storeId, sellerOrder, "tiktok", "succeeded", { ttp: "s" });
    // Another store's row must never be counted here.
    const foreign = await order(other, { phone: "6281111111111" });
    await delivery(other, foreign, "meta", "succeeded", { fbp: "x", fbc: "y" });

    const since = new Date(Date.now() - 7 * 24 * 3600_000);
    const s = await asTenant(storeId, (db) => data.engineSummaryIn(db as never, storeId, since));

    expect(s.webOrders).toBe(3);
    expect(s.channels.meta).toMatchObject({ queuedTotal: 3, succeeded: 1, failed: 1, held: 1, pending: 0 });
    expect(s.channels.meta.keys).toEqual({ fbp: 2, fbc: 1, email: 1, phone: 2 });
    expect(s.channels.google).toMatchObject({ queuedTotal: 2, succeeded: 1, failed: 0, held: 0, pending: 1 });
    expect(s.channels.google.keys).toEqual({ gaClientId: 2, gclid: 1, email: 1, phone: 2 });
    expect(s.channels["google-ads"]).toMatchObject({ queuedTotal: 2, succeeded: 1, failed: 1, held: 0, pending: 0 });
    expect(s.channels["google-ads"].keys).toEqual({ gclid: 1, email: 1, phone: 2 });
    expect(s.channels.tiktok.queuedTotal).toBe(0);
  });
});
