import { randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// SOM-5 (ADR 0023): TokoΦ's platform AutoLaris callback (`/api/public/pay/callback`) settles
// TokoΦ subscription invoices ONLY. Buyer order payments (`payments`) never use the platform key
// and must never be mutated, settled, credited, or refunded by this endpoint — even if an
// authenticated callback presents a matching `payments.trx_id` or `payments.reff_id`.

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
const runId = randomUUID().slice(0, 8);
const SECRET = `cb-sub-only-${runId}`;

let client: Sql;
let POST: (request: Request) => Promise<Response>;
let accountId = "";
let storeId = "";

const sendCallback = (body: Record<string, unknown>) =>
  POST(
    new Request("http://admin.test/api/public/pay/callback", {
      method: "POST",
      headers: { "content-type": "application/json", "x-callback-token": SECRET },
      body: JSON.stringify(body),
    }),
  );

beforeAll(async () => {
  if (!URL) return;
  process.env.AUTOLARIS_CALLBACK_SECRET = SECRET;
  process.env.DATABASE_URL = URL;
  client = postgres(URL, { max: 4 });
  ({ POST } = await import("./route"));
  const [account] = await client<{ id: string }[]>`
    insert into accounts (name) values (${`CbSubOnly ${runId}`}) returning id`;
  accountId = account.id;
  const [store] = await client<{ id: string }[]>`
    insert into stores (account_id, name, slug, status) values (${accountId}, ${`CbSubOnly ${runId}`}, ${`cb-sub-only-${runId}`}, 'active')
    returning id`;
  storeId = store.id;
});

afterAll(async () => {
  if (!client) return;
  await client`delete from refunds where store_id = ${storeId}`;
  await client`delete from ledger_entries where store_id = ${storeId}`;
  await client`delete from payments where store_id = ${storeId}`;
  await client`delete from orders where store_id = ${storeId}`;
  await client`delete from stores where id = ${storeId}`;
  await client`delete from accounts where id = ${accountId}`;
  await client.end();
});

suite("SOM-5: /api/public/pay/callback never touches buyer order payments (real PostgreSQL)", () => {
  it("ignores a PAID callback matching a buyer payments row and leaves order, ledger, and refunds untouched", async () => {
    const number = `PHI-${randomUUID().slice(0, 12).toUpperCase()}`;
    const trx = `TRX-BUYER-${randomUUID().slice(0, 8)}`;
    const [o] = await client<{ id: string }[]>`
      insert into orders (store_id, number, status, financial_status, subtotal_idr, total_idr)
      values (${storeId}, ${number}, 'baru', 'pending', 100000, 100000) returning id`;
    await client`
      insert into payments (order_id, store_id, method, amount_idr, admin_fee, total, status, provider, reff_id, trx_id, channel_code)
      values (${o.id}, ${storeId}, 'qris', 100000, 0, 100000, 'menunggu', 'test-plugin', ${number}, ${trx}, 'QRIS')`;

    const res = await sendCallback({ trx_id: trx, reff_id: number, status: "PAID", amount: 100000 });
    expect(res.status).toBe(200);

    const [pay] = await client<{ status: string; paid_at: Date | null }[]>`
      select status::text, paid_at from payments where order_id = ${o.id}`;
    const [ord] = await client<{ financial_status: string }[]>`
      select financial_status::text from orders where id = ${o.id}`;
    const ledger = await client`select id from ledger_entries where order_id = ${o.id}`;
    const refunds = await client`select id from refunds where order_id = ${o.id}`;

    expect(pay).toEqual({ status: "menunggu", paid_at: null });
    expect(ord.financial_status).toBe("pending");
    expect(ledger).toHaveLength(0);
    expect(refunds).toHaveLength(0);
  });
});
