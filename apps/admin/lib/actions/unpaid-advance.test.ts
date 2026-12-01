import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres, { type Sql } from "postgres";
import { setOrderStatus } from "./orders";

// O-10 (REV-1130): an unpaid non-COD order must not be advanced by the merchant from `baru` to
// `diproses` or `dikirim`. COD orders are payable on delivery so they can be processed right away,
// paid orders can be processed, and unpaid orders can still be cancelled (`batal`).

const h = vi.hoisted(() => ({
  storeId: "",
  tenant: null as unknown as <T>(
    storeId: string,
    fn: (db: PostgresJsDatabase) => Promise<T>,
  ) => Promise<T>,
}));

vi.mock("@tokophi/db", async () => ({ schema: await import("@tokophi/db/schema") }));
vi.mock("@/lib/rbac", () => ({
  requireCapability: async (capability: string) => {
    if (capability !== "orders:write") throw new Error(`unexpected capability: ${capability}`);
    return { storeId: h.storeId };
  },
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

async function seedOrder(opts: {
  financialStatus: "pending" | "dibayar";
  payment?: { method: "qris" | "transfer" | "cod"; status: "menunggu" | "berhasil" | "gagal" };
}): Promise<{ id: string; number: string }> {
  const token = randomUUID().slice(0, 8);
  const [account] = (await db.execute(
    sql`insert into accounts (name) values (${`O10 ${token}`}) returning id`,
  )) as unknown as { id: string }[];
  const [store] = (await db.execute(sql`
    insert into stores (account_id, name, slug)
    values (${account.id}, ${`O10 ${token}`}, ${`o10-${token}`}) returning id`)) as unknown as {
    id: string;
  }[];
  h.storeId = store.id;
  const number = `O10-${token}`;
  const [order] = (await db.execute(sql`
    insert into orders (store_id, number, status, financial_status, channel, total_idr)
    values (${store.id}, ${number}, 'baru', ${sql.raw(`'${opts.financialStatus}'`)}, 'meta_ads', 150000)
    returning id`)) as unknown as { id: string }[];

  if (opts.payment) {
    await db.execute(sql`
      insert into payments (store_id, order_id, method, status, amount_idr)
      values (
        ${store.id},
        ${order.id},
        ${sql.raw(`'${opts.payment.method}'`)}::payment_method,
        ${sql.raw(`'${opts.payment.status}'`)}::payment_status,
        150000
      )`);
  }
  return { id: order.id, number };
}

async function readStatus(orderId: string): Promise<string> {
  const [row] = (await db.execute(
    sql`select status::text as status from orders where id = ${orderId}`,
  )) as unknown as { status: string }[];
  return row.status;
}

suite("O-10: setOrderStatus blocks unpaid non-COD advance (real PostgreSQL)", () => {
  it("refuses baru → diproses and baru → dikirim for an unpaid QRIS order and keeps status baru", async () => {
    const { id, number } = await seedOrder({
      financialStatus: "pending",
      payment: { method: "qris", status: "menunggu" },
    });

    await expect(setOrderStatus(number, "diproses")).resolves.toEqual({
      applied: false,
      reason: "unpaid-order",
    });
    expect(await readStatus(id)).toBe("baru");

    await expect(setOrderStatus(number, "dikirim")).resolves.toEqual({
      applied: false,
      reason: "unpaid-order",
    });
    expect(await readStatus(id)).toBe("baru");
  });

  it("refuses baru → diproses for an unpaid order with no payment row, while still allowing batal", async () => {
    const { id, number } = await seedOrder({ financialStatus: "pending" });

    await expect(setOrderStatus(number, "diproses")).resolves.toEqual({
      applied: false,
      reason: "unpaid-order",
    });
    expect(await readStatus(id)).toBe("baru");

    await expect(setOrderStatus(number, "batal")).resolves.toEqual({ applied: true });
    expect(await readStatus(id)).toBe("batal");
  });

  it("allows baru → diproses for a COD order even while financial_status is pending", async () => {
    const { id, number } = await seedOrder({
      financialStatus: "pending",
      payment: { method: "cod", status: "menunggu" },
    });

    await expect(setOrderStatus(number, "diproses")).resolves.toEqual({ applied: true });
    expect(await readStatus(id)).toBe("diproses");
  });

  it("allows baru → diproses for a paid non-COD order", async () => {
    const { id, number } = await seedOrder({
      financialStatus: "dibayar",
      payment: { method: "transfer", status: "berhasil" },
    });

    await expect(setOrderStatus(number, "diproses")).resolves.toEqual({ applied: true });
    expect(await readStatus(id)).toBe("diproses");
  });
});
