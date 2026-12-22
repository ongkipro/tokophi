// Affiliate area (ADR 0022, AFFILIATE-P2) — ported from the never-merged PR #424/#455 account app
// (`apps/account/src/data/affiliate.ts`), re-keyed from the buyer account to the affiliate's OWN account.
//
// One account, many stores: each store keeps its own `affiliates` row (the merchant approves per store,
// pays per store); `affiliates.account_id` links the rows to the account. Owner connection — so EVERY
// query here carries `account_id = <me>` (and `store_id` from the affiliate row itself on every child
// read). An account never sees another account's rows, and no buyer personal data is ever selected:
// a commission names the order NUMBER only.
import * as schema from "@tokophi/db/schema";
import { hashInvite } from "@tokophi/lib/affiliate-invite";
import { promoLabel, suggestAffiliateCode } from "@tokophi/lib/affiliate";
import { BUMP_SQL } from "@tokophi/lib/rate-limit-store";
import { isUuid } from "@tokophi/lib/uuid";
import { and, desc, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "./auth";
import { hostFromInput } from "../lib/nav";

export type CommissionState = "belum_selesai" | "ditahan" | "siap" | "dibayar" | "batal";
export const COMMISSION_STATES: readonly CommissionState[] = ["belum_selesai", "ditahan", "siap", "dibayar", "batal"];
export type Totals = { heldIdr: number; readyIdr: number; paidIdr: number };

const c = schema.affiliateCommissions;
const a = schema.affiliates;
const READY = sql`${c.status} = 'pending' and ${c.eligibleAt} is not null and ${c.eligibleAt} <= now()`;
// The ONE derivation of a commission's state for the affiliate (summary tiles, ledger, filter): the
// stored status says paid/cancelled; "ready" is derived from the hold date, so no cron is needed.
const STATE = sql<CommissionState>`case when ${c.status} = 'dibayar' then 'dibayar' when ${c.status} = 'batal' then 'batal'
  when ${READY} then 'siap' when ${c.eligibleAt} is not null then 'ditahan' else 'belum_selesai' end`;
const totalsCols = {
  heldIdr: sql<number>`coalesce(sum(${c.commissionIdr}) filter (where ${c.status} = 'pending' and not (${READY})), 0)`.mapWith(Number),
  readyIdr: sql<number>`coalesce(sum(${c.commissionIdr}) filter (where ${READY}), 0)`.mapWith(Number),
  paidIdr: sql<number>`coalesce(sum(${c.commissionIdr}) filter (where ${c.status} = 'dibayar'), 0)`.mapWith(Number),
};

/** Join ATTEMPTS per account per hour (shared DB counter, so it holds across replicas). */
export const JOIN_LIMIT_PER_HOUR = 5;

/** Lock the account row FOR UPDATE; true only while it is not disabled. Call inside a transaction. */
async function lockLiveAccount(tx: Db, accountId: string): Promise<boolean> {
  const rows = (await tx.execute(
    sql`select disabled_at from affiliate_accounts where id = ${accountId} for update`,
  )) as unknown as { disabled_at: Date | null }[];
  return rows.length === 1 && rows[0].disabled_at === null;
}

export type MyStore = {
  affiliateId: string;
  storeName: string;
  storeSlug: string;
  /** Active primary custom domain if configured (`store_domains`), else null. */
  primaryHost: string | null;
  code: string;
  status: "menunggu" | "aktif" | "ditolak" | "nonaktif";
  orders: number;
  /** The commission hold after the order is done (`store_settings.affiliate_hold_days`). */
  holdDays: number;
  /** The store's default rate in basis points; products may differ. Null = no settings row. */
  rateBps: number | null;
} & Totals;

/** My programmes; `only` narrows it to one of MY affiliate ids in SQL (the account predicate stays). */
export async function myAffiliateStores(db: Db, accountId: string, only?: string): Promise<MyStore[]> {
  return db
    .select({
      affiliateId: a.id,
      storeName: schema.stores.name,
      storeSlug: schema.stores.slug,
      primaryHost: sql<string | null>`(select d.host from store_domains d where d.store_id = "stores"."id" and d.status = 'active' and d.is_primary = true limit 1)`,
      code: a.code,
      status: a.status,
      orders: sql<number>`count(${c.id}) filter (where ${c.status} <> 'batal')`.mapWith(Number),
      holdDays: sql<number>`coalesce(${schema.storeSettings.affiliateHoldDays}, 3)`.mapWith(Number),
      rateBps: schema.storeSettings.affiliateRateBps,
      ...totalsCols,
    })
    .from(a)
    .innerJoin(schema.stores, eq(schema.stores.id, a.storeId))
    .leftJoin(schema.storeSettings, eq(schema.storeSettings.storeId, a.storeId))
    .leftJoin(c, and(eq(c.affiliateId, a.id), eq(c.storeId, a.storeId)))
    .where(and(eq(a.accountId, accountId), only ? eq(a.id, only) : undefined))
    .groupBy(a.id, schema.stores.id, schema.storeSettings.storeId)
    .orderBy(schema.stores.name);
}

export type Commission = {
  affiliateId: string;
  storeName: string;
  orderNumber: string;
  placedAt: Date;
  source: string;
  utmSource: string | null;
  utmCampaign: string | null;
  code: string;
  baseIdr: number;
  commissionIdr: number;
  rateNote: string | null;
  state: CommissionState;
  eligibleAt: Date | null;
  paidAt: Date | null;
  paidNote: string | null;
};
export type Ledger = {
  rows: Commission[];
  count: number;
  baseIdr: number;
  commissionIdr: number;
  canceledCount: number;
  canceledIdr: number;
  page: number;
  pages: number;
};

export type StateSummary = Record<CommissionState, { count: number; totalIdr: number }>;

/** Lightweight per-state counts and IDR sums in a single GROUP BY query (avoids fetching ledger pages just for totals). */
export async function myCommissionStateSummary(db: Db, accountId: string, store?: string | null): Promise<StateSummary> {
  const summary: StateSummary = {
    belum_selesai: { count: 0, totalIdr: 0 },
    ditahan: { count: 0, totalIdr: 0 },
    siap: { count: 0, totalIdr: 0 },
    dibayar: { count: 0, totalIdr: 0 },
    batal: { count: 0, totalIdr: 0 },
  };
  if (store && !isUuid(store)) return summary;
  const rows = await db
    .select({
      state: STATE,
      count: sql<number>`count(*)`.mapWith(Number),
      totalIdr: sql<number>`coalesce(sum(${c.commissionIdr}), 0)`.mapWith(Number),
    })
    .from(c)
    .innerJoin(a, and(eq(a.id, c.affiliateId), eq(a.storeId, c.storeId)))
    .where(and(eq(a.accountId, accountId), store ? eq(c.affiliateId, store) : undefined))
    .groupBy(STATE);
  for (const r of rows) {
    if (r.state in summary) summary[r.state] = { count: r.count, totalIdr: r.totalIdr };
  }
  return summary;
}

export type PromoResult = { label: string; orders: number; commissionIdr: number };
/** Lines shown in "Hasil per promosi". */
export const PROMO_LIMIT = 10;

/**
 * F-A19: which promotion brings MY orders in one programme — best commission first, cancelled orders left out.
 * Grouped in SQL on the stored values, then merged on what the reader sees (a tagless link and the default tag
 * are both "Link"). The values are a visitor's own text, so the number of groups read is capped.
 */
export async function myPromoResults(db: Db, accountId: string, affiliateId: string): Promise<PromoResult[]> {
  if (!isUuid(affiliateId)) return [];
  const rows = await db
    .select({
      source: c.source,
      utmSource: c.utmSource,
      utmCampaign: c.utmCampaign,
      code: a.code,
      orders: sql<number>`count(*)`.mapWith(Number),
      commissionIdr: sql<number>`coalesce(sum(${c.commissionIdr}), 0)`.mapWith(Number),
    })
    .from(c)
    .innerJoin(a, and(eq(a.id, c.affiliateId), eq(a.storeId, c.storeId)))
    .where(and(eq(a.accountId, accountId), eq(c.affiliateId, affiliateId), sql`${c.status} <> 'batal'`))
    .groupBy(c.source, c.utmSource, c.utmCampaign, a.code)
    .orderBy(desc(sql`sum(${c.commissionIdr})`))
    .limit(200);
  const merged = new Map<string, PromoResult>();
  for (const r of rows) {
    const label = promoLabel(r);
    const m = merged.get(label) ?? { label, orders: 0, commissionIdr: 0 };
    merged.set(label, { label, orders: m.orders + r.orders, commissionIdr: m.commissionIdr + r.commissionIdr });
  }
  return [...merged.values()].sort((x, y) => y.commissionIdr - x.commissionIdr || y.orders - x.orders).slice(0, PROMO_LIMIT);
}

/** Rows shown per ledger page; the count and totals always cover the whole filtered set. */
export const LEDGER_LIMIT = 50;

/** `?page=` → a 1-based page inside `pages`; anything else (missing, junk, out of range) clamps, never errors. */
export function ledgerPage(raw: unknown, pages: number): number {
  const n = typeof raw === "string" && /^\d{1,6}$/.test(raw) ? Number(raw) : 1;
  return Math.min(Math.max(n, 1), Math.max(pages, 1));
}

/**
 * One commission ledger across every programme of MY account, newest order first. `store` is one of
 * my affiliate ids; another account's id simply matches nothing. The single `account_id = me` predicate
 * is the boundary — this runs on the owner connection.
 * When `state !== "batal"`, `commissionIdr` and `baseIdr` exclude canceled (`batal`) rows so "Semua" matches MoneySummary.
 */
export async function myCommissions(
  db: Db,
  accountId: string,
  opts: { store?: string | null; state?: CommissionState | null; page?: string | null } = {},
): Promise<Ledger> {
  const empty: Ledger = { rows: [], count: 0, baseIdr: 0, commissionIdr: 0, canceledCount: 0, canceledIdr: 0, page: 1, pages: 1 };
  if (opts.store && !isUuid(opts.store)) return empty;
  const where = and(
    eq(a.accountId, accountId),
    opts.store ? eq(c.affiliateId, opts.store) : undefined,
    opts.state ? sql`(${STATE}) = ${opts.state}` : undefined,
  );
  const excludeCanceled = opts.state !== "batal";
  // Totals first: the page number is clamped against the REAL page count, so a stale `?page=9` after
  // the set shrank shows the last page instead of an empty table that reads like "no commission".
  const [sum] = await db
    .select({
      count: sql<number>`count(*)`.mapWith(Number),
      baseIdr: excludeCanceled
        ? sql<number>`coalesce(sum(${c.baseIdr}) filter (where ${c.status} <> 'batal'), 0)`.mapWith(Number)
        : sql<number>`coalesce(sum(${c.baseIdr}), 0)`.mapWith(Number),
      commissionIdr: excludeCanceled
        ? sql<number>`coalesce(sum(${c.commissionIdr}) filter (where ${c.status} <> 'batal'), 0)`.mapWith(Number)
        : sql<number>`coalesce(sum(${c.commissionIdr}), 0)`.mapWith(Number),
      canceledCount: sql<number>`count(*) filter (where ${c.status} = 'batal')`.mapWith(Number),
      canceledIdr: sql<number>`coalesce(sum(${c.commissionIdr}) filter (where ${c.status} = 'batal'), 0)`.mapWith(Number),
    })
    .from(c)
    .innerJoin(a, and(eq(a.id, c.affiliateId), eq(a.storeId, c.storeId)))
    .where(where);
  const count = sum?.count ?? 0;
  if (count === 0) return empty;
  const pages = Math.ceil(count / LEDGER_LIMIT);
  const page = ledgerPage(opts.page ?? null, pages);
  const rows = await db
    .select({
      affiliateId: c.affiliateId,
      storeName: schema.stores.name,
      orderNumber: schema.orders.number,
      placedAt: schema.orders.placedAt,
      source: c.source,
      utmSource: c.utmSource,
      utmCampaign: c.utmCampaign,
      code: a.code,
      baseIdr: c.baseIdr,
      commissionIdr: c.commissionIdr,
      rateNote: c.rateNote,
      state: STATE,
      eligibleAt: c.eligibleAt,
      paidAt: c.paidAt,
      paidNote: c.paidNote,
    })
    .from(c)
    .innerJoin(a, and(eq(a.id, c.affiliateId), eq(a.storeId, c.storeId)))
    .innerJoin(schema.stores, eq(schema.stores.id, c.storeId))
    .innerJoin(schema.orders, and(eq(schema.orders.id, c.orderId), eq(schema.orders.storeId, c.storeId)))
    .where(where)
    .orderBy(desc(schema.orders.placedAt), desc(c.id))
    .limit(LEDGER_LIMIT)
    .offset((page - 1) * LEDGER_LIMIT);
  return {
    rows,
    count,
    baseIdr: sum?.baseIdr ?? 0,
    commissionIdr: sum?.commissionIdr ?? 0,
    canceledCount: sum?.canceledCount ?? 0,
    canceledIdr: sum?.canceledIdr ?? 0,
    page,
    pages,
  };
}

/** `•••• 7801` — the payout account is shown, never handed out: only the last 4 digits leave the DB layer. */
export function maskAccount(n: string | null): string | null {
  const d = (n ?? "").replace(/\D/g, "");
  return !d.length ? null : d.length <= 4 ? "••••" : `•••• ${d.slice(-4)}`;
}
/** `Rina Wulandari` → `R*** W***`: enough to recognise, not enough to copy. */
export function maskHolder(n: string | null): string | null {
  const w = (n ?? "").trim().split(/\s+/).filter(Boolean);
  return w.length ? w.map((x) => `${x[0]!.toUpperCase()}***`).join(" ") : null;
}

export type ProductOverride = { title: string; handle: string; rateBps: number };

export type MyStoreDetail = MyStore & {
  /** One page of this programme's commissions; `ledger.count` covers them all. */
  ledger: Ledger;
  /** Masked, read-only: a payout account the affiliate could edit is a fraud path. */
  payout: { bankName: string | null; account: string | null; holder: string | null };
  /** The store's WhatsApp (digits, `62…`) for payment questions, or null. */
  storeWhatsapp: string | null;
  /** ACTIVE products with their own commission rate (incl. 0%). Never a draft: its title is unreleased. */
  overrides: ProductOverride[];
};

/** One of MY affiliate rows, or null — another account's id answers exactly like an unknown one. */
export async function myAffiliateDetail(
  db: Db,
  accountId: string,
  affiliateId: string,
  pageOrOpts?: string | null | { state?: CommissionState | null; page?: string | null },
): Promise<MyStoreDetail | null> {
  if (!isUuid(affiliateId)) return null;
  const opts = typeof pageOrOpts === "object" && pageOrOpts !== null ? pageOrOpts : { page: pageOrOpts ?? null };
  const [head] = await myAffiliateStores(db, accountId, affiliateId);
  if (!head) return null;
  const [[extra], ledger] = await Promise.all([
    db
      .select({
        storeId: a.storeId,
        bankName: a.bankName,
        bankAccount: a.bankAccount,
        bankHolder: a.bankHolder,
        whatsapp: schema.stores.whatsapp,
      })
      .from(a)
      .innerJoin(schema.stores, eq(schema.stores.id, a.storeId))
      .where(and(eq(a.id, affiliateId), eq(a.accountId, accountId)))
      .limit(1),
    myCommissions(db, accountId, { store: affiliateId, state: opts.state ?? null, page: opts.page ?? null }),
  ]);
  const overrides = extra?.storeId
    ? await db
        .select({
          title: schema.products.title,
          handle: schema.products.handle,
          rateBps: sql<number>`${schema.products.affiliateRateBps}`.mapWith(Number),
        })
        .from(schema.products)
        .where(
          and(
            eq(schema.products.storeId, extra.storeId),
            isNotNull(schema.products.affiliateRateBps),
            eq(schema.products.status, "active"),
          ),
        )
        .orderBy(schema.products.title)
    : [];
  return {
    ...head,
    ledger,
    payout: { bankName: extra?.bankName ?? null, account: maskAccount(extra?.bankAccount ?? null), holder: maskHolder(extra?.bankHolder ?? null) },
    storeWhatsapp: extra?.whatsapp || null,
    overrides,
  };
}

export type JoinableStore = {
  id: string;
  name: string;
  slug: string;
  rateBps: number;
  holdDays: number;
  primaryHost: string | null;
};

const SLUG_RE = /^[a-z0-9-]{1,63}$/;
const HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/**
 * A store whose programme an account may apply to: known, not suspended, programme switched on.
 * Accepts either `stores.slug` (e.g. `batiknusantara`) or a host/URL matching an active custom domain
 * (`store_domains.host` where `status = 'active'`) or `<slug>.<baseDomain>`.
 */
export async function joinableStore(db: Db, rawInput: string): Promise<JoinableStore | null> {
  const raw = rawInput.trim().toLowerCase();
  if (!raw) return null;
  const host = hostFromInput(raw);
  const cols = {
    id: schema.stores.id,
    name: schema.stores.name,
    slug: schema.stores.slug,
    rateBps: schema.storeSettings.affiliateRateBps,
    holdDays: schema.storeSettings.affiliateHoldDays,
    primaryHost: sql<string | null>`(select d.host from store_domains d where d.store_id = "stores"."id" and d.status = 'active' and d.is_primary = true limit 1)`,
  };
  const liveStore = and(isNull(schema.stores.suspendedAt), eq(schema.storeSettings.affiliateEnabled, true));

  if (host) {
    if (!HOST_RE.test(host)) return null;
    const [byDomain] = await db
      .select(cols)
      .from(schema.storeDomains)
      .innerJoin(schema.stores, eq(schema.stores.id, schema.storeDomains.storeId))
      .innerJoin(schema.storeSettings, eq(schema.storeSettings.storeId, schema.stores.id))
      .where(and(eq(schema.storeDomains.host, host), eq(schema.storeDomains.status, "active"), liveStore))
      .limit(1);
    if (byDomain) return byDomain;

    const base = (process.env.STOREFRONT_BASE_DOMAIN || "tokophi.id").trim().replace(/^\.+/, "").toLowerCase();
    const matchedBase = [base, "tokophi.id", "tokophi.com"].find((z) => host.endsWith(`.${z}`));
    if (!matchedBase) return null;
    const subSlug = host.slice(0, -(matchedBase.length + 1));
    if (!SLUG_RE.test(subSlug)) return null;
    const [bySub] = await db
      .select(cols)
      .from(schema.stores)
      .innerJoin(schema.storeSettings, eq(schema.storeSettings.storeId, schema.stores.id))
      .where(and(eq(schema.stores.slug, subSlug), liveStore))
      .limit(1);
    return bySub ?? null;
  }

  if (!SLUG_RE.test(raw)) return null;
  const [s] = await db
    .select(cols)
    .from(schema.stores)
    .innerJoin(schema.storeSettings, eq(schema.storeSettings.storeId, schema.stores.id))
    .where(and(eq(schema.stores.slug, raw), liveStore))
    .limit(1);
  return s ?? null;
}

export type JoinInput = {
  bankName: string | null;
  bankAccount: string | null;
  bankHolder: string | null;
  note: string | null;
};
/**
 * `not_available` covers BOTH "this store already has an affiliate with your phone" and "no code could be
 * minted": one answer, so the result does not say whether a phone number is somebody's affiliate row.
 */
export type JoinResult = "created" | "member" | "not_available" | "closed" | "rate_limited" | "failed";

/** One window of the shared limiter (`rate_limit_counters`), counted per account. */
const JOIN_WINDOW_MS = 60 * 60 * 1000;

/**
 * Count one join ATTEMPT for this account and return the count in the current window. It runs the
 * shared limiter's own statement (`BUMP_SQL`, one atomic upsert) through the caller's connection, so
 * tests stay inside their rolled-back transaction and production uses the same owner pool.
 */
async function bumpJoinAttempts(db: Db, accountId: string): Promise<number> {
  const params = [`aff-join:${accountId}`, Date.now(), JOIN_WINDOW_MS];
  const parts = BUMP_SQL.split(/\$(\d)/);
  const stmt = sql.join(
    parts.map((p, i) => (i % 2 ? sql`${params[Number(p) - 1]}` : sql.raw(p))),
    sql.raw(""),
  );
  const [row] = (await db.execute(stmt)) as unknown as { count: number }[];
  return Number(row?.count ?? Infinity);
}

/**
 * Apply to a store's programme as a signed-in account: one `menunggu` row bound to the account, with the
 * ACCOUNT's own name and phone (not free fields — so probing "is this phone an affiliate of store X"
 * would cost one new account per number). The merchant still approves it. A row in that store with the
 * same phone but no account is NOT taken over — that is a row the seller added, and only the seller's
 * invitation binds it.
 *
 * Every ATTEMPT is counted before anything else is looked at — 5 an hour, then nothing. The rest runs
 * under a lock on this account's own row, so two tabs cannot interleave past the checks.
 */
export async function joinProgramme(db: Db, accountId: string, slug: string, input: JoinInput): Promise<JoinResult> {
  const store = await joinableStore(db, slug);
  if (!store) return "closed";
  let attempts: number;
  try {
    attempts = await bumpJoinAttempts(db, accountId);
  } catch (err) {
    // Fail closed: no counter, no lookup. Joining can wait; an open oracle cannot.
    console.error("[affiliate] join limiter unavailable:", err);
    return "failed";
  }
  if (attempts > JOIN_LIMIT_PER_HOUR) return "rate_limited";
  return db.transaction(async (tx) => {
    if (!(await lockLiveAccount(tx as unknown as Db, accountId))) return "failed";
    const [me] = await tx
      .select({ name: schema.affiliateAccounts.name, phone: schema.affiliateAccounts.phone, email: schema.affiliateAccounts.email })
      .from(schema.affiliateAccounts)
      .where(eq(schema.affiliateAccounts.id, accountId))
      .limit(1);
    if (!me) return "failed";
    const [mine] = await tx
      .select({ id: a.id })
      .from(a)
      .where(and(eq(a.storeId, store.id), eq(a.accountId, accountId)))
      .limit(1);
    if (mine) return "member";
    // A clash on (store_id, code) just tries another generated code; a clash on (store_id, phone) or
    // (store_id, account_id) returns nothing and is decided below — no row is ever taken over.
    for (let i = 0; i < 5; i++) {
      const rows = await tx
        .insert(a)
        .values({
          storeId: store.id,
          accountId,
          code: suggestAffiliateCode(me.name),
          name: me.name,
          phone: me.phone,
          email: me.email,
          bankName: input.bankName,
          bankAccount: input.bankAccount,
          bankHolder: input.bankHolder,
          note: input.note,
        })
        .onConflictDoNothing()
        .returning({ id: a.id });
      if (rows.length) return "created";
      const [raced] = await tx.select({ id: a.id }).from(a).where(and(eq(a.storeId, store.id), eq(a.accountId, accountId))).limit(1);
      if (raced) return "member";
      const [samePhone] = await tx.select({ id: a.id }).from(a).where(and(eq(a.storeId, store.id), eq(a.phone, me.phone))).limit(1);
      if (samePhone) return "not_available";
    }
    return "not_available";
  });
}

export type InvitePreview = { storeName: string; affiliateName: string; code: string };

/** What a live invitation would bind — for the confirmation screen. null = invalid/used/expired. */
export async function previewInvite(db: Db, token: unknown): Promise<InvitePreview | null> {
  const hash = hashInvite(token);
  if (!hash) return null;
  const [row] = await db
    .select({ storeName: schema.stores.name, affiliateName: a.name, code: a.code })
    .from(a)
    .innerJoin(schema.stores, eq(schema.stores.id, a.storeId))
    .where(and(eq(a.inviteHash, hash), isNull(a.accountId), gt(a.inviteExpiresAt, sql`now()`), eq(a.status, "aktif")))
    .limit(1);
  return row ?? null;
}

export type AcceptResult = { ok: true; affiliateId: string } | { ok: false; reason: "invalid" | "member" };

/**
 * Accept a seller's invitation: ONE conditional UPDATE decides and writes, so the same link cannot bind
 * twice (the hash is cleared in the same statement) and two accounts racing for it cannot both win. An
 * account that already has a row in that store is refused rather than given a second one. Never an
 * email/phone match: the token is the only thing that names the row.
 */
export async function acceptInvite(db: Db, accountId: string, token: unknown): Promise<AcceptResult> {
  const hash = hashInvite(token);
  if (!hash) return { ok: false, reason: "invalid" };
  const rows = await db.transaction(async (tx) => {
    if (!(await lockLiveAccount(tx as unknown as Db, accountId))) return null;
    return tx
      .update(a)
      .set({ accountId, inviteHash: null, inviteExpiresAt: null })
      .where(
        and(
          eq(a.inviteHash, hash),
          isNull(a.accountId),
          gt(a.inviteExpiresAt, sql`now()`),
          eq(a.status, "aktif"),
          sql`not exists (select 1 from affiliates x where x.store_id = ${a.storeId} and x.account_id = ${accountId})`,
        ),
      )
      .returning({ id: a.id });
  });
  if (rows === null) return { ok: false, reason: "invalid" };
  if (rows.length) return { ok: true, affiliateId: rows[0].id };
  // Nothing written. Only to word the message: is it because this account is already in that store?
  const [owned] = await db
    .select({ id: sql<string>`x.id` })
    .from(sql`affiliates i join affiliates x on x.store_id = i.store_id and x.account_id = ${accountId}`)
    .where(sql`i.invite_hash = ${hash}`)
    .limit(1);
  return { ok: false, reason: owned ? "member" : "invalid" };
}
