import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import type { MailMessage, MailResult } from "@tokophi/lib/mail";

vi.mock("server-only", () => ({}));
import { applyOrderStatusChange } from "./order-status";
import { queueOrderEmail } from "./order-email-queue";
import { PER_ADDRESS_PER_DAY, drainOrderEmails, orderEmail, sampleOrderEmail, stillTrue, type OrderFacts } from "./order-email";
import { settlePluginPaymentCallback } from "./plugin-payment-settlement";
import { markTransferPaidInTenant } from "./transfer-payment";

const F: OrderFacts = {
  kind: "diterima", to: "rina@contoh.test", store: "Batik Nusantara", storeUrl: "https://batik.tokophi.id", number: "PHI-1",
  status: "baru", financialStatus: "pending", totalIdr: 125000, method: "cod", transfer: null, payBefore: null, courier: "spx", awb: null,
  items: [{ title: "Kemeja", qty: 2 }],
};
const text = (o: Partial<OrderFacts>) => orderEmail({ ...F, ...o }).text.replace(/\u00a0/g, " ");

describe("order email text", () => {
  it("asks for money only when money is owed, and the right way", () => {
    expect(text({})).toMatch(/Siapkan Rp ?125\.000 untuk dibayar tunai ke kurir[\s\S]*Bayar di tempat: Rp/);
    const t = text({ method: "transfer", transfer: { bank: "BCA", account: "123", holder: "Sari" }, payBefore: new Date("2026-03-02T17:30:00Z") });
    expect(t).toMatch(/Total: Rp ?125\.000\nBank: BCA\nNomor rekening: 123\nAtas nama: Sari\nBatas transfer: 3 Maret 2026.*00[.:]30 WIB/);
    expect(text({ kind: "dikirim", status: "dikirim", financialStatus: "dibayar", method: "va", awb: "SPX9" })).not.toMatch(/Siapkan|Transfer|Bayar di tempat/);
    expect(text({ kind: "dikirim", status: "dikirim", awb: "SPX9" })).toMatch(/Siapkan Rp[\s\S]*Nomor resi: SPX9/);
    expect(text({ kind: "dikirim", status: "dikirim" })).not.toMatch(/resi/);
    expect(text({ kind: "batal", status: "batal", financialStatus: "dibayar" })).toContain("pengembalian dana");
    expect(text({ kind: "batal", status: "batal" })).toContain("jangan transfer lagi");
    expect(text({ items: Array.from({ length: 12 }, (_, i) => ({ title: `B${i}`, qty: 1 })) })).toContain("Barang lain: 2 macam");
  });
  it("the seller's sample says it is a sample", () => {
    expect(sampleOrderEmail({ to: "a@b.co", store: "S", storeUrl: "https://s.id" })).toMatchObject({ to: "a@b.co", subject: "[Contoh] Pesanan CONTOH-1 sedang dikirim" });
  });
  it("announces only what is still true", () => {
    expect(stillTrue({ ...F })).toBe(true);
    expect(stillTrue({ ...F, status: "batal" })).toBe(false);
    expect(stillTrue({ ...F, kind: "dibayar" })).toBe(false);
    expect(stillTrue({ ...F, kind: "dikirim", status: "diproses" })).toBe(false);
    expect(stillTrue({ ...F, kind: "batal", status: "batal" })).toBe(true);
  });
});

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
type Db = Parameters<typeof applyOrderStatusChange>[0];
let client: Sql;
let db: Db;
beforeAll(() => {
  if (!URL) return;
  client = postgres(URL, { max: 1, onnotice: () => {} });
  db = drizzle(client, { casing: "snake_case" }) as unknown as Db;
});
afterAll(async () => { await client?.end(); });
beforeEach(() => {
  vi.stubEnv("CF_EMAIL_ACCOUNT_ID", "0".repeat(32));
  vi.stubEnv("CF_EMAIL_TOKEN", "test");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const ROLLBACK = Symbol("rollback");
async function inTxn(fn: (tx: Db) => Promise<void>) {
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`delete from order_emails`); // rolled back with the rest
      await fn(tx as unknown as Db);
      throw ROLLBACK;
    });
  } catch (e) { if (e !== ROLLBACK) throw e; }
}
const rows = async (tx: Db, q: SQL) => (await tx.execute(q)) as unknown as Record<string, unknown>[];
const one = async (tx: Db, q: SQL) => String((await rows(tx, q))[0]!.id);
let seq = 0;
const uniq = () => `${Date.now()}${++seq}`;
async function store(tx: Db, enabled = true) {
  const acc = await one(tx, sql`insert into accounts (name) values ('T') returning id`);
  const id = await one(tx, sql`insert into stores (account_id, name, slug) values (${acc}, 'Batik', ${"em-" + uniq()}) returning id`);
  await tx.execute(sql`insert into store_settings (store_id, buyer_email_enabled) values (${id}, ${enabled})`);
  return id;
}
async function order(tx: Db, storeId: string, o: { email?: string | null; source?: string; method?: string } = {}) {
  const number = "PHI-E" + uniq();
  const id = await one(tx, sql`insert into orders (store_id, number, status, total_idr, buyer_email, source) values (${storeId}, ${number}, 'baru', 50000, ${o.email === undefined ? "rina@contoh.test" : o.email}, ${o.source ?? "storefront"}) returning id`);
  await tx.execute(sql`insert into order_line_items (order_id, title, qty) values (${id}, 'Kemeja', 2)`);
  await tx.execute(sql`insert into payments (order_id, store_id, method, amount_idr) values (${id}, ${storeId}, ${o.method ?? "cod"}::payment_method, 50000)`);
  return { id, number };
}
const queue = async (tx: Db, orderId: string) => (await rows(tx, sql`select kind, status, attempts from order_emails where order_id = ${orderId} order by created_at, kind`)).map((r) => `${r.kind}:${r.status}:${r.attempts}`);
const due = (tx: Db) => tx.execute(sql`update order_emails set next_attempt_at = now() - interval '1 second'`);
function mailbox(result: MailResult = { ok: true }) {
  const sent: MailMessage[] = [];
  return { sent, send: async (m: MailMessage) => { sent.push(m); return result; } };
}

suite("order email outbox (0149)", () => {
  it("queues only with the switch on, an email on the order, and a storefront order; once per kind", async () => {
    await inTxn(async (tx) => {
      const [on, off] = [await store(tx), await store(tx, false)];
      const cases: [string, { id: string }, number][] = [
        [on, await order(tx, on), 1], [off, await order(tx, off), 0], [on, await order(tx, on, { email: null }), 0],
        [on, await order(tx, on, { source: "seller" }), 0], [off, await order(tx, on), 0],
      ];
      for (const [storeId, o, n] of cases) {
        await queueOrderEmail(tx, { storeId, orderId: o.id, kind: "diterima" });
        await queueOrderEmail(tx, { storeId, orderId: o.id, kind: "diterima" });
        expect((await queue(tx, o.id)).length).toBe(n);
      }
    });
  });

  it("follows the order: shipped, voided, shipped again, and a paid transfer", async () => {
    await inTxn(async (tx) => {
      const s = await store(tx);
      const o = await order(tx, s, { method: "transfer" });
      expect((await markTransferPaidInTenant(tx as never, { storeId: s, orderNumber: o.number, actorEmail: "x@y.z" })).ok).toBe(true);
      expect(await queue(tx, o.id)).toEqual(["dibayar:antre:0"]);
      const move = (from: string, to: string) => applyOrderStatusChange(tx, { storeId: s, order: { id: o.id, status: from as never }, status: to as never });
      await move("diproses", "dikirim");
      const box = mailbox();
      expect(await drainOrderEmails(tx, box.send)).toEqual({ sent: 2, failed: 0, skipped: 0 });
      await move("dikirim", "diproses");
      await move("diproses", "dikirim");
      expect(await drainOrderEmails(tx, box.send)).toMatchObject({ sent: 1 });
      expect(await drainOrderEmails(tx, box.send)).toMatchObject({ sent: 0 });
      const gone = await order(tx, s);
      await applyOrderStatusChange(tx, { storeId: s, order: { id: gone.id, status: "baru" }, status: "batal" });
      expect(await queue(tx, gone.id)).toEqual(["batal:antre:0"]);
      expect(box.sent.map((m) => m.subject.replace(o.number, "N"))).toEqual(["Pembayaran pesanan N diterima", "Pesanan N sedang dikirim", "Pesanan N sedang dikirim"]);
    });
  });

  it("a payment confirmed by a plugin is announced once; one for a cancelled order is not", async () => {
    await inTxn(async (tx) => {
      const s = await store(tx);
      const [live, dead] = [await order(tx, s, { method: "va" }), await order(tx, s, { method: "va" })];
      await tx.execute(sql`update orders set status = 'batal' where id = ${dead.id}`);
      for (const o of [live, dead, live]) {
        await tx.execute(sql`update payments set provider = 'uji', reff_id = ${o.number} where order_id = ${o.id}`);
        await settlePluginPaymentCallback(tx as never, "uji", { outcome: "paid", storeId: s, orderNumber: o.number, reffId: o.number } as never);
      }
      expect([await queue(tx, live.id), await queue(tx, dead.id)]).toEqual([["dibayar:antre:0"], []]);
    });
  });

  it("goes to the address on the order, never to the customer row someone else can overwrite", async () => {
    await inTxn(async (tx) => {
      const s = await store(tx);
      const o = await order(tx, s);
      const cust = await one(tx, sql`insert into customers (store_id, name, email, phone) values (${s}, 'X', 'penyusup@contoh.test', ${"62" + uniq()}) returning id`);
      await tx.execute(sql`update orders set customer_id = ${cust} where id = ${o.id}`);
      await queueOrderEmail(tx, { storeId: s, orderId: o.id, kind: "diterima" });
      const box = mailbox();
      await drainOrderEmails(tx, box.send);
      expect(box.sent.map((m) => [m.to, m.fromName])).toEqual([["rina@contoh.test", "Batik via TokoΦ"]]);
      expect(box.sent[0]!.text).toContain("Kemeja: 2 pcs");
    });
  });

  it("skips what is stale, switched off, no longer true, or over the per-address limit", async () => {
    await inTxn(async (tx) => {
      const s = await store(tx);
      const [stale, gone] = [await order(tx, s), await order(tx, s)];
      for (const o of [stale, gone]) await queueOrderEmail(tx, { storeId: s, orderId: o.id, kind: "diterima" });
      await tx.execute(sql`update order_emails set created_at = now() - interval '25 hours' where order_id = ${stale.id}`);
      await tx.execute(sql`update orders set status = 'batal' where id = ${gone.id}`);
      const box = mailbox();
      expect(await drainOrderEmails(tx, box.send)).toEqual({ sent: 0, failed: 0, skipped: 2 });
      for (let i = 0; i < PER_ADDRESS_PER_DAY + 1; i++) await queueOrderEmail(tx, { storeId: s, orderId: (await order(tx, s, { email: "korban@contoh.test" })).id, kind: "diterima" });
      await drainOrderEmails(tx, box.send);
      await drainOrderEmails(tx, box.send);
      expect(box.sent.length).toBe(PER_ADDRESS_PER_DAY);
      const off = await order(tx, s);
      await queueOrderEmail(tx, { storeId: s, orderId: off.id, kind: "diterima" });
      await tx.execute(sql`update store_settings set buyer_email_enabled = false where store_id = ${s}`);
      expect(await drainOrderEmails(tx, box.send)).toMatchObject({ sent: 0, skipped: 1 });
    });
  });

  it("a temporary refusal ends the tick and is retried later, five times at most; a permanent one is not", async () => {
    await inTxn(async (tx) => {
      const s = await store(tx);
      const [a, b] = [await order(tx, s), await order(tx, s)];
      for (const o of [a, b]) await queueOrderEmail(tx, { storeId: s, orderId: o.id, kind: "diterima" });
      const down = mailbox({ ok: false, reason: "provider", retry: true });
      expect(await drainOrderEmails(tx, down.send)).toMatchObject({ failed: 1 });
      expect(down.sent.length).toBe(1);
      await drainOrderEmails(tx, down.send); // the first row waits; only the other one is due
      expect([await queue(tx, a.id), await queue(tx, b.id)]).toEqual([["diterima:antre:1"], ["diterima:antre:1"]]);
      for (let i = 0; i < 12; i++) { await due(tx); await drainOrderEmails(tx, down.send); }
      expect([await queue(tx, a.id), await queue(tx, b.id)]).toEqual([["diterima:gagal:5"], ["diterima:gagal:5"]]);
      const c = await order(tx, s);
      await queueOrderEmail(tx, { storeId: s, orderId: c.id, kind: "diterima" });
      await drainOrderEmails(tx, mailbox({ ok: false, reason: "provider", retry: false }).send);
      expect(await queue(tx, c.id)).toEqual(["diterima:gagal:1"]);
      vi.stubEnv("CF_EMAIL_TOKEN", "");
      expect(await drainOrderEmails(tx, down.send)).toEqual({ sent: 0, failed: 0, skipped: 0 });
    });
  });
});
