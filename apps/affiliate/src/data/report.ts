// F-A20: what the Dashboard, Link promosi and Laporan read. Same boundary as affiliate.ts: the owner connection, so
// EVERY query carries `account_id = <me>`, and no buyer data is selected.
//
// An order belongs to the WIB day it was placed. Orders, goods value and commission leave cancelled orders out.
// A commission belongs to a saved link when its frozen UTM equals the link's (source, campaign); everything else
// (typed codes, the store's main link, older links) is the ONE row without a link, so the rows always add up to the
// totals. Clicks follow the same rule at the moment they are counted.
import * as schema from "@tokophi/db/schema";
import { DEFAULT_PROMO_SOURCE, PROMO_SOURCES, promoCampaignSlug, promoPath } from "@tokophi/lib/affiliate";
import { wibDay, type DaySpan } from "@tokophi/lib/date-range";
import { isUuid } from "@tokophi/lib/uuid";
import { and, desc, eq, sql } from "drizzle-orm";
import { STATE, itsOrder, placedIn, type CommissionState } from "./affiliate";
import type { Db } from "./auth";

const c = schema.affiliateCommissions;
const a = schema.affiliates;
const l = schema.affiliateLinks;
const k = schema.affiliateClicks;

/** One day or a sum of days. */
export type Figures = { orders: number; baseIdr: number; commissionIdr: number; clicks: number };
export type DayFigures = Figures & { day: string };

const ZERO: Figures = { orders: 0, baseIdr: 0, commissionIdr: 0, clicks: 0 };
export const sumFigures = (rows: readonly Figures[]): Figures =>
  rows.reduce(
    (t, r) => ({ orders: t.orders + r.orders, baseIdr: t.baseIdr + r.baseIdr, commissionIdr: t.commissionIdr + r.commissionIdr, clicks: t.clicks + r.clicks }),
    ZERO,
  );

/** Change against the previous period in percent; null when there is nothing to compare with. */
export const delta = (now: number, before: number): number | null => (before === 0 ? null : ((now - before) / before) * 100);

/** Every day of `span`, days without orders included. `store` is one of my affiliate ids. */
export async function myDaily(db: Db, accountId: string, span: DaySpan, store?: string | null): Promise<DayFigures[]> {
  const mine = and(eq(a.accountId, accountId), store ? (isUuid(store) ? eq(a.id, store) : sql`false`) : undefined);
  const day = sql<string>`to_char(${schema.orders.placedAt} at time zone 'Asia/Jakarta', 'YYYY-MM-DD')`;
  const clickDay = sql<string>`to_char(${k.day}, 'YYYY-MM-DD')`;
  const [days, orders, clicks] = await Promise.all([
    db.execute(sql`select to_char(d, 'YYYY-MM-DD') as day from generate_series(${span.from}::date, ${span.to}::date, interval '1 day') d order by d`) as unknown as Promise<{ day: string }[]>,
    db
      .select({
        day,
        orders: sql<number>`count(*)`.mapWith(Number),
        baseIdr: sql<number>`coalesce(sum(${c.baseIdr}), 0)`.mapWith(Number),
        commissionIdr: sql<number>`coalesce(sum(${c.commissionIdr}), 0)`.mapWith(Number),
      })
      .from(c)
      .innerJoin(a, and(eq(a.id, c.affiliateId), eq(a.storeId, c.storeId)))
      .innerJoin(schema.orders, itsOrder)
      .where(and(mine, sql`${c.status} <> 'batal'`, placedIn(span)))
      .groupBy(sql`1`),
    db
      .select({ day: clickDay, clicks: sql<number>`sum(${k.clicks})`.mapWith(Number) })
      .from(k)
      .innerJoin(a, and(eq(a.id, k.affiliateId), eq(a.storeId, k.storeId)))
      .where(and(mine, sql`${k.day} between ${span.from}::date and ${span.to}::date`))
      .groupBy(sql`1`),
  ]);
  const byDay = new Map(orders.map((o) => [o.day, o]));
  const clicksByDay = new Map(clicks.map((x) => [x.day, x.clicks]));
  return days.map(({ day: d }) => ({ ...ZERO, ...byDay.get(d), day: d, clicks: clicksByDay.get(d) ?? 0 }));
}

/** The first day any link open was counted on this server, or null. Before it a click figure is unknown, not zero. */
export async function clicksCountedSince(db: Db): Promise<string | null> {
  const [r] = await db.select({ day: sql<string | null>`to_char(min(${k.day}), 'YYYY-MM-DD')` }).from(k);
  return r?.day ?? null;
}

export type LinkRow = Figures & {
  /** null = the row for everything that did not come through a saved link. */
  linkId: string | null;
  affiliateId: string;
  storeName: string;
  storeSlug: string;
  primaryHost: string | null;
  code: string;
  status: "menunggu" | "aktif" | "ditolak" | "nonaktif";
  name: string | null;
  source: string | null;
  campaign: string | null;
  path: string;
  createdAt: Date | null;
  archived: boolean;
};

/**
 * Every saved link of MY programmes with its results in `span`, plus one row per programme for the rest. Best
 * commission first. Rows add up to `myDaily` of the same span (pinned by a test).
 */
export async function myLinkResults(db: Db, accountId: string, span: DaySpan, store?: string | null): Promise<LinkRow[]> {
  if (store && !isUuid(store)) return [];
  const mine = and(eq(a.accountId, accountId), store ? eq(a.id, store) : undefined);
  const linkOf = and(
    eq(l.affiliateId, c.affiliateId),
    eq(l.source, sql`lower(${c.utmSource})`),
    eq(l.campaign, sql`lower(${c.utmCampaign})`),
  );
  const [programmes, links, orders, clicks] = await Promise.all([
    db
      .select({
        affiliateId: a.id,
        storeName: schema.stores.name,
        storeSlug: schema.stores.slug,
        primaryHost: sql<string | null>`(select d.host from store_domains d where d.store_id = "stores"."id" and d.status = 'active' and d.is_primary = true limit 1)`,
        code: a.code,
        status: a.status,
      })
      .from(a)
      .innerJoin(schema.stores, eq(schema.stores.id, a.storeId))
      .where(mine)
      .orderBy(schema.stores.name),
    db
      .select({
        linkId: l.id,
        affiliateId: l.affiliateId,
        name: l.name,
        source: l.source,
        campaign: l.campaign,
        path: l.path,
        createdAt: l.createdAt,
        archivedAt: l.archivedAt,
      })
      .from(l)
      .innerJoin(a, and(eq(a.id, l.affiliateId), eq(a.storeId, l.storeId)))
      .where(mine)
      .orderBy(desc(l.createdAt)),
    db
      .select({
        affiliateId: c.affiliateId,
        linkId: l.id,
        orders: sql<number>`count(*)`.mapWith(Number),
        baseIdr: sql<number>`coalesce(sum(${c.baseIdr}), 0)`.mapWith(Number),
        commissionIdr: sql<number>`coalesce(sum(${c.commissionIdr}), 0)`.mapWith(Number),
      })
      .from(c)
      .innerJoin(a, and(eq(a.id, c.affiliateId), eq(a.storeId, c.storeId)))
      .innerJoin(schema.orders, itsOrder)
      .leftJoin(l, linkOf)
      .where(and(mine, sql`${c.status} <> 'batal'`, placedIn(span)))
      .groupBy(c.affiliateId, l.id),
    db
      .select({ affiliateId: k.affiliateId, linkId: k.linkId, clicks: sql<number>`sum(${k.clicks})`.mapWith(Number) })
      .from(k)
      .innerJoin(a, and(eq(a.id, k.affiliateId), eq(a.storeId, k.storeId)))
      .where(and(mine, sql`${k.day} between ${span.from}::date and ${span.to}::date`))
      .groupBy(k.affiliateId, k.linkId),
  ]);
  const key = (affiliateId: string, linkId: string | null) => `${affiliateId}:${linkId ?? ""}`;
  const orderBy = new Map(orders.map((o) => [key(o.affiliateId, o.linkId), o]));
  const clickBy = new Map(clicks.map((x) => [key(x.affiliateId, x.linkId), x.clicks]));
  const figures = (affiliateId: string, linkId: string | null): Figures => {
    const o = orderBy.get(key(affiliateId, linkId));
    return { orders: o?.orders ?? 0, baseIdr: o?.baseIdr ?? 0, commissionIdr: o?.commissionIdr ?? 0, clicks: clickBy.get(key(affiliateId, linkId)) ?? 0 };
  };
  const rows = programmes.flatMap((p): LinkRow[] => [
    { ...p, linkId: null, name: null, source: null, campaign: null, path: "/", createdAt: null, archived: false, ...figures(p.affiliateId, null) },
    ...links
      .filter((x) => x.affiliateId === p.affiliateId)
      .map(({ archivedAt, ...x }) => ({ ...p, ...x, archived: archivedAt !== null, ...figures(p.affiliateId, x.linkId) })),
  ]);
  return rows.sort((x, y) => y.commissionIdr - x.commissionIdr || y.orders - x.orders || y.clicks - x.clicks);
}

export type StoreRow = Figures & { affiliateId: string; storeName: string; status: LinkRow["status"] };

/** The same rows added up per programme. */
export function byStore(rows: readonly LinkRow[]): StoreRow[] {
  const m = new Map<string, LinkRow[]>();
  for (const r of rows) m.set(r.affiliateId, [...(m.get(r.affiliateId) ?? []), r]);
  return [...m.values()]
    .map((g) => ({ affiliateId: g[0]!.affiliateId, storeName: g[0]!.storeName, status: g[0]!.status, ...sumFigures(g) }))
    .sort((x, y) => y.commissionIdr - x.commissionIdr || y.orders - x.orders || y.clicks - x.clicks);
}

export type LinkInput = { store: string; name: string; source: string; path: string };
export type LinkErrors = Partial<Record<"store" | "name" | "source" | "path", string>>;
export type SaveLinkResult = { ok: true; linkId: string } | { ok: false; errors: LinkErrors };

/** Links one programme may hold, archived ones included. */
export const LINK_LIMIT = 200;
const SOURCES = new Set<string>([...PROMO_SOURCES.map((s) => s.value), DEFAULT_PROMO_SOURCE]);

/**
 * Save a promotion link in one of MY approved programmes. The same name in the same place is the same link: a live
 * one is refused, an archived one comes back with its results.
 */
export async function saveLink(db: Db, accountId: string, input: LinkInput): Promise<SaveLinkResult> {
  const errors: LinkErrors = {};
  const name = input.name.replace(/\s+/g, " ").trim().slice(0, 60);
  const campaign = promoCampaignSlug(name);
  const path = promoPath(input.path);
  if (!isUuid(input.store)) errors.store = "Pilih toko.";
  if (!campaign) errors.name = name ? "Pakai huruf atau angka untuk nama promosi." : "Isi nama promosi.";
  if (!SOURCES.has(input.source)) errors.source = "Pilih tempat link dibagikan.";
  if (path === null || path.length > 500) errors.path = "Isi alamat halaman toko, mis. /produk/batik-parang.";
  if (Object.keys(errors).length || path === null) return { ok: false, errors };
  return db.transaction(async (tx): Promise<SaveLinkResult> => {
    // The programme row is locked, so the count below cannot be passed by two tabs at once.
    const [p] = await tx
      .select({ id: a.id, storeId: a.storeId, code: a.code })
      .from(a)
      .where(and(eq(a.id, input.store), eq(a.accountId, accountId), eq(a.status, "aktif")))
      .for("update")
      .limit(1);
    if (!p) return { ok: false, errors: { store: "Pilih toko yang sudah menyetujui Anda." } };
    // The bare code is what the main link carries as its campaign: a saved link must not swallow those results.
    if (campaign === promoCampaignSlug(p.code)) return { ok: false, errors: { name: "Nama ini sama dengan kode Anda. Pakai nama lain." } };
    const [n] = await tx.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(l).where(eq(l.affiliateId, p.id));
    if ((n?.n ?? 0) >= LINK_LIMIT) return { ok: false, errors: { store: `Maksimal ${LINK_LIMIT} link per toko.` } };
    const [row] = await tx
      .insert(l)
      .values({ storeId: p.storeId, affiliateId: p.id, name, source: input.source, campaign, path })
      .onConflictDoUpdate({
        target: [l.affiliateId, l.source, l.campaign],
        set: { name, path, archivedAt: null },
        setWhere: sql`${l.archivedAt} is not null`,
      })
      .returning({ id: l.id });
    return row ? { ok: true, linkId: row.id } : { ok: false, errors: { name: "Link dengan nama dan tempat ini sudah ada." } };
  });
}

/** Archive or bring back one of MY links; false when it is not mine. */
export async function setLinkArchived(db: Db, accountId: string, linkId: string, archived: boolean): Promise<boolean> {
  if (!isUuid(linkId)) return false;
  const rows = await db
    .update(l)
    .set({ archivedAt: archived ? sql`now()` : null })
    .where(and(eq(l.id, linkId), sql`exists (select 1 from affiliates x where x.id = ${l.affiliateId} and x.account_id = ${accountId})`))
    .returning({ id: l.id });
  return rows.length === 1;
}

export type ExportRow = {
  orderNumber: string;
  day: string;
  storeName: string;
  code: string;
  source: string;
  linkName: string | null;
  utmSource: string | null;
  utmCampaign: string | null;
  baseIdr: number;
  rateNote: string | null;
  commissionIdr: number;
  state: CommissionState;
  paidAt: Date | null;
};
/** Rows one CSV may hold; one more is read so the caller can tell a full file from a cut one. */
export const EXPORT_LIMIT = 10_000;

export async function myExportRows(db: Db, accountId: string, span: DaySpan, store?: string | null): Promise<ExportRow[]> {
  if (store && !isUuid(store)) return [];
  const rows = await db
    .select({
      orderNumber: schema.orders.number,
      placedAt: schema.orders.placedAt,
      storeName: schema.stores.name,
      code: a.code,
      source: c.source,
      linkName: l.name,
      utmSource: c.utmSource,
      utmCampaign: c.utmCampaign,
      baseIdr: c.baseIdr,
      rateNote: c.rateNote,
      commissionIdr: c.commissionIdr,
      state: STATE,
      paidAt: c.paidAt,
    })
    .from(c)
    .innerJoin(a, and(eq(a.id, c.affiliateId), eq(a.storeId, c.storeId)))
    .innerJoin(schema.stores, eq(schema.stores.id, c.storeId))
    .innerJoin(schema.orders, itsOrder)
    .leftJoin(l, and(eq(l.affiliateId, c.affiliateId), eq(l.source, sql`lower(${c.utmSource})`), eq(l.campaign, sql`lower(${c.utmCampaign})`)))
    .where(and(eq(a.accountId, accountId), store ? eq(a.id, store) : undefined, placedIn(span)))
    .orderBy(schema.orders.placedAt, c.id)
    .limit(EXPORT_LIMIT + 1);
  return rows.map(({ placedAt, ...r }) => ({ ...r, day: wibDay(placedAt) }));
}
