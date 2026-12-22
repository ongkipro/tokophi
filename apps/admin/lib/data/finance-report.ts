import "server-only";
import { sql } from "drizzle-orm";
import type { DaySpan } from "@tokophi/lib/date-range";
import { withCurrentTenant, type Tx } from "@/lib/tenant";
import { dayKey, dayOf } from "@/lib/data/day-bucket";
import { summarize, toReportRow, type RawReportRow, type ReportRow, type ReportTotals } from "@/lib/data/finance-report-model";

// Laporan Transaksi (FIN-REPORT-1220) — the ONE read behind /keuangan/laporan and its CSV export.
// Spec + every column's provenance: specs/docs/tasks/2026-12-20-finance-report.md (§B).
//
// One row per order placed in the WIB span (`dayOf(placed_at)`, the day-bucket rule), WHATEVER its
// status — the table shows batal / retur / unpaid too, labelled by Dana. Totals sum set K only
// (collected: not batal/retur, `financial_status = 'dibayar'`), the same set as Keuangan / Penghasilan
// (`finance.ts` SALES + COLLECTED), and they are computed by `summarize()` over the very rows the table
// and the CSV show, so "totals = Σ rows" holds by construction rather than by two queries agreeing.
//
// Money figures come from `order_seller_entitlements` (the view every Keuangan reader uses), never
// re-derived here. HPP: Σ qty × coalesce(order_line_items.unit_cost_idr (0143 snapshot), current
// product_variants.cost_idr); an order with any line of unknown cost has HPP "—".
//
// lazy: the whole span is read (≤ 366 days) and paginated in memory, so totals cost no second query and
// cannot disagree with the rows. Ceiling: ~tens of thousands of orders per span per page load. Upgrade:
// move `summarize` into SQL aggregates + `limit/offset` once a store's year exceeds that.

/** Rows per page on screen. */
export const REPORT_PAGE_SIZE = 25;

export async function financeReportRows(db: Tx, storeId: string, span: DaySpan): Promise<ReportRow[]> {
  const raw = (await db.execute(sql`
    select o.id::text                                 as "orderId",
           o.number                                   as "number",
           o.placed_at                                as "placedAt",
           ${dayKey(sql`o.placed_at`)}                as "day",
           o.status::text                             as "status",
           o.financial_status::text                   as "financialStatus",
           o.shipping_provider                        as "shippingProvider",
           (f.order_id is not null)                   as "hasFinancials",
           o.subtotal_idr                             as "subtotal",
           o.discount_idr                             as "discount",
           o.shipping_idr                             as "shippingList",
           coalesce(o.tax_idr, 0)                     as "tax",
           o.total_idr                                as "total",
           f.goods_discount_idr                       as "goodsDiscount",
           f.shipping_discount_idr                    as "shippingDiscount",
           f.included_sales_tax_idr                   as "includedTax",
           f.cod_fee_final_idr                        as "codFee",
           e.shipping_charged_idr                     as "shippingCharged",
           e.seller_entitlement_idr                   as "entitlement",
           e.shipping_deduction_est_idr               as "shippingDeductionEst",
           e.cod_deduction_est_idr                    as "codDeductionEst",
           e.net_est_idr                              as "netEst",
           p.method                                   as "method",
           p.provider                                 as "provider",
           p.admin_fee                                as "adminFee",
           p.paid_at                                  as "paidAt",
           exists (select 1 from ledger_entries l where l.order_id = o.id and l.store_id = o.store_id) as "viaLedger",
           ac.commission_idr                          as "commission",
           ac.status::text                            as "commissionStatus",
           ac.base_idr                                as "commissionBase",
           ac.rate_note                               as "commissionRate",
           (ac.eligible_at is not null)               as "commissionEligible",
           coalesce(ac.status = 'pending' and ac.eligible_at <= now(), false) as "commissionReady",
           af.id::text                                as "affiliateId",
           af.name                                    as "affiliateName",
           af.code                                    as "affiliateCode",
           coalesce(h.hpp, 0)                         as "hppSum",
           coalesce(h.lines, 0)                       as "lines",
           coalesce(h.unknown, 0)                     as "linesUnknownCost",
           coalesce(h.fallback, 0)                    as "linesFallbackCost"
      from orders o
      join order_seller_entitlements e on e.order_id = o.id
      left join order_financials f on f.order_id = o.id and f.store_id = o.store_id
      -- THE order's payment: the one definition (paid_at desc nulls last, id desc), same as the view.
      left join lateral (
        select py.method::text as method, py.provider, py.admin_fee, py.paid_at
          from payments py
         where py.order_id = o.id and py.store_id = o.store_id
         order by py.paid_at desc nulls last, py.id desc
         limit 1
      ) p on true
      left join affiliate_commissions ac on ac.order_id = o.id and ac.store_id = o.store_id
      left join affiliates af on af.id = ac.affiliate_id and af.store_id = o.store_id
      -- order_line_items has no store_id: it is reached only through this store's own order row.
      left join lateral (
        select sum(li.qty * coalesce(li.unit_cost_idr, v.cost_idr))                                as hpp,
               count(*)::int                                                                       as lines,
               count(*) filter (where li.unit_cost_idr is null and v.cost_idr is null)::int        as unknown,
               count(*) filter (where li.unit_cost_idr is null and v.cost_idr is not null)::int    as fallback
          from order_line_items li
          left join product_variants v on v.id = li.variant_id and v.store_id = o.store_id
         where li.order_id = o.id
      ) h on true
     where o.store_id = ${storeId}
       and ${dayOf(sql`o.placed_at`)} between ${span.from}::date and ${span.to}::date
     order by o.placed_at desc, o.id desc
  `)) as unknown as Record<string, unknown>[];
  return raw.map((r) => toReportRow(coerce(r)));
}

const n = (v: unknown) => Number(v ?? 0);
const nn = (v: unknown) => (v == null ? null : Number(v));
const d = (v: unknown) => (v == null ? null : v instanceof Date ? v : new Date(String(v)));

function coerce(r: Record<string, unknown>): RawReportRow {
  return {
    orderId: String(r.orderId),
    number: String(r.number),
    placedAt: d(r.placedAt)!,
    day: String(r.day),
    status: String(r.status),
    financialStatus: String(r.financialStatus),
    shippingProvider: (r.shippingProvider as string | null) ?? null,
    hasFinancials: Boolean(r.hasFinancials),
    subtotal: n(r.subtotal),
    discount: n(r.discount),
    shippingList: n(r.shippingList),
    tax: n(r.tax),
    total: n(r.total),
    goodsDiscount: nn(r.goodsDiscount),
    shippingDiscount: nn(r.shippingDiscount),
    includedTax: nn(r.includedTax),
    codFee: nn(r.codFee),
    shippingCharged: n(r.shippingCharged),
    entitlement: n(r.entitlement),
    shippingDeductionEst: n(r.shippingDeductionEst),
    codDeductionEst: n(r.codDeductionEst),
    netEst: n(r.netEst),
    method: (r.method as string | null) ?? null,
    provider: (r.provider as string | null) ?? null,
    adminFee: nn(r.adminFee),
    paidAt: d(r.paidAt),
    viaLedger: Boolean(r.viaLedger),
    commission: nn(r.commission),
    commissionStatus: (r.commissionStatus as string | null) ?? null,
    commissionBase: nn(r.commissionBase),
    commissionRate: (r.commissionRate as string | null) ?? null,
    commissionEligible: Boolean(r.commissionEligible),
    commissionReady: Boolean(r.commissionReady),
    affiliateId: (r.affiliateId as string | null) ?? null,
    affiliateName: (r.affiliateName as string | null) ?? null,
    affiliateCode: (r.affiliateCode as string | null) ?? null,
    hppSum: n(r.hppSum),
    lines: n(r.lines),
    linesUnknownCost: n(r.linesUnknownCost),
    linesFallbackCost: n(r.linesFallbackCost),
  };
}

export type FinanceReport = { rows: ReportRow[]; total: number; page: number; totals: ReportTotals };

/** The page: totals over the whole span, one page of rows. */
export async function getFinanceReport(span: DaySpan, page: number): Promise<FinanceReport> {
  const all = await withCurrentTenant((db, storeId) => financeReportRows(db, storeId, span));
  const pages = Math.max(1, Math.ceil(all.length / REPORT_PAGE_SIZE));
  const safe = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  return {
    rows: all.slice((safe - 1) * REPORT_PAGE_SIZE, safe * REPORT_PAGE_SIZE),
    total: all.length,
    page: safe,
    totals: summarize(all),
  };
}

/** The CSV: every row in the span, not just the visible page. */
export async function getFinanceReportAll(span: DaySpan): Promise<ReportRow[]> {
  return withCurrentTenant((db, storeId) => financeReportRows(db, storeId, span));
}
