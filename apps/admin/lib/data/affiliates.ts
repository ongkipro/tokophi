import "server-only";
import { schema } from "@tokophi/db";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { withCurrentTenant } from "@/lib/tenant";
import { resolveStoreHost } from "@/lib/data/store";
import { getSession } from "@/lib/auth";
import { can } from "@/lib/rbac-policy";
import { affiliateContactView } from "@/lib/affiliate-mask";
import { affiliateAppUrl } from "@/lib/affiliate-url";
import { commissionState, type CommissionState } from "@/lib/commission-state";
import { STORE_TZ } from "@/lib/data/day-bucket";

// Seller panel → Affiliate (Task 9.4, specs/AFFILIATE_SPEC.md). Every read runs under the tenant
// context (RLS) AND filters on `storeId` explicitly — the WHERE is the rule, the policy is the net.

export type AffiliateStatus = "menunggu" | "aktif" | "ditolak" | "nonaktif";
export type { CommissionState } from "@/lib/commission-state";

export type AffiliateRow = {
  id: string;
  code: string;
  name: string;
  /** Null once the personal data was erased (F-A17): no contact, no edit, no re-activation. */
  phone: string | null;
  email: string | null;
  bank: string | null;
  /** True when phone/email/bank above are masked for this viewer (F-A12) — no WhatsApp link then. */
  contactMasked: boolean;
  /** The raw bank fields for the edit form — ONLY for a viewer with `affiliates:write` (null otherwise, F-A12). */
  bankParts: { name: string | null; account: string | null; holder: string | null } | null;
  status: AffiliateStatus;
  note: string | null;
  /** Bound to an affiliate account (0125) — the affiliate sees this store's commissions at affiliate.tokophi.com. */
  linked: boolean;
  /** True when an unexpired, unclaimed invite exists for this row (never exposes the hash). */
  hasPendingInvite: boolean;
  createdAt: string;
  orders: number;
  readyCount: number;
  owedIdr: number; // siap dibayar
  heldIdr: number; // pending, not yet payable
  paidIdr: number;
};

export type CommissionRow = {
  id: string;
  affiliateId: string;
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  affiliateName: string;
  affiliateCode: string;
  source: string;
  utmSource: string | null;
  utmCampaign: string | null;
  baseIdr: number;
  commissionIdr: number;
  rateNote: string | null;
  state: CommissionState;
  eligibleAt: string | null;
  paidAt: string | null;
  paidNote: string | null;
  createdAt: string;
};

/** How many commissions the Seller list loads; `totals` stay exact past it, and the CSV export has them all. */
export const COMMISSION_LIST_CAP = 300;

export type AffiliateProgram = {
  /** Active primary custom domain, or `<slug>.tokophi.id` — the base of every share link and `/affiliate`. */
  storeHost: string;
  /** "Undang ke akun affiliate" can be offered: AFFILIATE_APP_URL is configured AND this viewer may write. */
  invites: boolean;
  settings: { enabled: boolean; rateBps: number; holdDays: number };
  affiliates: AffiliateRow[];
  commissions: CommissionRow[];
  /** Store-wide figures from SQL over ALL commissions — never summed from the capped `commissions` list. */
  totals: { readyIdr: number; readyCount: number; commissionCount: number };
  overrides: { productId: string; title: string; rateBps: number }[];
  products: { id: string; title: string }[];
  /** Default range of the commission export (F-A11): the 1st of this month → today, WIB, computed on the
   *  server so the SSR and client renders agree. */
  exportRange: { from: string; to: string };
};

/** Applications waiting for the merchant's yes/no — the sidebar badge on Promo → Affiliate. A pending
 *  applicant is the only thing in this programme that stalls until a human looks, and the menu sits in
 *  a collapsed submenu, so without this nobody learns an application exists. */
export async function getPendingAffiliateCount(): Promise<number> {
  return withCurrentTenant(async (db, storeId) => {
    const [row] = await db
      .select({ n: sql<number>`count(*)`.mapWith(Number) })
      .from(schema.affiliates)
      .where(and(eq(schema.affiliates.storeId, storeId), eq(schema.affiliates.status, "menunggu")));
    return row?.n ?? 0;
  });
}

export async function getAffiliateProgram(): Promise<AffiliateProgram> {
  const session = await getSession();
  const fullContact = !!session && can(session.role, "affiliates:write");
  return withCurrentTenant(async (db, storeId) => {
    const [s] = await db
      .select({
        enabled: schema.storeSettings.affiliateEnabled,
        rateBps: schema.storeSettings.affiliateRateBps,
        holdDays: schema.storeSettings.affiliateHoldDays,
      })
      .from(schema.storeSettings)
      .where(eq(schema.storeSettings.storeId, storeId))
      .limit(1);

    const [store] = await db
      .select({ slug: schema.stores.slug })
      .from(schema.stores)
      .where(eq(schema.stores.id, storeId)) // `stores` has no store_id: the explicit filter IS the boundary
      .limit(1);

    const c = schema.affiliateCommissions;
    const ready = sql`${c.status} = 'pending' and ${c.eligibleAt} is not null and ${c.eligibleAt} <= now()`;
    const affiliates = await db
      .select({
        id: schema.affiliates.id,
        code: schema.affiliates.code,
        name: schema.affiliates.name,
        phone: schema.affiliates.phone,
        email: schema.affiliates.email,
        bankName: schema.affiliates.bankName,
        bankAccount: schema.affiliates.bankAccount,
        bankHolder: schema.affiliates.bankHolder,
        status: schema.affiliates.status,
        note: schema.affiliates.note,
        linked: sql<boolean>`${schema.affiliates.accountId} is not null`,
        hasPendingInvite: sql<boolean>`${schema.affiliates.accountId} is null and ${schema.affiliates.inviteHash} is not null and ${schema.affiliates.inviteExpiresAt} > now()`,
        createdAt: schema.affiliates.createdAt,
        orders: sql<number>`count(${c.id}) filter (where ${c.status} <> 'batal')`.mapWith(Number),
        readyCount: sql<number>`count(${c.id}) filter (where ${ready})`.mapWith(Number),
        owedIdr: sql<number>`coalesce(sum(${c.commissionIdr}) filter (where ${ready}), 0)`.mapWith(Number),
        heldIdr: sql<number>`coalesce(sum(${c.commissionIdr}) filter (where ${c.status} = 'pending' and not (${ready})), 0)`.mapWith(Number),
        paidIdr: sql<number>`coalesce(sum(${c.commissionIdr}) filter (where ${c.status} = 'dibayar'), 0)`.mapWith(Number),
      })
      .from(schema.affiliates)
      .leftJoin(c, and(eq(c.affiliateId, schema.affiliates.id), eq(c.storeId, storeId)))
      .where(eq(schema.affiliates.storeId, storeId))
      .groupBy(schema.affiliates.id)
      .orderBy(desc(schema.affiliates.createdAt));

    const commissions = await db
      .select({
        id: c.id,
        affiliateId: c.affiliateId,
        orderId: schema.orders.id,
        orderNumber: schema.orders.number,
        orderStatus: schema.orders.status,
        affiliateName: schema.affiliates.name,
        affiliateCode: schema.affiliates.code,
        source: c.source,
        utmSource: c.utmSource,
        utmCampaign: c.utmCampaign,
        baseIdr: c.baseIdr,
        commissionIdr: c.commissionIdr,
        rateNote: c.rateNote,
        status: c.status,
        eligibleAt: c.eligibleAt,
        paidAt: c.paidAt,
        paidNote: c.paidNote,
        createdAt: c.createdAt,
        isReady: sql<boolean>`${ready}`,
      })
      .from(c)
      .innerJoin(schema.orders, and(eq(schema.orders.id, c.orderId), eq(schema.orders.storeId, storeId)))
      .innerJoin(schema.affiliates, and(eq(schema.affiliates.id, c.affiliateId), eq(schema.affiliates.storeId, storeId)))
      .where(eq(c.storeId, storeId))
      // Payable first IN SQL, so a ready commission can never fall outside the cap (it would have no
      // "Tandai dibayar" button anywhere). Then newest first.
      .orderBy(desc(ready), desc(c.createdAt))
      .limit(COMMISSION_LIST_CAP);

    const [totals] = await db
      .select({
        readyIdr: sql<number>`coalesce(sum(${c.commissionIdr}) filter (where ${ready}), 0)`.mapWith(Number),
        readyCount: sql<number>`count(*) filter (where ${ready})`.mapWith(Number),
        commissionCount: sql<number>`count(*)`.mapWith(Number),
      })
      .from(c)
      .where(eq(c.storeId, storeId));

    const overrides = await db
      .select({
        productId: schema.products.id,
        title: schema.products.title,
        rateBps: sql<number>`${schema.products.affiliateRateBps}`.mapWith(Number),
      })
      .from(schema.products)
      .where(and(eq(schema.products.storeId, storeId), isNotNull(schema.products.affiliateRateBps)))
      .orderBy(schema.products.title);

    const products = await db
      .select({ id: schema.products.id, title: schema.products.title })
      .from(schema.products)
      .where(and(eq(schema.products.storeId, storeId), sql`${schema.products.status} <> 'archived'`))
      .orderBy(schema.products.title)
      .limit(1000);

    const storeHost = await resolveStoreHost(db, storeId, store?.slug ?? "");
    const iso = (d: Date | null) => (d ? d.toISOString() : null);
    const todayWib = new Intl.DateTimeFormat("sv-SE", { timeZone: STORE_TZ }).format(new Date()); // YYYY-MM-DD
    return {
      storeHost,
      invites: fullContact && affiliateAppUrl() !== null,
      settings: { enabled: s?.enabled ?? false, rateBps: s?.rateBps ?? 1000, holdDays: s?.holdDays ?? 3 },
      affiliates: affiliates.map((a) => ({
        id: a.id,
        code: a.code,
        name: a.name,
        ...affiliateContactView(a, fullContact),
        bankParts: fullContact ? { name: a.bankName, account: a.bankAccount, holder: a.bankHolder } : null,
        status: a.status,
        note: a.note,
        linked: a.linked,
        hasPendingInvite: a.hasPendingInvite,
        createdAt: a.createdAt.toISOString(),
        orders: a.orders,
        readyCount: a.readyCount,
        owedIdr: a.owedIdr,
        heldIdr: a.heldIdr,
        paidIdr: a.paidIdr,
      })),
      commissions: commissions.map((r) => ({
        id: r.id,
        affiliateId: r.affiliateId,
        orderId: r.orderId,
        orderNumber: r.orderNumber,
        orderStatus: r.orderStatus,
        affiliateName: r.affiliateName,
        affiliateCode: r.affiliateCode,
        source: r.source,
        utmSource: r.utmSource,
        utmCampaign: r.utmCampaign,
        baseIdr: r.baseIdr,
        commissionIdr: r.commissionIdr,
        rateNote: r.rateNote,
        state: commissionState({ status: r.status, isReady: r.isReady, hasEligibleAt: !!r.eligibleAt }),
        eligibleAt: iso(r.eligibleAt),
        paidAt: iso(r.paidAt),
        paidNote: r.paidNote,
        createdAt: r.createdAt.toISOString(),
      })),
      totals: totals ?? { readyIdr: 0, readyCount: 0, commissionCount: 0 },
      overrides,
      products,
      exportRange: { from: `${todayWib.slice(0, 8)}01`, to: todayWib },
    };
  });
}
