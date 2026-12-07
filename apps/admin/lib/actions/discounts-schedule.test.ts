import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres, { type Sql } from "postgres";
import { createDiscount, updateDiscount } from "./discounts";

// O-05 (UI-REVIEW-1116, fixed 2026-12-07): the voucher editor's "Aktif / Terjadwal" toggle did nothing on
// an existing voucher — `starts_at` was never written on update, and every reader decides "live" from the
// dates. A scheduled voucher switched to "Aktif" stayed in the future; "Terjadwal" on a live one stayed
// live. And a NEW scheduled voucher started at a hidden now + 2 days. These drive the real action
// against Postgres under RLS and read the row back.

const h = vi.hoisted(() => ({
  storeId: "",
  tenant: null as unknown as <T>(storeId: string, fn: (db: PostgresJsDatabase) => Promise<T>) => Promise<T>,
}));
vi.mock("@tokophi/db", async () => ({ schema: await import("@tokophi/db/schema") }));
vi.mock("@/lib/rbac", () => ({
  requireCapability: async (capability: string) => {
    if (capability !== "discounts:write") throw new Error(`unexpected capability: ${capability}`);
    return { storeId: h.storeId };
  },
}));
vi.mock("@/lib/tenant", () => ({
  withTenant: <T>(storeId: string, fn: (db: PostgresJsDatabase) => Promise<T>) => h.tenant(storeId, fn),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
let client: Sql;
let db: PostgresJsDatabase;
const DAY = 86_400_000;

beforeAll(() => {
  if (!URL) return;
  client = postgres(URL, { max: 4 });
  db = drizzle(client, { casing: "snake_case" });
  h.tenant = async <T>(storeId: string, fn: (tenantDb: PostgresJsDatabase) => Promise<T>) =>
    db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.store_id', ${storeId}, true)`);
      await tx.execute(sql`set local role tokophi_app`);
      return fn(tx as unknown as PostgresJsDatabase);
    });
});
afterAll(async () => {
  if (client) await client.end();
});

async function mkStore(): Promise<string> {
  const [account] = await client<{ id: string }[]>`insert into accounts (name) values (${`Disc ${randomUUID()}`}) returning id`;
  const [store] = await client<{ id: string }[]>`
    insert into stores (account_id, name, slug) values (${account.id}, 'Disc Store', ${`disc-${randomUUID()}`}) returning id`;
  return store.id;
}
const startsAt = async (id: string) =>
  new Date((await client<{ s: string | Date }[]>`select starts_at as s from discounts where id = ${id}`)[0].s).getTime();
const base = { type: "persen" as const, value: 10, limit: null, period: 30 };

suite("voucher schedule follows the status the merchant picks (O-05)", () => {
  it("a new scheduled voucher starts in the days the merchant typed, not a hidden 2", async () => {
    h.storeId = await mkStore();
    const id = await createDiscount({ ...base, code: `SCH${randomUUID().slice(0, 6)}`, status: "terjadwal", startsIn: 5 });
    const days = (await startsAt(id) - Date.now()) / DAY;
    expect(days).toBeGreaterThan(4.9);
    expect(days).toBeLessThan(5.1);
  });

  it("switching a scheduled voucher to Aktif starts it now", async () => {
    h.storeId = await mkStore();
    const id = await createDiscount({ ...base, code: `ACT${randomUUID().slice(0, 6)}`, status: "terjadwal", startsIn: 3 });
    expect(await startsAt(id)).toBeGreaterThan(Date.now());
    await updateDiscount(id, { ...base, code: `ACT${id.slice(0, 6)}`, status: "aktif", period: 0 });
    expect(await startsAt(id)).toBeLessThanOrEqual(Date.now());
  });

  it("switching a live voucher to Terjadwal moves its start into the future; a plain edit leaves it alone", async () => {
    h.storeId = await mkStore();
    const code = `LIV${randomUUID().slice(0, 6)}`;
    const id = await createDiscount({ ...base, code, status: "aktif" });
    const before = await startsAt(id);
    await updateDiscount(id, { ...base, code, status: "aktif", value: 15, period: 0 });
    expect(await startsAt(id)).toBe(before); // an edit changes the discount, not its schedule
    await updateDiscount(id, { ...base, code, status: "terjadwal", startsIn: 2, period: 0 });
    expect(await startsAt(id)).toBeGreaterThan(Date.now() + DAY);
  });
});
