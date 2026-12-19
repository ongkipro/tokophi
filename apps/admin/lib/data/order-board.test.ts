import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import type { Db } from "../ledger-credit";

/**
 * `getOrderBoard` — the Grup and Papan views of Pesanan. Real Postgres, every case rolled back, and
 * the read runs THROUGH RLS (`SET LOCAL ROLE tokophi_app` + the `app.store_id` GUC): a column header
 * that summed another store's orders would be a cross-tenant leak `tsc` cannot see.
 *
 *   TEST_DATABASE_URL=postgresql://…/tokophi_test npx vitest run apps/admin/lib/data/order-board.test.ts
 */

const h = vi.hoisted(() => ({ db: null as unknown as Db, storeId: "" }));
vi.mock("@/lib/tenant", () => ({
  withCurrentTenant: async (fn: (db: Db, storeId: string) => unknown) => fn(h.db, h.storeId),
}));

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;

let client: Sql;
let root: Db;
let orders: typeof import("./orders");

beforeAll(async () => {
  if (!URL) return;
  client = postgres(URL, { max: 1 });
  root = drizzle(client, { casing: "snake_case" }) as unknown as Db;
  process.env.DATABASE_URL = URL;
  orders = await import("./orders");
});
afterAll(async () => {
  await client?.end();
});

const ROLLBACK = Symbol("rollback");
async function inTxn(fn: (tx: Db) => Promise<void>) {
  try {
    await root.transaction(async (tx) => {
      h.db = tx as unknown as Db;
      await fn(tx as unknown as Db);
      throw ROLLBACK;
    });
  } catch (error) {
    if (error !== ROLLBACK) throw error;
  }
}
const rows = async (tx: Db, q: SQL) => (await tx.execute(q)) as unknown as Record<string, unknown>[];
const asTenant = async (tx: Db, storeId: string) => {
  h.storeId = storeId;
  await tx.execute(sql`select set_config('app.store_id', ${storeId}, true)`);
  await tx.execute(sql`set local role tokophi_app`);
};
const asOwner = (tx: Db) => tx.execute(sql`reset role`);

let seq = 0;
async function store(tx: Db) {
  const n = ++seq;
  const [account] = await rows(tx, sql`insert into accounts (name) values ('Board') returning id`);
  const [s] = await rows(tx, sql`insert into stores (account_id, name, slug) values (${account.id}, 'Board', ${"board-" + n}) returning id`);
  const storeId = s.id as string;
  /** One order. `ago` = minutes since it was placed; `method` adds a payment row. */
  const order = async (o: { status: string; total: number; paid?: boolean; method?: string; ago?: number; courier?: string; recipient?: string }) => {
    const number = `BRD-${n}-${++seq}`;
    const [row] = await rows(
      tx,
      sql`insert into orders (store_id, number, status, financial_status, subtotal_idr, total_idr, placed_at, courier, ship_recipient)
          values (${storeId}, ${number}, ${o.status}::order_status, ${o.paid ? "dibayar" : "pending"}::financial_status, ${o.total}, ${o.total},
                  now() - make_interval(mins => ${o.ago ?? 0}), ${o.courier ?? null}, ${o.recipient ?? null})
          returning id`,
    );
    if (o.method)
      await tx.execute(
        sql`insert into payments (store_id, order_id, method, status, amount_idr)
            values (${storeId}, ${row.id}, ${o.method}::payment_method, ${o.paid ? "berhasil" : "menunggu"}::payment_status, ${o.total})`,
      );
    return number;
  };
  return { storeId, order };
}
const group = (b: Awaited<ReturnType<typeof orders.getOrderBoard>>, status: string) => b.groups.find((g) => g.status === status)!;

suite("getOrderBoard", () => {
  it("returns all six statuses, each with the count and Total sum of EVERY matching order", async () => {
    await inTxn(async (tx) => {
      const a = await store(tx);
      await a.order({ status: "baru", total: 100_000, paid: true, method: "transfer" });
      await a.order({ status: "baru", total: 50_000, method: "cod" });
      await a.order({ status: "dikirim", total: 70_000, paid: true, method: "transfer" });
      await a.order({ status: "batal", total: 30_000 });
      await asTenant(tx, a.storeId);
      const b = await orders.getOrderBoard();
      expect(b.groups.map((g) => g.status)).toEqual(["baru", "diproses", "dikirim", "selesai", "batal", "retur"]);
      expect(b.groups.map((g) => [g.count, g.total])).toEqual([[2, 150_000], [0, 0], [1, 70_000], [0, 0], [1, 30_000], [0, 0]]);
      expect(group(b, "diproses").rows).toEqual([]);
      const cod = group(b, "baru").rows.find((r) => r.total === 50_000)!;
      expect({ paid: cod.paid, method: cod.paymentMethod, id: cod.id === "#" + cod.number }).toEqual({ paid: false, method: "cod", id: true });
    });
  });

  it("caps the ROWS per status at the newest N while count and total stay whole", async () => {
    await inTxn(async (tx) => {
      const a = await store(tx);
      const numbers: string[] = [];
      for (let i = 0; i < 5; i++) numbers.push(await a.order({ status: "selesai", total: 10_000 * (i + 1), paid: true, ago: i * 10 }));
      await asTenant(tx, a.storeId);
      const g = group(await orders.getOrderBoard({ perStatus: 2 }), "selesai");
      expect([g.count, g.total]).toEqual([5, 150_000]);
      expect(g.rows.map((r) => r.number)).toEqual(numbers.slice(0, 2)); // newest first
    });
  });

  it("applies the tab predicate and the filters the table applies", async () => {
    await inTxn(async (tx) => {
      const a = await store(tx);
      await a.order({ status: "baru", total: 100_000, paid: true, method: "transfer" }); // perlu_dikirim
      await a.order({ status: "baru", total: 40_000, method: "cod" }); // perlu_dikirim (COD)
      await a.order({ status: "diproses", total: 25_000, method: "transfer", recipient: "Sari Dewi" }); // belum_bayar
      await a.order({ status: "dikirim", total: 70_000, paid: true, method: "transfer", courier: "jne" });
      await a.order({ status: "retur", total: 15_000, paid: true, method: "transfer", courier: "jne" });
      await asTenant(tx, a.storeId);

      const perlu = await orders.getOrderBoard({ tab: "perlu_dikirim" });
      expect(perlu.groups.map((g) => g.count)).toEqual([2, 0, 0, 0, 0, 0]);
      expect(group(perlu, "baru").total).toBe(140_000);

      const belum = await orders.getOrderBoard({ tab: "belum_bayar" });
      expect(belum.groups.map((g) => g.count)).toEqual([0, 1, 0, 0, 0, 0]);

      expect((await orders.getOrderBoard({ tab: "pengembalian" })).groups.map((g) => g.count)).toEqual([0, 0, 0, 0, 0, 1]);
      expect((await orders.getOrderBoard({ courier: "jne" })).groups.map((g) => g.count)).toEqual([0, 0, 1, 0, 0, 1]);
      expect((await orders.getOrderBoard({ method: "cod" })).groups.map((g) => [g.count, g.total])[0]).toEqual([1, 40_000]);
      expect((await orders.getOrderBoard({ field: "pembeli", q: "sari" })).groups.map((g) => g.count)).toEqual([0, 1, 0, 0, 0, 0]);
      // The search box is not a LIKE pattern: a bare wildcard matches nothing.
      expect((await orders.getOrderBoard({ field: "pembeli", q: "%" })).groups.every((g) => g.count === 0)).toBe(true);
    });
  });

  it("agrees with getOrderList's tab counts on the same filters", async () => {
    await inTxn(async (tx) => {
      const a = await store(tx);
      await a.order({ status: "baru", total: 10_000, paid: true, method: "transfer" });
      await a.order({ status: "diproses", total: 10_000, method: "transfer" });
      await a.order({ status: "dikirim", total: 10_000, paid: true, method: "transfer" });
      await a.order({ status: "selesai", total: 10_000, paid: true, method: "cod" });
      await a.order({ status: "batal", total: 10_000 });
      await asTenant(tx, a.storeId);
      const list = await orders.getOrderList();
      for (const t of orders.ORDER_TABS) {
        const b = await orders.getOrderBoard({ tab: t.value });
        expect(b.groups.reduce((s, g) => s + g.count, 0), t.value).toBe(list.counts[t.value]);
      }
    });
  });

  it("never counts, sums or lists another store's orders", async () => {
    await inTxn(async (tx) => {
      const a = await store(tx);
      const b = await store(tx);
      const mine = await a.order({ status: "baru", total: 100_000, paid: true });
      await b.order({ status: "baru", total: 999_000, paid: true });
      await b.order({ status: "selesai", total: 999_000, paid: true });
      await asTenant(tx, a.storeId);
      const board = await orders.getOrderBoard();
      expect(board.groups.map((g) => [g.count, g.total])).toEqual([[1, 100_000], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0]]);
      expect(board.groups.flatMap((g) => g.rows.map((r) => r.number))).toEqual([mine]);
      await asOwner(tx);
    });
  });
});
