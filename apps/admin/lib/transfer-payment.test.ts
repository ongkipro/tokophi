import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import { markTransferPaidInTenant } from "./transfer-payment";
import type { Tx } from "./tenant";

// SOM-1b (ADR 0023): real-PostgreSQL verification of `markTransferPaidInTenant`.
// Proves atomic compare-and-swap under concurrent double-click (two real Postgres connections
// racing on the same order → exactly ONE transition, ONE audit row, ZERO ledger credits), plus
// refusal on closed orders and non-transfer payments.

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
const runId = randomUUID().slice(0, 8);

let sqlClient: Sql;
let db: ReturnType<typeof drizzle>;
let accountId = "";
let storeId = "";

async function seedOrder(opts: {
  status?: string;
  financialStatus?: string;
  payment?: { method: string; status: string; provider?: string } | null;
}) {
  const number = `TRF-${runId}-${randomUUID().slice(0, 6).toUpperCase()}`;
  const [o] = await sqlClient<{ id: string }[]>`
    insert into orders (store_id, number, status, financial_status, subtotal_idr, shipping_idr, total_idr)
    values (${storeId}, ${number}, ${(opts.status ?? "baru")}::order_status, ${opts.financialStatus ?? "pending"}, 99000, 15000, 114000)
    returning id
  `;
  if (opts.payment !== null) {
    const p = opts.payment ?? { method: "transfer", status: "menunggu", provider: "manual" };
    const dest =
      p.method === "transfer"
        ? JSON.stringify({ bank: "BCA", account: "1234567890", holder: "PT Toko Uji" })
        : null;
    await sqlClient`
      insert into payments (order_id, store_id, method, provider, amount_idr, admin_fee, total, status, reff_id, channel_code, transfer_destination)
      values (${o.id}, ${storeId}, ${p.method}::payment_method, ${p.provider ?? p.method}, 114000, 0, 114000, ${p.status}::payment_status, ${number}, ${p.method}, ${dest}::jsonb)
    `;
  }
  return { id: o.id, number };
}

beforeAll(async () => {
  if (!URL) return;
  process.env.DATABASE_URL = URL;
  sqlClient = postgres(URL, { max: 6 });
  db = drizzle(sqlClient, { casing: "snake_case" });
  const [acc] = await sqlClient<{ id: string }[]>`
    insert into accounts (name) values (${`TransferPaid ${runId}`}) returning id
  `;
  accountId = acc.id;
  const [st] = await sqlClient<{ id: string }[]>`
    insert into stores (account_id, name, slug, status)
    values (${accountId}, ${`TransferPaid ${runId}`}, ${`trf-${runId}`}, 'active')
    returning id
  `;
  storeId = st.id;
});

afterAll(async () => {
  if (!sqlClient || !accountId) return;
  await sqlClient.begin(async (s) => {
    await s`set local session_replication_role = 'replica'`;
    await s`delete from platform_activity where store_id = ${storeId}`;
    await s`delete from ledger_entries where store_id = ${storeId}`;
    await s`delete from payments where store_id = ${storeId}`;
    await s`delete from orders where store_id = ${storeId}`;
    await s`delete from stores where id = ${storeId}`;
    await s`delete from accounts where id = ${accountId}`;
  });
  await sqlClient.end();
});

suite("markTransferPaidInTenant (SOM-1b CAS)", () => {
  it("marks a pending manual transfer paid, moves baru → diproses, writes audit, and writes zero ledger rows", async () => {
    const o = await seedOrder({});
    const res = await db.transaction((tx) =>
      markTransferPaidInTenant(tx as unknown as Tx, {
        storeId,
        orderNumber: o.number,
        actorEmail: "owner@tokouji.test",
      }),
    );

    expect(res).toMatchObject({
      ok: true,
      orderId: o.id,
      orderNumber: o.number,
      amountIdr: 114_000,
    });

    const [ord] = await sqlClient<{ status: string; financial_status: string }[]>`
      select status::text, financial_status from orders where id = ${o.id}
    `;
    expect(ord).toEqual({ status: "diproses", financial_status: "dibayar" });

    const [pay] = await sqlClient<{ status: string; paid_at: string | Date | null }[]>`
      select status::text, paid_at from payments where order_id = ${o.id}
    `;
    expect(pay?.status).toBe("berhasil");
    expect(pay?.paid_at).toBeTruthy();
    expect(Number.isNaN(Date.parse(String(pay?.paid_at)))).toBe(false);

    const acts = await sqlClient<{ text: string }[]>`
      select text from platform_activity where store_id = ${storeId} and text like ${`%#${o.number}%`}
    `;
    expect(acts).toHaveLength(1);
    expect(acts[0]!.text).toContain("owner@tokouji.test");
    expect(acts[0]!.text).toContain("BCA 1234567890");

    const ledger = await sqlClient<{ id: string }[]>`
      select id from ledger_entries where order_id = ${o.id}
    `;
    expect(ledger).toHaveLength(0);
  });

  it("double-click concurrency: two simultaneous transactions produce exactly ONE transition", async () => {
    const o = await seedOrder({});
    const [r1, r2] = await Promise.all([
      db.transaction((tx) =>
        markTransferPaidInTenant(tx as unknown as Tx, {
          storeId,
          orderNumber: o.number,
          actorEmail: "owner@tokouji.test",
        }),
      ),
      db.transaction((tx) =>
        markTransferPaidInTenant(tx as unknown as Tx, {
          storeId,
          orderNumber: o.number,
          actorEmail: "owner@tokouji.test",
        }),
      ),
    ]);

    const okCount = [r1, r2].filter((r) => r.ok).length;
    const alreadyCount = [r1, r2].filter((r) => !r.ok && r.code === "already_paid").length;
    expect(okCount).toBe(1);
    expect(alreadyCount).toBe(1);

    const acts = await sqlClient<{ text: string }[]>`
      select text from platform_activity where store_id = ${storeId} and text like ${`%#${o.number}%`}
    `;
    expect(acts).toHaveLength(1);
  });

  it("refuses closed orders (batal/retur) and non-transfer payments (cod/va)", async () => {
    const closed = await seedOrder({ status: "batal" });
    const rClosed = await db.transaction((tx) =>
      markTransferPaidInTenant(tx as unknown as Tx, {
        storeId,
        orderNumber: closed.number,
        actorEmail: "owner@tokouji.test",
      }),
    );
    expect(rClosed).toMatchObject({ ok: false, code: "order_closed" });

    const cod = await seedOrder({ payment: { method: "cod", status: "menunggu", provider: "cod" } });
    const rCod = await db.transaction((tx) =>
      markTransferPaidInTenant(tx as unknown as Tx, {
        storeId,
        orderNumber: cod.number,
        actorEmail: "owner@tokouji.test",
      }),
    );
    expect(rCod).toMatchObject({ ok: false, code: "not_transfer" });

    const va = await seedOrder({ payment: { method: "va", status: "menunggu", provider: "autolaris" } });
    const rVa = await db.transaction((tx) =>
      markTransferPaidInTenant(tx as unknown as Tx, {
        storeId,
        orderNumber: va.number,
        actorEmail: "owner@tokouji.test",
      }),
    );
    expect(rVa).toMatchObject({ ok: false, code: "not_transfer" });
  });
});
