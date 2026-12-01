import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres, { type Sql } from "postgres";
import { getAdChannels } from "./marketing";

// O-06 (REV-1130): real stores are provisioned with 0 `ad_channels` rows (only the demo seed
// inserts them). `getAdChannels()` must still return the 3 canonical channels (Meta, Google, TikTok)
// merged with real non-`batal` attributed orders so /pemasaran is usable on day one.

const h = vi.hoisted(() => ({
  storeId: "",
  tenant: null as unknown as <T>(
    fn: (db: PostgresJsDatabase, storeId: string) => Promise<T>,
  ) => Promise<T>,
}));

vi.mock("server-only", () => ({}));
vi.mock("@tokophi/db", async () => ({ schema: await import("@tokophi/db/schema") }));
vi.mock("@/lib/tenant", () => ({
  withCurrentTenant: <T>(fn: (db: PostgresJsDatabase, storeId: string) => Promise<T>) =>
    h.tenant(fn),
}));

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
let client: Sql;
let db: PostgresJsDatabase;

beforeAll(() => {
  if (!URL) return;
  client = postgres(URL, { max: 4 });
  db = drizzle(client, { casing: "snake_case" });
  h.tenant = async <T>(fn: (tenantDb: PostgresJsDatabase, storeId: string) => Promise<T>) =>
    db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.store_id', ${h.storeId}, true)`);
      await tx.execute(sql`set local role tokophi_app`);
      return fn(tx as unknown as PostgresJsDatabase, h.storeId);
    });
});

afterAll(async () => {
  if (client) await client.end();
});

suite("O-06: getAdChannels on a real store with 0 ad_channels rows (real PostgreSQL)", () => {
  it("returns all 3 canonical channels and counts non-batal attributed orders", async () => {
    const token = randomUUID().slice(0, 8);
    const [account] = (await db.execute(
      sql`insert into accounts (name) values (${`O06 ${token}`}) returning id`,
    )) as unknown as { id: string }[];
    const [store] = (await db.execute(sql`
      insert into stores (account_id, name, slug)
      values (${account.id}, ${`O06 ${token}`}, ${`o06-${token}`}) returning id`)) as unknown as {
      id: string;
    }[];
    h.storeId = store.id;

    try {
      await db.execute(sql`
        insert into orders (store_id, number, status, financial_status, channel, total_idr, tax_idr)
        values
          (${store.id}, ${`M1-${token}`}, 'selesai', 'dibayar', 'meta_ads', 220000, 20000),
          (${store.id}, ${`M2-${token}`}, 'batal',   'pending', 'meta_ads', 500000, 0),
          (${store.id}, ${`T1-${token}`}, 'diproses','dibayar', 'tiktok_ads', 150000, 0)
      `);

      const channels = await getAdChannels();
      expect(channels.map((c) => c.key)).toEqual(["meta", "google", "tiktok"]);
      expect(channels[0]).toMatchObject({ key: "meta", name: "Meta Ads", orders: 1, revenue: 200000 });
      expect(channels[1]).toMatchObject({ key: "google", name: "Google Ads", orders: 0, revenue: 0 });
      expect(channels[2]).toMatchObject({ key: "tiktok", name: "TikTok Ads", orders: 1, revenue: 150000 });
    } finally {
      await db.execute(sql`delete from orders where store_id = ${store.id}`);
      await db.execute(sql`delete from stores where id = ${store.id}`);
      await db.execute(sql`delete from accounts where id = ${account.id}`);
    }
  });
});
