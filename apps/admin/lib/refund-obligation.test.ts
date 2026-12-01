import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { sql, type SQL } from "drizzle-orm";
import type { Db } from "./ledger-credit";

// SOM-6a (ADR 0023): TokoΦ no longer holds buyer order funds, so `applyOrderStatusChange` and
// `refundUncreditedPayment` NEVER create new platform `refunds` rows. Historic rows remain intact
// on `/pencairan` and the `refunds_one_open_per_payment` DB constraint stays in place for history.

const DB_URL = process.env.TEST_DATABASE_URL;
const suite = DB_URL ? describe : describe.skip;

let client: ReturnType<typeof postgres>;
let db: Db;
let applyOrderStatusChange: (typeof import("./order-status"))["applyOrderStatusChange"];

beforeAll(async () => {
  if (!DB_URL) return;
  process.env.DATABASE_URL = DB_URL;
  client = postgres(DB_URL, { max: 1 });
  db = drizzle(client, { casing: "snake_case" }) as unknown as Db;
  ({ applyOrderStatusChange } = await import("./order-status"));
});

afterAll(async () => {
  await client?.end();
});

const ROLLBACK = Symbol("rollback");
async function inTxn(fn: (tx: Db) => Promise<void>) {
  try {
    await db.transaction(async (tx) => {
      await fn(tx as unknown as Db);
      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) throw e;
  }
}

let seq = 0;
const rows = async <T = Record<string, unknown>>(tx: Db, q: SQL) =>
  (await tx.execute(q)) as unknown as T[];

async function fixture(
  tx: Db,
  opts: { status: "baru" | "diproses" | "dikirim" | "selesai"; method: "va" | "qris" | "cod" | "transfer"; payStatus: "menunggu" | "berhasil"; amount?: number },
) {
  const n = ++seq;
  const [a] = await rows<{ id: string }>(tx, sql`insert into accounts (name) values ('Refund RO') returning id`);
  const [s] = await rows<{ id: string }>(tx, sql`insert into stores (account_id, name, slug) values (${a.id}, 'Refund RO', ${"refro-" + n}) returning id`);
  const amount = opts.amount ?? 150_000;
  const [o] = await rows<{ id: string }>(
    tx,
    sql`insert into orders (store_id, number, status, financial_status, subtotal_idr, total_idr)
        values (${s.id}, ${"R-" + n}, ${opts.status}::order_status, ${opts.payStatus === "berhasil" ? "dibayar" : "pending"}::financial_status, ${amount}, ${amount}) returning id`,
  );
  const [p] = await rows<{ id: string }>(
    tx,
    sql`insert into payments (order_id, store_id, method, amount_idr, total, status)
        values (${o.id}, ${s.id}, ${opts.method}::payment_method, ${amount}, ${amount}, ${opts.payStatus}::payment_status) returning id`,
  );
  return { storeId: s.id, orderId: o.id, paymentId: p.id, amount };
}

const refundsOf = (tx: Db, orderId: string) =>
  rows<{ id: string }>(tx, sql`select id from refunds where order_id = ${orderId}`);

suite("SOM-6a refund queue read-only (real Postgres)", () => {
  it("cancelling or returning paid/unpaid orders writes 0 new platform refunds rows while failing pending payments", async () => {
    await inTxn(async (tx) => {
      for (const [status, target, method, payStatus] of [
        ["diproses", "batal", "va", "berhasil"],
        ["dikirim", "retur", "qris", "berhasil"],
        ["selesai", "retur", "transfer", "berhasil"],
        ["diproses", "batal", "cod", "menunggu"],
      ] as const) {
        const f = await fixture(tx, { status, method, payStatus });
        const r = await applyOrderStatusChange(tx, {
          storeId: f.storeId,
          order: { id: f.orderId, status },
          status: target,
        });
        expect(r).toEqual({ applied: true });
        expect(await refundsOf(tx, f.orderId)).toHaveLength(0);
        if (payStatus === "menunggu") {
          const [p] = await rows<{ status: string }>(tx, sql`select status::text from payments where id = ${f.paymentId}`);
          expect(p.status).toBe("gagal");
        }
      }
    });
  });

  it("the historic refunds_one_open_per_payment partial unique index stays enforced at DB level", async () => {
    await inTxn(async (tx) => {
      const f = await fixture(tx, { status: "diproses", method: "va", payStatus: "berhasil" });
      await tx.execute(sql`insert into refunds (store_id, order_id, payment_id, amount_idr) values (${f.storeId}, ${f.orderId}, ${f.paymentId}, 1000)`);
      await expect(
        tx.execute(sql`insert into refunds (store_id, order_id, payment_id, amount_idr) values (${f.storeId}, ${f.orderId}, ${f.paymentId}, 1000)`),
      ).rejects.toMatchObject({ cause: { code: "23505", constraint_name: "refunds_one_open_per_payment" } });
    });
  });
});

describe("SOM-6a refund obligation — zero runtime writers remain", () => {
  it("zero non-test source files in apps/ or packages/ insert into refunds", () => {
    let out = "";
    try {
      out = execSync("git grep -l -i -E 'insert\\s+into\\s+refunds' -- apps packages ':!*.test.ts' ':!*.sql' ':!*.md'", {
        cwd: fileURLToPath(new URL("../../..", import.meta.url)),
        encoding: "utf8",
      }).trim();
    } catch {
      out = "";
    }
    expect(out).toBe("");
  });
});
