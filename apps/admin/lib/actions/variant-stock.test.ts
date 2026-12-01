import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres, { type Sql } from "postgres";
import { updateProduct } from "./products";

// O-12 (REV-1130): variant product stock updates persisted via `updateProduct` must update the
// targeted variant's `inventory_levels.available` when `loadedStock` matches, while still refusing
// stale concurrent edits (O-04 compare-and-set).

const h = vi.hoisted(() => ({
  storeId: "",
  tenant: null as unknown as <T>(
    storeId: string,
    fn: (db: PostgresJsDatabase) => Promise<T>,
  ) => Promise<T>,
}));

vi.mock("@tokophi/db", async () => ({ schema: await import("@tokophi/db/schema") }));
vi.mock("@/lib/rbac", () => ({
  requireCapability: async () => ({ storeId: h.storeId }),
}));
vi.mock("@/lib/tenant", () => ({
  withTenant: <T>(storeId: string, fn: (db: PostgresJsDatabase) => Promise<T>) =>
    h.tenant(storeId, fn),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
let client: Sql;
let db: PostgresJsDatabase;

beforeAll(() => {
  if (!URL) return;
  client = postgres(URL, { max: 4 });
  db = drizzle(client, { casing: "snake_case" });
  h.tenant = async <T>(storeId: string, fn: (tenantDb: PostgresJsDatabase) => Promise<T>) =>
    db.transaction(async (tx) => {
      if (storeId !== h.storeId) throw new Error("action escaped its authenticated store");
      await tx.execute(sql`select set_config('app.store_id', ${storeId}, true)`);
      await tx.execute(sql`set local role tokophi_app`);
      return fn(tx as unknown as PostgresJsDatabase);
    });
});

afterAll(async () => {
  if (client) await client.end();
});

suite("O-12: variant stock persistence + CAS protection (real PostgreSQL)", () => {
  it("persists a targeted variant stock change and rejects stale loadedStock", async () => {
    const token = randomUUID().slice(0, 8);
    const [account] = (await db.execute(
      sql`insert into accounts (name) values (${`O12 ${token}`}) returning id`,
    )) as unknown as { id: string }[];
    const [store] = (await db.execute(sql`
      insert into stores (account_id, name, slug)
      values (${account.id}, ${`O12 ${token}`}, ${`o12-${token}`}) returning id`)) as unknown as {
      id: string;
    }[];
    const [loc] = (await db.execute(sql`
      insert into locations (store_id, name, is_default)
      values (${store.id}, 'Gudang Utama', true) returning id`)) as unknown as { id: string }[];
    const [prod] = (await db.execute(sql`
      insert into products (store_id, title, handle, number, has_variants, status)
      values (${store.id}, 'Kaos Varian', ${`kaos-${token}`}, 1, true, 'active') returning id`)) as unknown as {
      id: string;
    }[];
    const [vS] = (await db.execute(sql`
      insert into product_variants (product_id, store_id, title, position, seq, option1, price_idr)
      values (${prod.id}, ${store.id}, 'S', 0, 1, 'S', 120000) returning id`)) as unknown as {
      id: string;
    }[];
    const [vM] = (await db.execute(sql`
      insert into product_variants (product_id, store_id, title, position, seq, option1, price_idr)
      values (${prod.id}, ${store.id}, 'M', 1, 2, 'M', 135000) returning id`)) as unknown as {
      id: string;
    }[];
    await db.execute(sql`
      insert into inventory_levels (variant_id, location_id, available)
      values (${vS.id}, ${loc.id}, 10), (${vM.id}, ${loc.id}, 20)`);
    h.storeId = store.id;

    try {
      // Update M from 20 -> 35 while leaving S unchanged at 10 (with matching loadedStock)
      await updateProduct(prod.id, {
        name: "Kaos Varian",
        description: "",
        category: "",
        handle: `kaos-${token}`,
        price: 120000,
        status: "active",
        stock: 0,
        loadedStock: 10,
        options: [{ name: "Ukuran", values: ["S", "M"] }],
        variants: [
          { option1: "S", price: 120000, stock: 10, loadedStock: 10 },
          { option1: "M", price: 135000, stock: 35, loadedStock: 20 },
        ],
      });

      const levels = (await db.execute(sql`
        select pv.option1, il.available
        from inventory_levels il
        join product_variants pv on pv.id = il.variant_id
        where pv.product_id = ${prod.id}
        order by pv.position asc
      `)) as unknown as { option1: string; available: number }[];
      expect(levels).toEqual([
        { option1: "S", available: 10 },
        { option1: "M", available: 35 },
      ]);

      // Stale loadedStock (20 instead of 35) must refuse and roll back.
      await expect(
        updateProduct(prod.id, {
          name: "Kaos Varian",
          description: "",
          category: "",
          handle: `kaos-${token}`,
          price: 120000,
          status: "active",
          stock: 0,
          loadedStock: 10,
          options: [{ name: "Ukuran", values: ["S", "M"] }],
          variants: [
            { option1: "S", price: 120000, stock: 10, loadedStock: 10 },
            { option1: "M", price: 135000, stock: 50, loadedStock: 20 },
          ],
        }),
      ).rejects.toThrow(/Stok berubah/i);
    } finally {
      await db.execute(sql`delete from inventory_levels where location_id = ${loc.id}`);
      await db.execute(sql`delete from product_options where product_id = ${prod.id}`);
      await db.execute(sql`delete from product_variants where product_id = ${prod.id}`);
      await db.execute(sql`delete from products where id = ${prod.id}`);
      await db.execute(sql`delete from locations where id = ${loc.id}`);
      await db.execute(sql`delete from stores where id = ${store.id}`);
      await db.execute(sql`delete from accounts where id = ${account.id}`);
    }
  });
});
