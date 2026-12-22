// Laporan Transaksi — the PURE half: one raw order row → the report row, and rows → totals.
// No database, no `server-only`, so the arithmetic is unit-testable and the CSV export, the page and the
// DB test all go through the same two functions. Spec: specs/docs/tasks/2026-12-20-finance-report.md.
//
// TokoΦ holds no Seller money (ADR 0023, SOM-6a). Every label here says where money WENT; none says
// it is "in TokoΦ". A figure with no source is `null` (rendered "—"), never 0.

/** The order's money arm — decides which columns exist at all. */
export type Arm =
  /** Mengantar-stamped with an `order_financials` row: every split is known. */
  | "mengantar"
  /** Has `order_financials` but predates Mengantar (`shipping_provider` NULL = KiriminAja era). */
  | "pra_mengantar"
  /** No `order_financials` (before 0094): no discount / PPN / COD split. */
  | "lama";

/** Where the money stands, per order — the Seller's "Dana" column. */
export type Dana = "dibayar" | "cod_kurir" | "belum_dibayar" | "batal" | "retur" | "refund";

/** Where the buyer's money landed. */
export type Destination =
  | "rekening_seller" // direct bank transfer to the Seller's own account (SOM-1a)
  | "pembayaran_seller" // the Seller's own payment-plugin account (VA/QRIS…)
  | "mengantar_seller" // COD collected by the courier into the Seller's Mengantar saldo (SOM-8)
  | "riwayat_platform" // historic: passed through TokoΦ's (now frozen) ledger before SOM-6a
  | "tidak_diketahui"; // no payment row

export type HppState = "snapshot" | "estimasi" | "unknown";

export const DANA_LABEL: Record<Dana, string> = {
  dibayar: "Dibayar",
  cod_kurir: "COD di kurir",
  belum_dibayar: "Belum dibayar",
  batal: "Batal",
  retur: "Retur",
  refund: "Refund (riwayat)",
};

export const DESTINATION_LABEL: Record<Destination, string> = {
  rekening_seller: "Rekening bank Seller",
  pembayaran_seller: "Akun pembayaran Seller",
  mengantar_seller: "Saldo Mengantar Seller",
  riwayat_platform: "Riwayat (lewat TokoΦ, sebelum Des 2026)",
  tidak_diketahui: "—",
};

export const ARM_LABEL: Record<Arm, string | null> = {
  mengantar: null,
  pra_mengantar: "Pra-Mengantar",
  lama: "Data lama",
};

export const METHOD_LABEL: Record<string, string> = {
  transfer: "Transfer bank",
  cod: "COD",
  qris: "QRIS",
  va: "Virtual account",
  ovo: "OVO",
  gopay: "GoPay",
  dana: "DANA",
};

/** One order as the SQL returns it (numbers already coerced). */
export type RawReportRow = {
  orderId: string;
  number: string;
  placedAt: Date;
  /** WIB calendar day of `placedAt`, from `dayKey()` — never re-derived in JS. */
  day: string;
  status: string;
  financialStatus: string;
  shippingProvider: string | null;
  hasFinancials: boolean;
  subtotal: number;
  discount: number;
  shippingList: number;
  tax: number;
  total: number;
  goodsDiscount: number | null;
  shippingDiscount: number | null;
  includedTax: number | null;
  codFee: number | null;
  /** view `order_seller_entitlements` */
  shippingCharged: number;
  entitlement: number;
  shippingDeductionEst: number;
  codDeductionEst: number;
  netEst: number;
  /** the order's payment: `paid_at desc nulls last, id desc` (the one definition, same as the view) */
  method: string | null;
  provider: string | null;
  adminFee: number | null;
  paidAt: Date | null;
  /** the order touched the frozen platform ledger — historic custody, before SOM-6a */
  viaLedger: boolean;
  commission: number | null;
  commissionStatus: string | null;
  /** What the commission was computed from and at which rate, both frozen at order time. */
  commissionBase: number | null;
  commissionRate: string | null;
  commissionEligible: boolean;
  /** pending AND past the return window — may be paid now */
  commissionReady: boolean;
  affiliateId: string | null;
  affiliateName: string | null;
  affiliateCode: string | null;
  /** Σ qty × coalesce(unit_cost_idr, current cost) over lines where one of the two is known */
  hppSum: number;
  lines: number;
  /** lines with neither a snapshot nor a current cost */
  linesUnknownCost: number;
  /** lines that fell back to the CURRENT cost (no 0143 snapshot) */
  linesFallbackCost: number;
};

export type ReportRow = RawReportRow & {
  arm: Arm;
  dana: Dana;
  destination: Destination;
  /** `tax − includedTax` (exclusive-mode PPN on top) — the only "penambahan" in the schema. */
  taxAdded: number | null;
  /** `shippingDeductionEst + codDeductionEst + adminFee` (= entitlement − netEst). */
  deductionsEst: number;
  /** Commission that counts against margin: pending + dibayar; batal = 0; no affiliate = null. */
  commissionOwed: number | null;
  hpp: number | null;
  hppState: HppState;
  /** netEst − commissionOwed − hpp, only when HPP is known. */
  margin: number | null;
  /** In set K: counted in every collected total. */
  collected: boolean;
};

export function armOf(r: Pick<RawReportRow, "hasFinancials" | "shippingProvider">): Arm {
  if (!r.hasFinancials) return "lama";
  return r.shippingProvider === "mengantar" ? "mengantar" : "pra_mengantar";
}

export function danaOf(r: Pick<RawReportRow, "status" | "financialStatus" | "method">): Dana {
  if (r.status === "batal") return "batal";
  if (r.status === "retur") return "retur";
  if (r.financialStatus === "dibayar") return "dibayar";
  if (r.financialStatus === "refund" || r.financialStatus === "refund_sebagian") return "refund";
  return r.method === "cod" ? "cod_kurir" : "belum_dibayar";
}

export function destinationOf(r: Pick<RawReportRow, "method" | "shippingProvider" | "viaLedger">): Destination {
  // A ledger row is the FACT of historic platform custody, whatever the method was.
  if (r.viaLedger) return "riwayat_platform";
  if (r.method == null) return "tidak_diketahui";
  if (r.method === "transfer") return "rekening_seller";
  if (r.method === "cod") return r.shippingProvider === "mengantar" ? "mengantar_seller" : "riwayat_platform";
  return "pembayaran_seller";
}

export function toReportRow(r: RawReportRow): ReportRow {
  const arm = armOf(r);
  const dana = danaOf(r);
  const hppState: HppState =
    r.lines === 0 || r.linesUnknownCost > 0 ? "unknown" : r.linesFallbackCost > 0 ? "estimasi" : "snapshot";
  const hpp = hppState === "unknown" ? null : r.hppSum;
  const commissionOwed =
    r.commissionStatus == null ? null : r.commissionStatus === "batal" ? 0 : (r.commission ?? 0);
  return {
    ...r,
    arm,
    dana,
    destination: destinationOf(r),
    taxAdded: r.includedTax == null ? null : r.tax - r.includedTax,
    deductionsEst: r.shippingDeductionEst + r.codDeductionEst + (r.adminFee ?? 0),
    commissionOwed,
    hpp,
    hppState,
    margin: hpp == null ? null : r.netEst - (commissionOwed ?? 0) - hpp,
    collected: dana === "dibayar",
  };
}

type Bucket = { orders: number; total: number; entitlement: number; netEst: number };
const bucket = (): Bucket => ({ orders: 0, total: 0, entitlement: 0, netEst: 0 });

export type ReportTotals = {
  /** Set K: `status not in (batal, retur)` and `financial_status = 'dibayar'` — the same set as Keuangan. */
  collected: {
    orders: number;
    goods: number;
    /** Σ over orders with the split (mengantar + pra_mengantar). */
    goodsDiscount: number;
    shippingDiscount: number;
    /** Σ `orders.discount_idr` over `lama` orders — one combined figure, no split exists. */
    legacyDiscount: number;
    tax: number;
    taxAdded: number;
    shippingCharged: number;
    codFee: number;
    buyerTotal: number;
    adminFee: number;
    entitlement: number;
    shippingDeductionEst: number;
    codDeductionEst: number;
    deductionsEst: number;
    netEst: number;
    commissionOwed: number;
    commissionPaid: number;
    /** Σ HPP over orders whose HPP is known (snapshot or estimasi). */
    hpp: number;
    hppOrders: number;
    hppEstimatedOrders: number;
    hppUnknownOrders: number;
    /** Σ margin over the same `hppOrders`. */
    margin: number;
    legacyOrders: number;
    preMengantarOrders: number;
  };
  byMethod: Record<string, Bucket>;
  byDestination: Partial<Record<Destination, Bucket>>;
  /** Sales an affiliate brought, by affiliate id. Same set K, so Σ commission = `collected.commissionOwed`. */
  byAffiliate: Record<string, Bucket & { name: string; code: string; commission: number; commissionPaid: number }>;
  /** Outside set K — each its own set, labelled on screen. */
  codInTransit: { orders: number; total: number };
  unpaid: { orders: number; total: number };
  cancelled: number;
  returned: number;
  refunded: number;
  /** every row in the span, whatever its Dana */
  allOrders: number;
};

export function summarize(rows: ReportRow[]): ReportTotals {
  const c: ReportTotals["collected"] = {
    orders: 0, goods: 0, goodsDiscount: 0, shippingDiscount: 0, legacyDiscount: 0, tax: 0, taxAdded: 0,
    shippingCharged: 0, codFee: 0, buyerTotal: 0, adminFee: 0, entitlement: 0, shippingDeductionEst: 0,
    codDeductionEst: 0, deductionsEst: 0, netEst: 0, commissionOwed: 0, commissionPaid: 0, hpp: 0,
    hppOrders: 0, hppEstimatedOrders: 0, hppUnknownOrders: 0, margin: 0, legacyOrders: 0, preMengantarOrders: 0,
  };
  const t: ReportTotals = {
    collected: c, byMethod: {}, byDestination: {}, byAffiliate: {}, codInTransit: { orders: 0, total: 0 }, unpaid: { orders: 0, total: 0 },
    cancelled: 0, returned: 0, refunded: 0, allOrders: rows.length,
  };
  for (const r of rows) {
    if (r.dana === "batal") t.cancelled++;
    else if (r.dana === "retur") t.returned++;
    else if (r.dana === "refund") t.refunded++;
    else if (r.dana === "cod_kurir") { t.codInTransit.orders++; t.codInTransit.total += r.total; }
    else if (r.dana === "belum_dibayar") { t.unpaid.orders++; t.unpaid.total += r.total; }
    if (!r.collected) continue;
    c.orders++;
    c.goods += r.subtotal;
    if (r.arm === "lama") { c.legacyDiscount += r.discount; c.legacyOrders++; }
    else { c.goodsDiscount += r.goodsDiscount ?? 0; c.shippingDiscount += r.shippingDiscount ?? 0; }
    if (r.arm === "pra_mengantar") c.preMengantarOrders++;
    c.tax += r.tax;
    c.taxAdded += r.taxAdded ?? 0;
    c.shippingCharged += r.shippingCharged;
    c.codFee += r.codFee ?? 0;
    c.buyerTotal += r.total;
    c.adminFee += r.adminFee ?? 0;
    c.entitlement += r.entitlement;
    c.shippingDeductionEst += r.shippingDeductionEst;
    c.codDeductionEst += r.codDeductionEst;
    c.deductionsEst += r.deductionsEst;
    c.netEst += r.netEst;
    c.commissionOwed += r.commissionOwed ?? 0;
    if (r.commissionStatus === "dibayar") c.commissionPaid += r.commission ?? 0;
    if (r.hpp == null) c.hppUnknownOrders++;
    else {
      c.hpp += r.hpp;
      c.hppOrders++;
      if (r.hppState === "estimasi") c.hppEstimatedOrders++;
      c.margin += r.margin ?? 0;
    }
    const m = (t.byMethod[r.method ?? "—"] ??= bucket());
    const d = (t.byDestination[r.destination] ??= bucket());
    const buckets = [m, d];
    if (r.affiliateId) {
      const a = (t.byAffiliate[r.affiliateId] ??= { ...bucket(), name: r.affiliateName ?? "", code: r.affiliateCode ?? "", commission: 0, commissionPaid: 0 });
      a.commission += r.commissionOwed ?? 0;
      if (r.commissionStatus === "dibayar") a.commissionPaid += r.commission ?? 0;
      buckets.push(a);
    }
    for (const b of buckets) { b.orders++; b.total += r.total; b.entitlement += r.entitlement; b.netEst += r.netEst; }
  }
  return t;
}
