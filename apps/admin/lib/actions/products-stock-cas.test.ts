import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql, type SQL } from "drizzle-orm";
import postgres, { type Sql } from "postgres";
import { gateErrorMessage } from "@/lib/gate-error";
import { loadedStock } from "@/lib/loaded-stock";

// UI-REVIEW-1116 O-04. `updateProduct` wrote `inventory_levels.available` ABSOLUTELY from the number the
// editor loaded, so every order placed while the editor was open was un-counted on save (oversell).
// Now it writes only stock the merchant changed, and only if the row still holds the loaded value.
// Run on real Postgres (rolled back), through the real action with the tenant/RBAC seams stubbed —
// the harness `inventory.test.ts` uses.

const h = vi.hoisted(() => ({ storeId: "", tx: null as unknown }));
vi.mock("@/lib/rbac", () => ({
  requireCapability: async () => ({ userId: "u", storeId: h.storeId, role: "owner", email: "o@test.invalid", name: "O" }),
}));
vi.mock("@/lib/tenant", () => ({
  withTenant: async <T,>(storeId: string, fn: (db: unknown) => Promise<T>): Promise<T> => {
    if (storeId !== h.storeId) throw new Error("escaped store");
    return fn(h.tx);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { updateProduct, type ProductInput } from "./products";

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
let client: Sql;
let db: PostgresJsDatabase;
beforeAll(() => {
  if (!URL) return;
  client = postgres(URL, { max: 1 });
  db = drizzle(client, { casing: "snake_case" });
});
afterAll(async () => {
  if (client) await client.end();
});

class Rollback extends Error {}
async function inTxn(fn: (tx: PostgresJsDatabase) => Promise<void>) {
  try {
    await db.transaction(async (tx) => {
      h.tx = tx;
      await fn(tx as unknown as PostgresJsDatabase);
      throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  } finally {
    h.tx = null;
  }
}
const rows = async (tx: PostgresJsDatabase, q: SQL) => (await tx.execute(q)) as unknown as Record<string, unknown>[];

let n = 0;
/** A store with a default location and one single-variant product at `stock`. */
async function fixture(tx: PostgresJsDatabase, stock: number) {
  const s = ++n;
  const [acct] = await rows(tx, sql`insert into accounts (name) values (${`CAS ${s}`}) returning id`);
  const [store] = await rows(tx, sql`insert into stores (account_id, name, slug) values (${acct.id}, ${`CAS ${s}`}, ${`cas-${s}-${Date.now()}`}) returning id`);
  const [loc] = await rows(tx, sql`insert into locations (store_id, name, is_default) values (${store.id}, 'Default', true) returning id`);
  const [p] = await rows(tx, sql`insert into products (store_id, title, handle, number, has_variants) values (${store.id}, 'Kaos', ${`kaos-${s}`}, ${s}, false) returning id`);
  const [v] = await rows(tx, sql`insert into product_variants (product_id, store_id, title, position, seq, price_idr) values (${p.id}, ${store.id}, 'Default', 0, 1, 100000) returning id`);
  const [inv] = await rows(tx, sql`insert into inventory_levels (variant_id, location_id, available) values (${v.id}, ${loc.id}, ${stock}) returning id`);
  h.storeId = store.id as string;
  return { productId: p.id as string, invId: inv.id as string };
}
const stockOf = async (tx: PostgresJsDatabase, invId: string) =>
  Number((await rows(tx, sql`select available from inventory_levels where id = ${invId}`))[0].available);

const input = (stock: number, loadedStock: number | null): ProductInput => ({
  name: "Kaos", description: "", status: "active", category: "Atasan", handle: "kaos", price: 100000, stock, loadedStock,
});

suite("updateProduct does not overwrite stock that changed while the editor was open (O-04)", () => {
  it("an untouched stock field leaves a sale made meanwhile standing", () =>
    inTxn(async (tx) => {
      const f = await fixture(tx, 10);
      await rows(tx, sql`update inventory_levels set available = 7 where id = ${f.invId}`); // 3 sold meanwhile
      await updateProduct(f.productId, input(10, 10)); // editor still shows 10, merchant changed only the title
      expect(await stockOf(tx, f.invId)).toBe(7);
    }));

  it("a merchant's change lands when nobody else moved the row", () =>
    inTxn(async (tx) => {
      const f = await fixture(tx, 10);
      await updateProduct(f.productId, input(25, 10));
      expect(await stockOf(tx, f.invId)).toBe(25);
    }));

  it("a merchant's change over a moved row is REFUSED with a sentence that survives production", () =>
    inTxn(async (tx) => {
      const f = await fixture(tx, 10);
      await rows(tx, sql`update inventory_levels set available = 7 where id = ${f.invId}`);
      const err = await updateProduct(f.productId, input(25, 10)).then(() => null, (e: unknown) => e);
      expect(gateErrorMessage(err)).toMatch(/Stok berubah sejak halaman ini dibuka/);
      expect(await stockOf(tx, f.invId)).toBe(7);
    }));

  it("a client that sends no loadedStock keeps the old absolute write (backward compatible)", () =>
    inTxn(async (tx) => {
      const f = await fixture(tx, 10);
      await rows(tx, sql`update inventory_levels set available = 7 where id = ${f.invId}`);
      await updateProduct(f.productId, input(12, null));
      expect(await stockOf(tx, f.invId)).toBe(12);
    }));
});

describe("loadedStock (editor side, pure)", () => {
  it("single-variant product: base = product.stock, no keyed rows", () => {
    const r = loadedStock({ stock: 8, variants: [{ option1: null, option2: null, option3: null, stock: 8 }] });
    expect(r.base).toBe(8);
    expect(r.byKey.size).toBe(0);
  });
  it("variant matrix: keyed by the editor's 'A / B' join, base null", () => {
    const r = loadedStock({ stock: 0, variants: [
      { option1: "M", option2: "Merah", option3: null, stock: 3 },
      { option1: "L", option2: "Merah", option3: null, stock: 5 },
    ] });
    expect(r.base).toBeNull();
    expect(r.byKey.get("M / Merah")).toBe(3);
    expect(r.byKey.get("L / Merah")).toBe(5);
  });
  it("a new product loads nothing", () => {
    expect(loadedStock(null)).toEqual({ base: null, byKey: new Map() });
  });
});
