import "server-only";
import { z } from "zod";
import { dailyStatsRows } from "@/lib/data/analytics";
import { earningsRows, financeSummaryRows } from "@/lib/data/finance";
import type { McpTool } from "../tool";

/**
 * Phase-1 money tools (plan §5.1, `finance:read`). They read the SAME producers as the Seller's Dashboard and
 * Keuangan screens, so a number an assistant quotes is the number on the screen:
 *   · sales = Hak Seller (`order_seller_entitlements.seller_entitlement_idr`) over non-cancelled orders, WIB days
 *     (`dailyStatsRows`, the one producer of the Dashboard series);
 *   · collected revenue = what Keuangan counts (paid, not returned) — `financeSummaryRows`.
 * A delta whose previous period is Rp0 is `null` ("—"), never a percentage invented from zero.
 */
const PERIOD = z.union([z.literal(7), z.literal(30), z.literal(90)]);

/** Percent change, or null when there is nothing to compare against (`Kpi.delta` rule). */
export function deltaPct(now: number, prev: number): number | null {
  return prev === 0 ? null : Math.round(((now - prev) / prev) * 1000) / 10 || 0; // `|| 0`: never -0
}

const salesInput = z.object({ days: PERIOD.optional().describe("7, 30 or 90 WIB days ending today; default 30") }).strict();

export const salesReport: McpTool = {
  name: "tokophi_sales_report",
  title: "Laporan penjualan",
  description:
    "Sales for the last 7/30/90 days ending today (WIB), the same figures as the Seller Dashboard: Hak Seller " +
    "sales (goods after discount + added PPN + ongkir the seller keeps, cancelled orders excluded), order count, " +
    "the part not yet collected, visitors, a per-day series, and the change against the previous period of the " +
    "same length (null when that period had no sales).",
  capability: "finance:read",
  inputSchema: salesInput,
  async run(args, tx) {
    const days = (args as z.infer<typeof salesInput>).days ?? 30;
    // Dense, ends today, 2 × days + 1 rows: the current window AND a complete previous one of the same length.
    const series = await dailyStatsRows(tx, days * 2);
    const cur = series.slice(-days);
    const prev = series.slice(-days * 2, -days);
    if (cur.length !== days || prev.length !== days) throw new Error(`sales series too short: ${series.length} rows`);
    const sum = (rows: typeof series, k: "sales" | "orders" | "uncollected" | "visitors") =>
      rows.reduce((n, r) => n + r[k], 0);
    const sales = sum(cur, "sales");
    const orders = sum(cur, "orders");
    const prevSales = sum(prev, "sales");
    const prevOrders = sum(prev, "orders");
    return {
      days,
      from: cur[0]?.date ?? null,
      to: cur.at(-1)?.date ?? null,
      sales_idr: sales,
      orders,
      uncollected_idr: sum(cur, "uncollected"),
      visitors: sum(cur, "visitors"),
      previous: { sales_idr: prevSales, orders: prevOrders },
      sales_change_pct: deltaPct(sales, prevSales),
      orders_change_pct: deltaPct(orders, prevOrders),
      daily: cur.map((d) => ({ date: d.date, sales_idr: d.sales, orders: d.orders })),
    };
  },
};

const financeInput = z.object({ days: PERIOD.optional().describe("7, 30 or 90 WIB days ending today; default 30") }).strict();

export const financeSummary: McpTool = {
  name: "tokophi_finance_summary",
  title: "Ringkasan keuangan",
  description:
    "Collected money for the last 7/30/90 days (WIB), the same figures as the Seller's Keuangan screen: collected " +
    "Hak Seller revenue, estimated net after courier, COD and gateway fees, ongkir received, orders, orders still " +
    "in progress, the previous period's revenue, and a per-day series. Money reaches the seller's own bank, VA and " +
    "Mengantar balance; TokoΦ holds no balance for them, so there is no 'saldo' or withdrawal here.",
  capability: "finance:read",
  inputSchema: financeInput,
  async run(args, tx) {
    const days = (args as z.infer<typeof financeInput>).days ?? 30;
    const s = await financeSummaryRows(tx, days);
    const daily = await earningsRows(tx, days);
    return {
      days,
      revenue_idr: s.revenue,
      net_estimate_idr: s.netEst,
      deductions_estimate_idr: s.deductionsEst,
      shipping_received_idr: s.shippingIn,
      orders: s.orders,
      orders_in_progress: s.heldOrders,
      previous_revenue_idr: s.prevRevenue,
      revenue_change_pct: deltaPct(s.revenue, s.prevRevenue),
      daily: daily.map((d) => ({ date: d.day, gross_idr: d.gross, net_estimate_idr: d.net })),
    };
  },
};

export const REPORT_TOOLS: readonly McpTool[] = [salesReport, financeSummary];
