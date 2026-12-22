import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import type { Sql } from "postgres";
import { countAffiliateClick } from "../../../storefront/src/lib/affiliate-click";
import { myCommissionStateSummary, myCommissions } from "./affiliate";
import type { Db } from "./auth";
import * as rep from "./report";

// F-A20 against real Postgres, every case rolled back. `account_id = me` is the only boundary on this connection.
const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
let client: Sql;
let db: Db;
beforeAll(() => {
  if (!URL) return;
  client = postgres(URL, { max: 1, onnotice: () => {} });
  db = drizzle(client, { casing: "snake_case" }) as unknown as Db;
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
const one = async (tx: Db, q: SQL) => ((await tx.execute(q)) as unknown as { id: string }[])[0]!.id;
let seq = 0;
const uniq = () => `${Date.now()}-${++seq}`;
const phone = () => `62813${String(++seq).padStart(8, "0")}`;

const account = (tx: Db) => one(tx, sql`insert into affiliate_accounts (name, email, phone, password_hash) values ('Rina', ${uniq() + "@demo.local"}, ${phone()}, 'x') returning id`);
async function store(tx: Db, enabled = true) {
  const acc = await one(tx, sql`insert into accounts (name) values ('T') returning id`);
  const id = await one(tx, sql`insert into stores (account_id, name, slug) values (${acc}, 'Toko', ${"rep-" + uniq()}) returning id`);
  await tx.execute(sql`insert into store_settings (store_id, affiliate_enabled) values (${id}, ${enabled})`);
  return id;
}
const affiliate = (tx: Db, storeId: string, accountId: string, code: string, status = "aktif") =>
  one(tx, sql`insert into affiliates (store_id, code, name, phone, status, account_id) values (${storeId}, ${code}, 'R', ${phone()}, ${status}, ${accountId}) returning id`);
async function sale(tx: Db, storeId: string, affiliateId: string, at: string, amount: number, o: { status?: string; src?: string; camp?: string } = {}) {
  const order = await one(tx, sql`insert into orders (store_id, number, status, subtotal_idr, placed_at) values (${storeId}, ${"PHI-R" + uniq()}, 'baru', ${amount * 10}, ${at}::timestamptz) returning id`);
  await tx.execute(sql`insert into affiliate_commissions (store_id, affiliate_id, order_id, source, base_idr, commission_idr, status, utm_source, utm_campaign)
    values (${storeId}, ${affiliateId}, ${order}, 'link', ${amount * 10}, ${amount}, ${o.status ?? "pending"}::affiliate_commission_status, ${o.src ?? null}, ${o.camp ?? null})`);
}
const SPAN = { from: "2026-03-01", to: "2026-03-03" };
const link = { name: "Promo Gajian", source: "instagram", path: "/produk/batik" };

suite("reports — days, links and stores tell one story (F-A20)", () => {
  it("buckets by WIB day, keeps empty days, leaves cancelled orders and other accounts out", async () => {
    await inTxn(async (tx) => {
      const [A, B, s] = [await account(tx), await account(tx), await store(tx)];
      const [a, b] = [await affiliate(tx, s, A, "AAA1"), await affiliate(tx, s, B, "BBB1")];
      await sale(tx, s, a, "2026-02-28T16:59:59Z", 1); // 28 Feb 23:59 WIB: outside
      await sale(tx, s, a, "2026-02-28T17:00:00Z", 10); // 1 Mar 00:00 WIB
      await sale(tx, s, a, "2026-03-03T16:59:59Z", 20); // 3 Mar 23:59 WIB
      await sale(tx, s, a, "2026-03-03T17:00:00Z", 2); // 4 Mar: outside
      await sale(tx, s, a, "2026-03-02T05:00:00Z", 500, { status: "batal" });
      await sale(tx, s, b, "2026-03-02T05:00:00Z", 900);
      expect(await rep.myDaily(tx, A, SPAN)).toEqual([
        { day: "2026-03-01", orders: 1, baseIdr: 100, commissionIdr: 10, clicks: 0 },
        { day: "2026-03-02", orders: 0, baseIdr: 0, commissionIdr: 0, clicks: 0 },
        { day: "2026-03-03", orders: 1, baseIdr: 200, commissionIdr: 20, clicks: 0 },
      ]);
      expect(rep.sumFigures(await rep.myDaily(tx, A, SPAN, b)).orders).toBe(0);
      expect(rep.sumFigures(await rep.myDaily(tx, A, SPAN, "junk")).orders).toBe(0);
      // The ledger, its filter counts and the CSV read the same days.
      const ledger = await myCommissions(tx, A, { span: SPAN });
      expect([ledger.count, ledger.commissionIdr]).toEqual([3, 30]);
      const states = await myCommissionStateSummary(tx, A, null, SPAN);
      expect([states.belum_selesai.count, states.batal.count]).toEqual([2, 1]);
      const csv = await rep.myExportRows(tx, A, SPAN);
      expect(csv.map((r) => [r.day, r.commissionIdr, r.state])).toEqual([["2026-03-01", 10, "belum_selesai"], ["2026-03-02", 500, "batal"], ["2026-03-03", 20, "belum_selesai"]]);
      expect(await rep.myExportRows(tx, A, SPAN, b)).toEqual([]);
    });
  });

  it("gives an order to the saved link with its UTM, the rest to the main row, and adds up to the daily totals", async () => {
    await inTxn(async (tx) => {
      const [A, B, s, s2] = [await account(tx), await account(tx), await store(tx), await store(tx)];
      const [a, a2, b] = [await affiliate(tx, s, A, "AAA1"), await affiliate(tx, s2, A, "AAA2"), await affiliate(tx, s, B, "BBB1")];
      const saved = await rep.saveLink(tx, A, { store: a, ...link });
      if (!saved.ok) throw new Error(JSON.stringify(saved));
      await rep.saveLink(tx, B, { store: b, ...link }); // the same UTM in another affiliate's hands
      const at = "2026-03-02T05:00:00Z";
      await sale(tx, s, a, at, 40, { src: "Instagram", camp: "promo-gajian" });
      await sale(tx, s, a, at, 7, { src: "tiktok", camp: "promo-gajian" });
      await sale(tx, s, a, at, 5);
      await sale(tx, s, a, at, 6, { src: "instagram", camp: "promo-lain" }); // same place, another promotion
      await sale(tx, s, a, at, 999, { status: "batal", src: "instagram", camp: "promo-gajian" });
      await sale(tx, s2, a2, at, 3, { src: "instagram", camp: "promo-gajian" });
      await sale(tx, s, b, at, 800, { src: "instagram", camp: "promo-gajian" });
      const rows = await rep.myLinkResults(tx, A, SPAN);
      expect(rows.map((r) => [r.affiliateId, r.name, r.orders, r.commissionIdr])).toEqual([
        [a, "Promo Gajian", 1, 40],
        [a, null, 3, 18],
        [a2, null, 1, 3],
      ]);
      expect(rep.sumFigures(rows)).toEqual(rep.sumFigures(await rep.myDaily(tx, A, SPAN)));
      expect(rep.byStore(rows).map((r) => [r.affiliateId, r.orders, r.commissionIdr])).toEqual([[a, 4, 58], [a2, 1, 3]]);
      expect((await rep.myExportRows(tx, A, SPAN, a)).filter((r) => r.linkName).length).toBe(2);
      expect((await rep.myLinkResults(tx, A, SPAN, b)).length).toBe(0);
    });
  });
});

suite("saved links", () => {
  it("only in my own ACTIVE programme; the same name and place is one link; archiving is mine to undo", async () => {
    await inTxn(async (tx) => {
      const [A, B, s, s2] = [await account(tx), await account(tx), await store(tx), await store(tx)];
      const [a, waiting] = [await affiliate(tx, s, A, "AAA1"), await affiliate(tx, s2, A, "AAA2", "menunggu")];
      expect(await rep.saveLink(tx, B, { store: a, ...link })).toMatchObject({ ok: false, errors: { store: expect.any(String) } });
      expect(await rep.saveLink(tx, A, { store: waiting, ...link })).toMatchObject({ ok: false, errors: { store: expect.any(String) } });
      expect(await rep.saveLink(tx, A, { store: "x", name: "!!", source: "myspace", path: "javascript:alert(1)" })).toEqual({
        ok: false,
        errors: { store: expect.any(String), name: expect.any(String), source: expect.any(String), path: expect.any(String) },
      });
      expect(await rep.saveLink(tx, A, { store: a, ...link, name: "aaa1" })).toMatchObject({ ok: false, errors: { name: expect.any(String) } });

      const r = await rep.saveLink(tx, A, { store: a, ...link, path: "https://evil.example/produk/batik?utm_source=x&gclid=1&ref=ZZZ" });
      if (!r.ok) throw new Error("not saved");
      expect((await rep.myLinkResults(tx, A, SPAN)).find((x) => x.linkId)).toMatchObject({ linkId: r.linkId, path: "/produk/batik", campaign: "promo-gajian", archived: false });
      expect(await rep.saveLink(tx, A, { store: a, ...link, name: "PROMO  gajian!" })).toMatchObject({ ok: false, errors: { name: expect.any(String) } });

      expect(await rep.setLinkArchived(tx, B, r.linkId, true)).toBe(false);
      expect(await rep.setLinkArchived(tx, A, r.linkId, true)).toBe(true);
      expect((await rep.myLinkResults(tx, A, SPAN)).find((x) => x.linkId)?.archived).toBe(true);
      expect(await rep.saveLink(tx, A, { store: a, ...link })).toEqual({ ok: true, linkId: r.linkId });
      expect((await rep.myLinkResults(tx, A, SPAN)).find((x) => x.linkId)?.archived).toBe(false);
    });
  });
});

suite("link opens", () => {
  it("adds to ONE row per link and day, and writes nothing for a code that could not earn", async () => {
    await inTxn(async (tx) => {
      const [A, s, other, off] = [await account(tx), await store(tx), await store(tx), await store(tx, false)];
      const a = await affiliate(tx, s, A, "AAA1");
      await affiliate(tx, off, A, "OFF1");
      await affiliate(tx, other, A, "WAIT1", "menunggu");
      const r = await rep.saveLink(tx, A, { store: a, ...link });
      if (!r.ok) throw new Error("not saved");
      const hit = { ref: "aaa1", source: "Instagram", campaign: "promo-gajian" };
      expect(await countAffiliateClick(tx, s, hit)).toBe(true);
      expect(await countAffiliateClick(tx, s, hit)).toBe(true);
      expect(await countAffiliateClick(tx, s, { ref: "AAA1" })).toBe(true);
      expect(await countAffiliateClick(tx, s, { ref: "AAA1", source: "a'; drop table x", campaign: 7 })).toBe(true);
      expect(await countAffiliateClick(tx, other, hit)).toBe(false); // the code of another store
      expect(await countAffiliateClick(tx, off, { ref: "OFF1" })).toBe(false); // programme switched off
      expect(await countAffiliateClick(tx, other, { ref: "WAIT1" })).toBe(false); // not approved
      expect(await countAffiliateClick(tx, s, { ref: ["AAA1"] })).toBe(false);
      const stored = (await tx.execute(sql`select link_id, clicks from affiliate_clicks where affiliate_id = ${a} order by link_id nulls last`)) as unknown as unknown[];
      expect(stored).toEqual([{ link_id: r.linkId, clicks: 2 }, { link_id: null, clicks: 2 }]);
      const [{ d }] = (await tx.execute(sql`select to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD') as d`)) as unknown as { d: string }[];
      const rows = await rep.myLinkResults(tx, A, { from: d, to: d }, a);
      expect(new Map(rows.map((x) => [x.linkId, x.clicks]))).toEqual(new Map([[null, 2], [r.linkId, 2]]));
      expect(rep.sumFigures(await rep.myDaily(tx, A, { from: d, to: d }, a)).clicks).toBe(4);
      expect((await rep.clicksCountedSince(tx))! <= d).toBe(true);
    });
  });
});

describe("delta", () => {
  it("is null without a previous period, and a real fall to zero is −100", () => {
    expect([rep.delta(5, 0), rep.delta(0, 5), rep.delta(3, 2)]).toEqual([null, -100, 50]);
  });
});
