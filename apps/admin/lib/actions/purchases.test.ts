import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres, { type Sql } from "postgres";
import { createPurchaseOrder, receivePurchaseOrder } from "./purchases";

const h = vi.hoisted(() => ({
  storeId: "",
  tenant: null as unknown as <T>(
    storeId: string,
    fn: (db: PostgresJsDatabase) => Promise<T>,
  ) => Promise<T>,
  revalidatedPaths: [] as string[],
}));

vi.mock("@tokophi/db", async () => ({
  schema: await import("@tokophi/db/schema"),
}));
vi.mock("@/lib/rbac", () => ({
  requireCapability: async (capability: string) => {
    if (capability !== "purchases:write")
      throw new Error(`unexpected capability: ${capability}`);
    return { storeId: h.storeId };
  },
}));
vi.mock("@/lib/tenant", () => ({
  withTenant: <T>(
    storeId: string,
    fn: (db: PostgresJsDatabase) => Promise<T>,
  ) => h.tenant(storeId, fn),
}));
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => h.revalidatedPaths.push(path),
}));

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
let client: Sql;
let db: PostgresJsDatabase;

beforeAll(() => {
  if (!URL) return;
  client = postgres(URL, { max: 8 });
  db = drizzle(client, { casing: "snake_case" });
  h.tenant = async <T>(
    storeId: string,
    fn: (tenantDb: PostgresJsDatabase) => Promise<T>,
  ) =>
    db.transaction(async (tx) => {
      if (storeId !== h.storeId)
        throw new Error("action escaped its authenticated store");
      await tx.execute(sql`select set_config('app.store_id', ${storeId}, true)`);
      await tx.execute(sql`set local role tokophi_app`);
      return fn(tx as unknown as PostgresJsDatabase);
    });
});

afterAll(async () => {
  if (client) await client.end();
});

type Fixture = {
  accountId: string;
  storeId: string;
  supplierId: string;
  supplierName: string;
  productId: string;
  variantId: string;
};

async function makeFixture(label: string): Promise<Fixture> {
  const token = randomUUID();
  const [account] = (await db.execute(sql`
    insert into accounts (name) values (${`Purchase ${label}`}) returning id
  `)) as unknown as { id: string }[];
  const [store] = (await db.execute(sql`
    insert into stores (account_id, name, slug)
    values (${account.id}, ${`Purchase ${label}`}, ${`purchase-${token}`}) returning id
  `)) as unknown as { id: string }[];
  const supplierName = `Supplier ${label} ${token}`;
  const [supplier] = (await db.execute(sql`
    insert into suppliers (store_id, name)
    values (${store.id}, ${supplierName}) returning id
  `)) as unknown as { id: string }[];
  const [product] = (await db.execute(sql`
    insert into products (store_id, title, handle, number, has_variants)
    values (${store.id}, ${`Product ${label}`}, ${`product-${token}`}, 1, false)
    returning id
  `)) as unknown as { id: string }[];
  const [variant] = (await db.execute(sql`
    insert into product_variants (product_id, store_id, title, position, seq)
    values (${product.id}, ${store.id}, 'Default', 0, 1) returning id
  `)) as unknown as { id: string }[];
  return {
    accountId: account.id,
    storeId: store.id,
    supplierId: supplier.id,
    supplierName,
    productId: product.id,
    variantId: variant.id,
  };
}

async function cleanupFixture(fixture: Fixture) {
  await db.execute(sql`
    delete from purchase_order_items
    where purchase_order_id in (
      select id from purchase_orders where store_id = ${fixture.storeId}
    )
  `);
  await db.execute(
    sql`delete from purchase_orders where store_id = ${fixture.storeId}`,
  );
  await db.execute(sql`delete from suppliers where store_id = ${fixture.storeId}`);
  await db.execute(
    sql`delete from product_variants where id = ${fixture.variantId}`,
  );
  await db.execute(sql`delete from products where id = ${fixture.productId}`);
  await db.execute(sql`delete from stores where id = ${fixture.storeId}`);
  await db.execute(sql`delete from accounts where id = ${fixture.accountId}`);
}

async function purchaseRows(storeId: string) {
  return (await db.execute(sql`
    select po.id, po.code, poi.variant_id, poi.qty, poi.cost_idr
    from purchase_orders po
    join purchase_order_items poi on poi.purchase_order_id = po.id
    where po.store_id = ${storeId}
  `)) as unknown as {
    id: string;
    code: string;
    variant_id: string;
    qty: number;
    cost_idr: string;
  }[];
}

suite("createPurchaseOrder (real PostgreSQL)", () => {
  it("creates one PO and line for concurrent repeats and rejects request reuse with different intent", async () => {
    const fixture = await makeFixture("idempotency");
    h.storeId = fixture.storeId;
    h.revalidatedPaths.length = 0;
    const requestKey = randomUUID();
    const input = {
      requestKey,
      supplier: fixture.supplierName.toUpperCase(),
      etaDate: "2026-08-25",
      note: "Restock",
      lines: [{ variantId: fixture.variantId, qty: 7, cost: 42_000 }],
    };

    try {
      const rejectedInputs = [
        {
          requestKey: null,
          supplier: fixture.supplierName,
          lines: [{ variantId: fixture.variantId, qty: 1, cost: 1 }],
        },
        {
          requestKey,
          supplier: fixture.supplierName,
          lines: [null],
        },
        {
          ...input,
          lines: [
            {
              variantId: fixture.variantId,
              qty: Number.MAX_SAFE_INTEGER,
              cost: 2,
            },
          ],
        },
      ];
      for (const rejectedInput of rejectedInputs) {
        await expect(
          createPurchaseOrder(rejectedInput as never),
        ).resolves.toMatchObject({ ok: false, code: "invalid_request" });
      }
      expect(await purchaseRows(fixture.storeId)).toEqual([]);

      const [first, second] = await Promise.all([
        createPurchaseOrder(input),
        createPurchaseOrder(input),
      ]);
      expect(first.ok).toBe(true);
      expect(second.ok).toBe(true);
      if (!first.ok || !second.ok) throw new Error("expected accepted results");
      expect(first.purchaseOrderId).toBe(second.purchaseOrderId);
      expect(first.code).toBe(second.code);
      expect([first.replayed, second.replayed].sort()).toEqual([false, true]);

      const replay = await createPurchaseOrder(input);
      expect(replay).toMatchObject({
        ok: true,
        purchaseOrderId: first.purchaseOrderId,
        code: first.code,
        replayed: true,
      });
      await expect(
        createPurchaseOrder({
          ...input,
          lines: [{ ...input.lines[0], qty: 8 }],
        }),
      ).resolves.toMatchObject({ ok: false, code: "idempotency_conflict" });

      expect(await purchaseRows(fixture.storeId)).toEqual([
        expect.objectContaining({
          id: first.purchaseOrderId,
          code: first.code,
          variant_id: fixture.variantId,
          qty: 7,
          cost_idr: "42000",
        }),
      ]);
    } finally {
      await cleanupFixture(fixture);
    }
  });

  it("rejects unowned inputs and rolls back the PO when item insertion fails", async () => {
    const fixture = await makeFixture("failure");
    const foreign = await makeFixture("foreign");
    h.storeId = fixture.storeId;
    const token = randomUUID().replaceAll("-", "");
    const functionName = `test_fail_po_item_${token}`;
    const triggerName = `test_fail_po_item_${token}`;
    const failingCost = 987_654_321;

    try {
      await expect(
        createPurchaseOrder({
          requestKey: randomUUID(),
          supplier: fixture.supplierName,
          lines: [{ variantId: foreign.variantId, qty: 1, cost: 1 }],
        }),
      ).resolves.toMatchObject({ ok: false, code: "variant_not_found" });
      // Rejecting an unowned variant must NOT create an orphan supplier row even for a brand-new name.
      await expect(
        createPurchaseOrder({
          requestKey: randomUUID(),
          supplier: "Never Created Supplier",
          lines: [{ variantId: foreign.variantId, qty: 1, cost: 1 }],
        }),
      ).resolves.toMatchObject({ ok: false, code: "variant_not_found" });
      const orphan = (await db.execute(sql`
        select id from suppliers where store_id = ${fixture.storeId} and lower(name) = 'never created supplier'
      `)) as unknown as { id: string }[];
      expect(orphan).toEqual([]);

      await client.unsafe(`
        create function "${functionName}"() returns trigger language plpgsql as $$
        begin
          if new.cost_idr = ${failingCost} then
            raise exception 'injected purchase item failure';
          end if;
          return new;
        end
        $$
      `);
      await client.unsafe(`
        create trigger "${triggerName}"
        before insert on purchase_order_items
        for each row execute function "${functionName}"()
      `);
      const requestKey = randomUUID();
      await expect(
        createPurchaseOrder({
          requestKey,
          supplier: fixture.supplierName,
          lines: [
            { variantId: fixture.variantId, qty: 1, cost: failingCost },
          ],
        }),
      ).resolves.toEqual({
        ok: false,
        code: "save_failed",
        error: "Pesanan gagal disimpan. Periksa data lalu coba lagi.",
      });
      expect(await purchaseRows(fixture.storeId)).toEqual([]);
    } finally {
      await client.unsafe(
        `drop trigger if exists "${triggerName}" on purchase_order_items`,
      );
      await client.unsafe(`drop function if exists "${functionName}"()`);
      await cleanupFixture(fixture);
      await cleanupFixture(foreign);
    }
  });

  // O-07: newly provisioned stores have 0 seeded suppliers; creating a PO must create the supplier
  // on first use inside the same tenant transaction and reuse it case-insensitively afterwards.
  it("O-07: creates a supplier on first use for a store with 0 suppliers and reuses it on subsequent POs", async () => {
    const fixture = await makeFixture("first-use-supplier");
    await db.execute(sql`delete from suppliers where store_id = ${fixture.storeId}`);
    h.storeId = fixture.storeId;

    try {
      const first = await createPurchaseOrder({
        requestKey: randomUUID(),
        supplier: "CV Sumber Rejeki Baru",
        lines: [{ variantId: fixture.variantId, qty: 5, cost: 30_000 }],
      });
      expect(first.ok).toBe(true);

      const second = await createPurchaseOrder({
        requestKey: randomUUID(),
        supplier: "cv sumber rejeki baru",
        lines: [{ variantId: fixture.variantId, qty: 3, cost: 30_000 }],
      });
      expect(second.ok).toBe(true);

      const suppliers = (await db.execute(sql`
        select id, name from suppliers where store_id = ${fixture.storeId}
      `)) as unknown as { id: string; name: string }[];
      expect(suppliers).toHaveLength(1);
      expect(suppliers[0].name).toBe("CV Sumber Rejeki Baru");

      const pos = (await db.execute(sql`
        select supplier_id from purchase_orders where store_id = ${fixture.storeId}
      `)) as unknown as { supplier_id: string }[];
      expect(pos).toHaveLength(2);
      expect(pos.every((r) => r.supplier_id === suppliers[0].id)).toBe(true);
    } finally {
      await cleanupFixture(fixture);
    }
  });
});

// ── Task 4.9: satu penerimaan, satu penambahan stok — walau dua permintaan bersamaan ──────────────
//
// Bentuk lamanya: `select status` → `if (status === 'diterima') return` → tambah `qty - receivedQty`.
// Itu idempoten untuk RETRY (percobaan kedua melihat receivedQty = qty, add = 0) dan TIDAK untuk
// RACE: dua transaksi yang tumpang-tindih sama-sama membaca `receivedQty = 0` sebelum salah satunya
// menulis, jadi keduanya menghitung `add = qty`. UPDATE inventarisnya relatif (`available + add`),
// jadi yang kedua tidak hilang — ia DITERAPKAN, dan rak bertambah dua kali untuk satu pengiriman.
//
// Komentar di `unreceivePurchaseOrder` dulu menyatakan jalur receive "harmless" persis karena
// kekeliruan itu; test ini yang menyelesaikan perdebatannya, bukan bacaan kode.
suite("receivePurchaseOrder (real PostgreSQL)", () => {
  it("dua permintaan bersamaan: satu transisi, satu penambahan stok", async () => {
    const fixture = await makeFixture("receive-race");
    h.storeId = fixture.storeId;
    try {
      const [location] = (await db.execute(sql`
        insert into locations (store_id, name) values (${fixture.storeId}, 'Gudang') returning id
      `)) as unknown as { id: string }[];
      await db.execute(sql`
        insert into inventory_levels (variant_id, location_id, available)
        values (${fixture.variantId}, ${location.id}, 0)
      `);
      const [po] = (await db.execute(sql`
        insert into purchase_orders (store_id, supplier_id, code, status)
        values (${fixture.storeId}, ${fixture.supplierId}, ${`PO-${randomUUID().slice(0, 8)}`}, 'dipesan')
        returning id, code
      `)) as unknown as { id: string; code: string }[];
      await db.execute(sql`
        insert into purchase_order_items (purchase_order_id, variant_id, qty, received_qty, cost_idr)
        values (${po.id}, ${fixture.variantId}, 10, 0, 1000)
      `);

      // Keduanya berangkat sebelum salah satunya commit — itulah yang membedakan race dari retry.
      await Promise.all([receivePurchaseOrder(po.code), receivePurchaseOrder(po.code)]);

      const [stock] = (await db.execute(sql`
        select available from inventory_levels where variant_id = ${fixture.variantId}
      `)) as unknown as { available: number }[];
      const [row] = (await db.execute(sql`
        select po.status, poi.received_qty
        from purchase_orders po join purchase_order_items poi on poi.purchase_order_id = po.id
        where po.id = ${po.id}
      `)) as unknown as { status: string; received_qty: number }[];

      expect(Number(stock.available), "stok bertambah SEKALI untuk satu pengiriman").toBe(10);
      expect(row.status).toBe("diterima");
      expect(Number(row.received_qty)).toBe(10);
    } finally {
      await db.execute(sql`delete from inventory_levels where variant_id = ${fixture.variantId}`);
      await db.execute(sql`delete from locations where store_id = ${fixture.storeId}`);
      await cleanupFixture(fixture);
    }
  });

  it("replay setelah commit mengembalikan keadaan terminal tanpa mutasi", async () => {
    const fixture = await makeFixture("receive-replay");
    h.storeId = fixture.storeId;
    try {
      const [location] = (await db.execute(sql`
        insert into locations (store_id, name) values (${fixture.storeId}, 'Gudang') returning id
      `)) as unknown as { id: string }[];
      await db.execute(sql`
        insert into inventory_levels (variant_id, location_id, available)
        values (${fixture.variantId}, ${location.id}, 5)
      `);
      const [po] = (await db.execute(sql`
        insert into purchase_orders (store_id, supplier_id, code, status)
        values (${fixture.storeId}, ${fixture.supplierId}, ${`PO-${randomUUID().slice(0, 8)}`}, 'dipesan')
        returning id, code
      `)) as unknown as { id: string; code: string }[];
      await db.execute(sql`
        insert into purchase_order_items (purchase_order_id, variant_id, qty, received_qty, cost_idr)
        values (${po.id}, ${fixture.variantId}, 3, 0, 1000)
      `);

      await receivePurchaseOrder(po.code);
      await receivePurchaseOrder(po.code); // replay berurutan, bukan bersamaan
      await receivePurchaseOrder(po.code);

      const [stock] = (await db.execute(sql`
        select available from inventory_levels where variant_id = ${fixture.variantId}
      `)) as unknown as { available: number }[];
      expect(Number(stock.available), "5 awal + 3 sekali saja").toBe(8);
    } finally {
      await db.execute(sql`delete from inventory_levels where variant_id = ${fixture.variantId}`);
      await db.execute(sql`delete from locations where store_id = ${fixture.storeId}`);
      await cleanupFixture(fixture);
    }
  });
});
