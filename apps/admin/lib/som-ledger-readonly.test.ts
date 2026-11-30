import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { sql, type SQL } from "drizzle-orm";
import { codeOnly, textWithoutComments } from "../../../test/source-code";
import type { Db } from "./ledger-credit";
import type { Tx } from "./tenant";

// SOM-6a (ADR 0023): TokoΦ's platform ledger, payout request queue, and platform buyer refund
// queue are READ-ONLY history. No runtime code in `apps/admin/` may insert new rows into
// `ledger_entries`, `payouts`, or `refunds`, and `applyOrderStatusChange` must never call
// `creditSaleForPayment`, `settleOrderLedger`, or `refundUncreditedPayment`.
const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

const FORBIDDEN_INSERT_RAW =
  /insert\s+into\s+(ledger_entries|payouts|refunds)\b/i;
const FORBIDDEN_INSERT_ORM =
  /\.\s*insert\s*\(\s*schema\s*\.\s*(ledgerEntries|payouts|refunds)\s*\)/;
const FORBIDDEN_ORDER_STATUS_CALLS =
  /\b(creditSaleForPayment|creditSalesForOrder|settleOrderLedger|refundUncreditedPayment)\b/;

function adminRuntimeFiles(): string[] {
  return execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" })
    .split("\n")
    .filter((f) => f.startsWith("apps/admin/") && /\.(ts|tsx)$/.test(f) && !f.includes(".test."));
}

function scanAdminWriters(raw: string): string[] {
  const hits: string[] = [];
  // textWithoutComments is chosen here because raw SQL lives inside template string literals (`sql\`...\``);
  // codeOnly is used for ORM insert calls so comments and string messages never cause false positives.
  const text = textWithoutComments(raw);
  const rawMatch = text.match(FORBIDDEN_INSERT_RAW);
  if (rawMatch) hits.push(`raw SQL writer: ${rawMatch[0]}`);
  const code = codeOnly(raw);
  const ormMatch = code.match(FORBIDDEN_INSERT_ORM);
  if (ormMatch) hits.push(`Drizzle insert writer: ${ormMatch[0]}`);
  return hits;
}

function scanOrderStatusCalls(raw: string): string[] {
  const code = codeOnly(raw);
  const hits: string[] = [];
  const forbidden = code.match(FORBIDDEN_ORDER_STATUS_CALLS);
  if (forbidden) hits.push(`forbidden ledger/refund call: ${forbidden[0]}`);
  if (!/\bcollectCodOnDelivery\s*\(/.test(code)) {
    hits.push("missing collectCodOnDelivery call for delivered COD orders");
  }
  return hits;
}

describe("SOM-6a source guard — zero ledger, payout, or refund writers in apps/admin", () => {
  const files = adminRuntimeFiles();

  it("scans all runtime files in apps/admin (not a hardcoded list)", () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files).toContain("apps/admin/lib/order-status.ts");
    expect(files).toContain("apps/admin/lib/ledger-credit.ts");
    expect(files).toContain("apps/admin/lib/payout.ts");
    expect(files).toContain("apps/admin/lib/actions/shipping.ts");
  });

  it("finds no insert into ledger_entries, payouts, or refunds anywhere in apps/admin", () => {
    const violations: string[] = [];
    for (const f of files) {
      const hits = scanAdminWriters(readFileSync(join(ROOT, f), "utf8"));
      for (const h of hits) violations.push(`${f}: ${h}`);
    }
    expect(violations).toEqual([]);
  });

  it("applyOrderStatusChange never invokes retired ledger/refund writers and still collects COD on selesai", () => {
    const src = readFileSync(join(ROOT, "apps/admin/lib/order-status.ts"), "utf8");
    expect(scanOrderStatusCalls(src)).toEqual([]);
  });

  it("mutation proof: goes RED on a mutated copy that inserts into ledger_entries/payouts/refunds or calls settleOrderLedger", () => {
    const orderStatusSrc = readFileSync(join(ROOT, "apps/admin/lib/order-status.ts"), "utf8");
    expect(
      scanAdminWriters(`${orderStatusSrc}\nawait db.execute(sql\`insert into refunds (store_id) values ('x')\`);\n`).length,
    ).toBeGreaterThan(0);
    expect(
      scanAdminWriters(`${orderStatusSrc}\nawait db.insert(schema.ledgerEntries).values({} as never);\n`).length,
    ).toBeGreaterThan(0);
    expect(
      scanAdminWriters(`${orderStatusSrc}\nawait db.insert(schema.payouts).values({} as never);\n`).length,
    ).toBeGreaterThan(0);
    expect(
      scanOrderStatusCalls(`${orderStatusSrc}\nawait settleOrderLedger(db, args);\n`).length,
    ).toBeGreaterThan(0);
  });
});

const DB_URL = process.env.TEST_DATABASE_URL;
const suite = DB_URL ? describe : describe.skip;
let client: ReturnType<typeof postgres>;
let db: Db;
let applyOrderStatusChange: (typeof import("./order-status"))["applyOrderStatusChange"];
let requestPayoutInTenant: (typeof import("./payout"))["requestPayoutInTenant"];

beforeAll(async () => {
  if (!DB_URL) return;
  process.env.DATABASE_URL = DB_URL;
  client = postgres(DB_URL, { max: 1 });
  db = drizzle(client, { casing: "snake_case" }) as unknown as Db;
  ({ applyOrderStatusChange } = await import("./order-status"));
  ({ requestPayoutInTenant } = await import("./payout"));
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
const rows = async (tx: Db, q: SQL) =>
  (await tx.execute(q)) as unknown as Record<string, unknown>[];

suite("SOM-6a real Postgres — order lifecycle & payout requests write zero ledger/payout/refund rows", () => {
  it("COD orderLifecycle (baru → diproses → dikirim → selesai → retur) flips COD paid at selesai with 0 ledger/refund rows", async () => {
    await inTxn(async (tx) => {
      const [acc] = await rows(tx, sql`insert into accounts (name) values ('SOM6a COD') returning id`);
      const [st] = await rows(tx, sql`insert into stores (account_id, name, slug) values (${acc.id}, 'SOM6a COD', 'som6a-cod') returning id`);
      const [ord] = await rows(tx, sql`insert into orders (store_id, number, status, subtotal_idr, total_idr) values (${st.id}, 'SOM6A-COD-1', 'baru', 150000, 165000) returning id`);
      await tx.execute(sql`insert into payments (order_id, store_id, method, amount_idr, total, status) values (${ord.id}, ${st.id}, 'cod', 165000, 165000, 'menunggu')`);

      for (const [from, to] of [
        ["baru", "diproses"],
        ["diproses", "dikirim"],
        ["dikirim", "selesai"],
      ] as const) {
        expect(
          await applyOrderStatusChange(tx, { storeId: st.id as string, order: { id: ord.id as string, status: from }, status: to }),
        ).toEqual({ applied: true });
      }
      const [oPaid] = await rows(tx, sql`select status::text, financial_status::text from orders where id = ${ord.id}`);
      const [pPaid] = await rows(tx, sql`select status::text, paid_at from payments where order_id = ${ord.id}`);
      expect(oPaid).toEqual({ status: "selesai", financial_status: "dibayar" });
      expect(pPaid.status).toBe("berhasil");
      expect(pPaid.paid_at).not.toBeNull();

      expect(
        await applyOrderStatusChange(tx, { storeId: st.id as string, order: { id: ord.id as string, status: "selesai" }, status: "retur", returnReason: "Tolak paket" }),
      ).toEqual({ applied: true });

      expect(await rows(tx, sql`select id from ledger_entries where store_id = ${st.id}`)).toHaveLength(0);
      expect(await rows(tx, sql`select id from refunds where store_id = ${st.id}`)).toHaveLength(0);
    });
  });

  it("cancelling a paid prepaid order (va/transfer) writes 0 ledger_entries and 0 refunds rows", async () => {
    await inTxn(async (tx) => {
      const [acc] = await rows(tx, sql`insert into accounts (name) values ('SOM6a Prepaid') returning id`);
      const [st] = await rows(tx, sql`insert into stores (account_id, name, slug) values (${acc.id}, 'SOM6a Prepaid', 'som6a-prepaid') returning id`);
      for (const method of ["va", "transfer"] as const) {
        const [ord] = await rows(tx, sql`insert into orders (store_id, number, status, financial_status, subtotal_idr, total_idr) values (${st.id}, ${`SOM6A-${method}`}, 'diproses', 'dibayar', 100000, 100000) returning id`);
        await tx.execute(sql`insert into payments (order_id, store_id, method, amount_idr, total, status, paid_at) values (${ord.id}, ${st.id}, ${method}::payment_method, 100000, 100000, 'berhasil', now())`);
        expect(
          await applyOrderStatusChange(tx, { storeId: st.id as string, order: { id: ord.id as string, status: "diproses" }, status: "batal" }),
        ).toEqual({ applied: true });
      }
      expect(await rows(tx, sql`select id from ledger_entries where store_id = ${st.id}`)).toHaveLength(0);
      expect(await rows(tx, sql`select id from refunds where store_id = ${st.id}`)).toHaveLength(0);
    });
  });

  it("requestPayoutInTenant refuses even when a historic available balance exists, writing 0 payouts/ledger rows", async () => {
    await inTxn(async (tx) => {
      const [acc] = await rows(tx, sql`insert into accounts (name) values ('SOM6a Payout') returning id`);
      const [st] = await rows(tx, sql`insert into stores (account_id, name, slug) values (${acc.id}, 'SOM6a Payout', 'som6a-payout') returning id`);
      await tx.execute(sql`insert into store_settings (store_id, bank_name, bank_account, bank_holder) values (${st.id}, 'BCA', '123456', 'Seller')`);
      await tx.execute(sql`insert into ledger_entries (store_id, component, kind, status, amount_idr, available_at) values (${st.id}, 'historic', 'adjustment', 'available', 250000, now())`);

      const res = await requestPayoutInTenant(tx as unknown as Tx, st.id as string, 100_000);
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/ditutup/i);
      expect(await rows(tx, sql`select id from payouts where store_id = ${st.id}`)).toHaveLength(0);
      expect(await rows(tx, sql`select id from ledger_entries where store_id = ${st.id}`)).toHaveLength(1);
    });
  });
});
