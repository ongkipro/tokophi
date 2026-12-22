import { getDailyStats, getHourlyStats, getChannelSalesDaily, getProductSalesDaily } from "@/lib/data/analytics";
import { getFunnelDaily } from "@/lib/data/funnel";
import { getProducts } from "@/lib/data/products";
import { getOrders, getDashboardOrderCounts, getOrderTotals } from "@/lib/data/orders";
import { getReviews } from "@/lib/data/reviews";
import { getMyTickets } from "@/lib/data/support";
import { getReturnsByCourier } from "@/lib/data/returns";
import { getStoreName } from "@/lib/data/store";
import { getActivityFeed } from "@/lib/data/activity";
import { getSession } from "@/lib/auth";
import { can } from "@/lib/rbac-policy";
import { getMengantarDashboardNotice } from "@/lib/actions/mengantar";
import { getBankTransferDashboardNotice } from "@/lib/actions/rekening";
import { DashboardClient } from "./dashboard-client";

export const dynamic = "force-dynamic";

// Every prop below is a row set from an existing RLS-scoped query — nothing on this page is
// synthesized. `products`/`orders`/`reviews`/`tickets` feed the action queue (counts) as well as
// their existing uses; `returns` feeds the retur rate (orders.status = 'retur', migration 0039).
export default async function DashboardPage() {
  const session = await getSession();
  // Recent orders and the live feed name buyers: a role that may not open Pesanan does not receive those rows.
  const seesOrders = !!session && can(session.role, "orders:read");
  const seesCustomers = !!session && can(session.role, "customers:read");
  const [days, hours, products, orders, orderTotals, reviews, tickets, returns, storeName, activities, channels, productSales, funnel, mengantarNotice, bankTransferNotice, orderCounts] =
    await Promise.all([
      getDailyStats(),
      getHourlyStats(), // real intraday buckets for the "Hari ini"/"Kemarin" ranges
      getProducts(), // action queue (stok) + CSV export
      seesOrders ? getOrders({ limit: 6 }) : Promise.resolve([]), // "Pesanan Terbaru" only — counts come from getOrderTotals() + getDashboardOrderCounts()
      getOrderTotals(),
      getReviews(), // action queue (ulasan menunggu moderasi)
      getMyTickets(), // action queue (tiket terbuka)
      getReturnsByCourier(),
      session ? getStoreName(session.storeId) : Promise.resolve(null),
      getActivityFeed(),
      getChannelSalesDaily(),
      getProductSalesDaily(),
      getFunnelDaily(),
      // A banner must never take the dashboard down with it: any failure reads as "no banner".
      getMengantarDashboardNotice().catch(() => null),
      getBankTransferDashboardNotice().catch(() => null),
      getDashboardOrderCounts(), // Antrian Kerja + Uang tertahan — the Pesanan tab predicates, whole table
    ]);
  // No "pengunjung online" ticker: nothing tracks concurrent sessions. Pengunjung/Konversi are
  // COUNTED from analytics_events (funnel rows) and fall back to "—" for a store with no events.
  return (
    <DashboardClient
      days={days}
      hours={hours}
      products={products}
      orders={orders}
      seesOrders={seesOrders}
      orderCounts={orderCounts}
      orderTotals={orderTotals}
      reviews={reviews}
      tickets={tickets}
      returns={returns}
      activities={activities.filter((a) => (a.kind !== "order" || seesOrders) && (a.kind !== "signup" || seesCustomers))}
      channels={channels}
      productSales={productSales}
      funnel={funnel}
      storeName={storeName ?? undefined}
      ownerName={session?.name}
      mengantarNotice={mengantarNotice}
      bankTransferNotice={bankTransferNotice}
    />
  );
}
