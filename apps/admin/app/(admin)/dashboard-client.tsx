"use client";
import { useState } from "react";
import Link from "next/link";
import { Download, Truck, Landmark, ArrowRight, ArrowUpRight, ArrowDownRight, LayoutDashboard, ChartLine, Activity as ActivityIcon, ShoppingBag, Flame, ChartPie, ClipboardCheck } from "lucide-react";
import { Alert } from "@tokophi/ui/alert";
import { Button } from "@tokophi/ui/button";
import { DateRangeSwitcher } from "@/components/admin/date-range-switcher";
import { SalesChart } from "@/components/admin/sales-chart";
import { ChannelChart } from "@/components/admin/channel-chart";
import { TopProducts } from "@/components/admin/top-products";
import { RecentOrders } from "@/components/admin/recent-orders";
import { LiveActivity } from "@/components/admin/live-activity";
import { ORDER_STATUS_META } from "@/components/admin/order-status";
import { DistributionBar } from "@tokophi/ui/admin/distribution-bar";
import { Widget } from "@tokophi/ui/admin/widget";
import { ActionQueue } from "@/components/admin/dashboard/action-queue";
import { MoneyStrip } from "@/components/admin/dashboard/money-strip";
import { ReturnByCourier } from "@/components/admin/dashboard/return-by-courier";
import {
  type RangeKey, getSummary, getSeries, getTopProducts, getChannels,
  getRecentOrders, getActivities, getStatusCounts, rangeLabel,
  getVisitsKpi, getConversionKpi,
  getActionQueue, getStuckMoney, getMoneyTiles, getReturnSummary, type OrderTotals,
} from "@/lib/data/dashboard";
import type { ChannelDay, HourPoint, ProductSaleDay } from "@/lib/data/analytics";
import type { FunnelDay } from "@/lib/data/funnel";
import type { MengantarNotice } from "@/lib/mengantar-readiness";
import type { BankTransferNotice } from "@/lib/bank-readiness";
import type { ReturnsByCourier } from "@/lib/data/returns";
import type { TicketRow } from "@/lib/data/support";
import type { DashboardOrderCounts } from "@/lib/data/orders";
import type { DayPoint, Product, Order, Activity, Review } from "@/lib/types/domain";
import { IDR, NO_FIGURE, num, pct, share } from "@tokophi/lib/format";
import { exportCsv } from "@/lib/csv";

// The order-list tab that shows exactly one status. See the widget below for why two are absent.
const STATUS_TAB: Partial<Record<keyof typeof ORDER_STATUS_META, string>> = {
  dikirim: "/pesanan?tab=dikirim",
  selesai: "/pesanan?tab=selesai",
};

export function DashboardClient({
  days,
  hours,
  products,
  orders,
  seesOrders,
  orderCounts,
  orderTotals,
  reviews,
  tickets,
  returns,
  activities,
  channels,
  productSales,
  funnel,
  storeName,
  ownerName,
  mengantarNotice,
  bankTransferNotice,
}: {
  days: DayPoint[];
  hours: HourPoint[];
  products: Product[];
  orders: Order[];
  seesOrders: boolean;
  orderCounts: DashboardOrderCounts;
  orderTotals: OrderTotals;
  reviews: Review[];
  tickets: TicketRow[];
  returns: ReturnsByCourier;
  activities: Activity[];
  channels: ChannelDay[];
  productSales: ProductSaleDay[];
  funnel: FunnelDay[];
  storeName?: string;
  ownerName?: string;
  /** Pengiriman lewat Mengantar belum aktif untuk toko ini — `getMengantarDashboardNotice()`. */
  mengantarNotice?: MengantarNotice | null;
  /** Rekening bank belum diisi untuk menerima Transfer Bank — `getBankTransferDashboardNotice()`. */
  bankTransferNotice?: BankTransferNotice | null;
}) {
  const [range, setRange] = useState<RangeKey>("30d");
  const s = getSummary(days, range);
  const { points } = getSeries(days, range, hours);

  // What has to be done RIGHT NOW + where the money is stuck. The order figures are counted on the
  // server over the whole table (`getDashboardOrderCounts`) — `orders` is only the 6 newest rows.
  const queue = getActionQueue(orderCounts, products, reviews, tickets);
  const stuck = getStuckMoney(orderCounts);
  const moneyTiles = getMoneyTiles(days);
  const returnSummary = getReturnSummary(returns);

  // Pengunjung + Konversi are COUNTED from analytics_events; "—" when the store has no events.
  const visits = getVisitsKpi(funnel, days, range);
  const conversion = getConversionKpi(funnel, days, range);
  const topProducts = getTopProducts(productSales, range, days);
  const channelSlices = getChannels(channels, range, days);

  return (
    <div className="space-y-5">
      {/* header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <LayoutDashboard aria-hidden className="size-6 shrink-0 text-primary" />
            <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
          </div>
          <p className="text-sm text-muted-foreground">
            Halo{ownerName ? ` ${ownerName.split(" ")[0]}` : ""}, ini yang perlu dikerjakan di <span className="font-medium text-foreground">{storeName ?? "toko Anda"}</span> hari ini.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <DateRangeSwitcher value={range} onChange={setRange} days={days} />
          <Button
            variant="outline"
            className="gap-2"
            onClick={() => exportCsv("produk-terlaris", [...products].sort((a, b) => b.unitsSold - a.unitsSold).slice(0, 20).map((p) => ({ Produk: p.name, Kategori: p.category, Terjual: p.unitsSold, Harga: p.price, Stok: p.stock })))}
          >
            <Download className="size-4" aria-hidden /> Ekspor
          </Button>
        </div>
      </div>

      {/* 0 — shipping setup the platform now depends on (Mengantar). Server-decided: only when this
          viewer can fix it. Glyph + words; the link opens the exact Pengaturan section. */}
      {mengantarNotice && (
        <Alert variant="warning" role="status" data-mengantar-notice className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <Truck className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />
            <div className="min-w-0">
              <p className="text-sm font-semibold">{mengantarNotice.title}</p>
              <p className="text-sm text-muted-foreground">{mengantarNotice.body}</p>
            </div>
          </div>
          <Button nativeButton={false} variant="outline" className="shrink-0 gap-1.5" render={<Link href={mengantarNotice.href} />}>
            {mengantarNotice.cta} <ArrowRight className="size-4" aria-hidden />
          </Button>
        </Alert>
      )}

      {bankTransferNotice && (
        <Alert variant="warning" role="status" data-bank-transfer-notice className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <Landmark className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />
            <div className="min-w-0">
              <p className="text-sm font-semibold">{bankTransferNotice.title}</p>
              <p className="text-sm text-muted-foreground">{bankTransferNotice.body}</p>
            </div>
          </div>
          <Button nativeButton={false} variant="outline" className="shrink-0 gap-1.5" render={<Link href={bankTransferNotice.href} />}>
            {bankTransferNotice.cta} <ArrowRight className="size-4" aria-hidden />
          </Button>
        </Alert>
      )}

      {/* 1 — what do I have to do right now? */}
      <ActionQueue items={queue} stuck={stuck} />

      {/* 2 — money at a glance (fixed ranges) + return rate */}
      <MoneyStrip tiles={moneyTiles} returns={returnSummary} />

      {/* chart + live activity — these follow the range switcher */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* ⚠️ EVERY FIGURE IN THE NOTE IS REWRITTEN BY THE RANGE SWITCHER, and it was the widest
            re-flow on the dashboard (measured 1440px 2026-08-06: 71,67px between an all-1 and an all-8
            rendering). tabular-nums pins it.
            ⚠️ `share()`, not `toFixed(1)`, for Konversi below: it is a part of a whole, and the local
            copy printed an ASCII decimal POINT in an id-ID panel. It is not `pct()` either: that one
            stamps a sign, and this figure is not a change. */}
        <Widget icon={ChartLine}
          id="grafik-penjualan"
          title={`Grafik Penjualan · ${rangeLabel(range)}`}
          note={
            <span className="tabular-nums">
              {IDR(s.sales.value)} · {pct(s.sales.delta)} vs {s.compareLabel}
              {/* Penjualan counts every order placed; Keuangan counts paid money only. The gap, named, so
                  the two screens reconcile instead of contradicting each other (FIN-REPORT-1220). */}
              {s.uncollectedSales > 0 && <> · Termasuk belum dibayar/retur: {IDR(s.uncollectedSales)}</>}
            </span>
          }
          action={
            <div className="hidden items-center gap-4 text-xs text-muted-foreground sm:flex">
              <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-[var(--chart-1)]" /> Periode ini</span>
              {/* A dashed key drawn as a background, not a border: it is a swatch, not a rule. */}
              <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-[repeating-linear-gradient(90deg,var(--muted-foreground)_0_4px,transparent_4px_7px)]" /> Periode lalu</span>
            </div>
          }
          className="lg:col-span-2"
          bodyClassName="flex flex-1 flex-col gap-4 lg:min-h-0"
        >
          {/* The four figures a seller centre keeps beside the sales curve (orders, basket size, visits,
              conversion). They follow the range switcher, like the chart. Sales itself is the note
              above and the tiles on top, so it is not repeated here. */}
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-range-stats>
            <RangeStat label="Pesanan" value={num(s.orders.value)} delta={s.orders.delta} />
            <RangeStat label="Rata-rata pesanan" value={s.orders.value ? IDR(Math.round(s.aov.value), { compact: true }) : NO_FIGURE} delta={s.orders.value ? s.aov.delta : null} />
            <RangeStat label="Pengunjung" value={visits ? num(visits.value) : NO_FIGURE} delta={visits ? visits.delta : null} />
            <RangeStat label="Konversi" value={conversion && visits?.value ? share(conversion.value) : NO_FIGURE} delta={conversion && visits?.value ? conversion.delta : null} />
          </dl>
          {/* The row stretches to the activity feed beside it; the chart takes that height instead of leaving a blank band under a fixed 300px plot. */}
          <div className="lg:min-h-0 lg:flex-1"><SalesChart points={points} fill /></div>
        </Widget>

        <Widget icon={ActivityIcon} id="aktivitas-langsung" title="Aktivitas Langsung" className="lg:col-span-1">
          <LiveActivity items={getActivities(activities)} />
        </Widget>
      </div>

      {/* orders + top products */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Widget icon={ShoppingBag}
          id="pesanan-terbaru"
          title="Pesanan Terbaru"
          className="lg:col-span-2"
          bodyClassName="-mx-2"
          action={seesOrders ? (
            <Button variant="ghost" size="sm" className="gap-1" nativeButton={false} render={<Link href="/pesanan" />}>
              Lihat semua <ArrowRight aria-hidden className="size-4" />
            </Button>
          ) : undefined}
        >
          {seesOrders
            ? <RecentOrders orders={getRecentOrders(orders, 6)} />
            : <p className="py-8 text-center text-sm text-muted-foreground">Peran Anda tidak bisa membuka Pesanan.</p>}
        </Widget>

        <Widget icon={Flame} id="produk-terlaris" title="Produk Terlaris" note={rangeLabel(range)} className="lg:col-span-1">
          {topProducts.length
            ? <TopProducts items={topProducts} />
            : <p className="py-8 text-center text-sm text-muted-foreground">Belum ada penjualan pada periode ini.</p>}
        </Widget>
      </div>

      {/* channels + status + returns */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Widget icon={ChartPie} id="sumber-penjualan" title="Sumber Penjualan" note={rangeLabel(range)}>
          {channelSlices.length
            ? <ChannelChart data={channelSlices} />
            : <p className="py-8 text-center text-sm text-muted-foreground">Belum ada pesanan pada periode ini.</p>}
        </Widget>

        <Widget icon={ClipboardCheck} id="status-pesanan" title="Status Pesanan" note={`Seluruh pesanan · ${num(orderTotals.total)}`}>
          {/* Each state is a segment AND a legend row; a row links to the tab that lists exactly that
              state. `baru` and `diproses` have no tab of their own (the tabs split them by payment),
              so they are shown and not linked rather than linked to a list that says something else. */}
          <DistributionBar
            LinkComponent={Link}
            format={num}
            emptyLabel="Belum ada pesanan."
            segments={getStatusCounts(orderTotals).map((r) => ({
              key: r.status,
              label: ORDER_STATUS_META[r.status].label,
              value: r.count,
              tone: ORDER_STATUS_META[r.status].tone,
              href: STATUS_TAB[r.status],
            }))}
          />
        </Widget>

        <ReturnByCourier returns={returnSummary} />
      </div>
    </div>
  );
}

/**
 * One figure of the range, with its change against the previous period. The change is plain text,
 * not a coloured pill: arrow + signed percent + a word for screen readers, so no verdict rides on
 * colour and the card gains no new accent surface. No previous period shows no change at all.
 */
function RangeStat({ label, value, delta }: { label: string; value: string; delta: number | null }) {
  return (
    <div className="min-w-0 rounded-lg bg-muted/50 px-3 py-2.5">
      <dt className="truncate text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 flex flex-wrap items-baseline gap-x-2 tabular-nums">
        <span className="text-lg font-semibold tracking-tight">{value}</span>
        {delta !== null && (
          <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground">
            {delta >= 0 ? <ArrowUpRight aria-hidden className="size-3" /> : <ArrowDownRight aria-hidden className="size-3" />}
            {pct(delta)}
            <span className="sr-only">{delta >= 0 ? " naik" : " turun"}</span>
          </span>
        )}
      </dd>
    </div>
  );
}
