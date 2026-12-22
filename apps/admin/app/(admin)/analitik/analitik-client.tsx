"use client";
import { useState } from "react";
import { Wallet, ShoppingBag, Users, Receipt, Download, BarChart3, ChartLine, Tags, ChartPie, Flame, Gauge, Funnel, MapPin, MonitorSmartphone } from "lucide-react";
import type { DayPoint, Product } from "@/lib/types/domain";
import { Button } from "@tokophi/ui/button";
import { Widget } from "@tokophi/ui/admin/widget";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { DateRangeSwitcher } from "@/components/admin/date-range-switcher";
import { KpiCard } from "@/components/admin/kpi-card";
import { SalesChart } from "@/components/admin/sales-chart";
import { ChannelChart } from "@/components/admin/channel-chart";
import { TopProducts } from "@/components/admin/top-products";
import { CategoryChart } from "@/components/admin/analitik/category-chart";
import {
  type RangeKey, getSummary, getSeries, getTopProducts, getChannels, rangeLabel,
  getVisitsKpi, getFunnel, getDeviceSplit,
} from "@/lib/data/dashboard";
import type { FunnelDay, DeviceDay } from "@/lib/data/funnel"; // type-only: funnel.ts is server-only
import type { RegionSale, CustomerMix, CategorySale, ChannelDay, HourPoint, ProductSaleDay, OrderStats } from "@/lib/data/analytics";
import { IDR, NO_FIGURE, num, pct, share } from "@tokophi/lib/format";
import { exportCsv } from "@/lib/csv";

// Every number on this page is COUNTED from rows: orders / order_line_items (penjualan, wilayah,
// kategori, sumber penjualan, produk terlaris) and analytics_events (funnel, perangkat, pengunjung).
// The ONE card deliberately missing is "Performa Iklan / ROAS": there is no Meta/Google/TikTok
// integration, so spend and ROAS cannot be counted from anything — it was removed, not stubbed.

const EmptyState = ({ text }: { text: string }) => (
  <p className="py-8 text-center text-sm text-muted-foreground">{text}</p>
);

export function AnalitikClient({
  days,
  hours,
  products,
  regions,
  mix,
  categories,
  channels,
  productSales,
  stats,
  funnel,
  funnelSteps,
  devices,
}: {
  days: DayPoint[];
  hours: HourPoint[];
  products: Product[];
  regions: RegionSale[];
  mix: CustomerMix;
  categories: CategorySale[];
  channels: ChannelDay[];
  productSales: ProductSaleDay[];
  stats: OrderStats;
  funnel: FunnelDay[];
  funnelSteps: { type: string; label: string }[];
  devices: DeviceDay[];
}) {
  const [range, setRange] = useState<RangeKey>("30d");
  const s = getSummary(days, range);
  const { points } = getSeries(days, range, hours);
  const salesSpark = points.map((p) => p.sales);
  const orderSpark = points.map((p) => p.orders);
  const aovSpark = points.map((p) => (p.orders ? p.sales / p.orders : 0));

  // Counted from analytics_events — null when the store has no tracking data at all.
  const visits = getVisitsKpi(funnel, days, range);
  const steps = getFunnel(funnel, days, range, funnelSteps);
  const deviceSplit = getDeviceSplit(devices, days, range);
  // Counted from order_line_items / orders.channel for the selected range.
  const topProducts = getTopProducts(productSales, range, days);
  const channelSlices = getChannels(channels, range, days);

  const kpis = [
    { label: "Penjualan", value: IDR(s.sales.value, { compact: true }), delta: s.sales.delta, icon: Wallet, spark: salesSpark },
    { label: "Pesanan", value: num(s.orders.value), delta: s.orders.delta, icon: ShoppingBag, spark: orderSpark },
    // ⚠️ `?? null`, never `?? 0`. No events at all is not "unchanged" — `0` printed a measurement
    // ("0,0%") beside a value that was already honestly "—", so one tile made two different claims
    // about the same missing data.
    // No sparkline: there is no visits-per-day series here, and it used to draw the SALES line over "0".
    { label: "Pengunjung", value: visits ? num(visits.value) : NO_FIGURE, delta: visits?.delta ?? null, icon: Users, spark: [] },
    { label: "Nilai Order Rata-rata", value: IDR(s.aov.value, { compact: true }), delta: s.aov.delta, icon: Receipt, spark: aovSpark },
  ];

  // Ringkasan: dihitung dari tabel `orders`/`order_line_items` toko ini (di luar pesanan batal).
  const summaryRows = [
    { label: "Total pesanan", value: num(stats.orders) },
    { label: "Total penjualan", value: IDR(stats.revenue) },
    { label: "Nilai order rata-rata", value: stats.orders ? IDR(stats.aov) : NO_FIGURE },
    { label: "Rata-rata item / pesanan", value: stats.orders ? stats.itemsPerOrder.toFixed(1).replace(".", ",") : NO_FIGURE },
  ];

  const totalMix = mix.baru + mix.kembali;
  const mixRows = [
    { type: "Pelanggan baru (1 pesanan)", value: mix.baru },
    { type: "Pelanggan kembali (>1 pesanan)", value: mix.kembali },
  ];
  // max over the DISPLAYED rows — the "Lainnya" bucket can outrank the top single city.
  const topRegion = regions.reduce((m, r) => Math.max(m, r.sales), 0);

  return (
    <div className="space-y-5">
      <PageHeader icon={BarChart3} title="Analitik" desc="Laporan mendalam performa toko.">
        <DateRangeSwitcher value={range} onChange={setRange} days={days} />
        <Button
          variant="outline"
          className="gap-2"
          onClick={() => exportCsv("analitik-produk", [...products].sort((a, b) => b.unitsSold - a.unitsSold).map((p) => ({ Produk: p.name, Kategori: p.category, Terjual: p.unitsSold, Harga: p.price, Stok: p.stock })))}
        >
          <Download aria-hidden className="size-4" /> Ekspor
        </Button>
      </PageHeader>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {kpis.map((k) => <KpiCard key={k.label} {...k} compareLabel={s.compareLabel} />)}
      </div>

      {/* Sales trend — full width. Every figure in the note is rewritten by the range switcher, and
          neither of them was tabular: measured 1440px, all-1 vs all-8, the money moved 29,67px and the
          delta 10,92px, so the "·" between them landed somewhere new on each click. Its twin on the
          dashboard (`dashboard-client.tsx`) carries `tabular-nums` for the same reason. */}
      <Widget icon={ChartLine}
        id="tren-penjualan"
        title="Tren Penjualan"
        note={<span className="tabular-nums">Total {IDR(s.sales.value)} · {pct(s.sales.delta)} vs {s.compareLabel}</span>}
        action={
          <div className="hidden items-center gap-4 text-xs text-muted-foreground sm:flex">
            <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-[var(--chart-1)]" /> Periode ini</span>
            {/* A dashed key drawn as a background, not a border: it is a swatch, not a rule. */}
            <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-[repeating-linear-gradient(90deg,var(--muted-foreground)_0_4px,transparent_4px_7px)]" /> Periode lalu</span>
          </div>
        }
      >
        <SalesChart points={points} />
      </Widget>

      {/* Category + channel */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* COD-FIN-1206 D7: line-item totals are BEFORE the order-level voucher, so these bars add up to more
            than the Penjualan/Hak Seller figures above. Say so instead of letting them look inconsistent. */}
        <Widget icon={Tags} id="penjualan-kategori" title="Penjualan per Kategori" note="Harga barang sebelum diskon voucher pesanan · semua pesanan">
            {categories.length ? (
              <CategoryChart data={categories} />
            ) : (
              <EmptyState text="Belum ada penjualan — kategori akan muncul setelah pesanan pertama masuk." />
            )}
        </Widget>

        <Widget icon={ChartPie} id="sumber-penjualan" title="Sumber Penjualan" note={`Channel yang tercatat di tiap pesanan · ${rangeLabel(range)}`}>
            {channelSlices.length ? (
              <ChannelChart data={channelSlices} />
            ) : (
              <EmptyState text="Belum ada pesanan pada periode ini." />
            )}
        </Widget>
      </div>

      {/* Top products + summary */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Widget icon={Flame} id="produk-terlaris" title="Produk Terlaris" note={`Harga barang sebelum diskon voucher pesanan · ${rangeLabel(range)}`}>
            {topProducts.length ? (
              <TopProducts items={topProducts} />
            ) : (
              <EmptyState text="Belum ada penjualan pada periode ini." />
            )}
        </Widget>

        <Widget icon={Gauge} id="ringkasan" title="Ringkasan" note="Dihitung dari pesanan toko ini (di luar pesanan batal)">
            {stats.orders === 0 ? (
              <EmptyState text="Belum ada pesanan." />
            ) : (
              <>
                {/* Four figures as tone tiles, not four rows divided by rules (UI-BOARD B1). */}
                <dl className="grid grid-cols-2 gap-2">
                  {summaryRows.map((r) => (
                    <div key={r.label} className="min-w-0 rounded-lg bg-muted/50 px-3 py-2.5">
                      <dt className="text-sm text-muted-foreground">{r.label}</dt>
                      <dd className="mt-1 text-lg font-semibold tabular-nums">{r.value}</dd>
                    </div>
                  ))}
                </dl>
                {/* 18,72px + 8,88px of ink movement, under a <dl> whose own figures are tabular. */}
                <p className="mt-4 text-xs text-muted-foreground tabular-nums">
                  Nilai order rata-rata {IDR(stats.aov)} dari {num(stats.orders)} pesanan.
                </p>
              </>
            )}
        </Widget>
      </div>

      {/* Funnel konversi — counted from analytics_events */}
      <Widget icon={Funnel} id="funnel-konversi" title="Funnel Konversi" note={`Dihitung dari event kunjungan storefront · ${rangeLabel(range)}`}>
          {!steps ? (
            <EmptyState text="Belum ada data kunjungan — funnel muncul setelah storefront Anda menerima pengunjung." />
          ) : (
            <>
              <div className="space-y-3">
                {steps.map((f, i) => {
                  const top = steps[0].count;
                  const width = top ? (f.count / top) * 100 : 0;
                  const prev = i === 0 ? 0 : steps[i - 1].count;
                  const stepRate = i === 0 ? 100 : prev ? (f.count / prev) * 100 : 0;
                  return (
                    <div key={f.step}>
                      <div className="mb-1 flex items-baseline justify-between text-sm">
                        <span className="font-medium">{f.step}</span>
                        <span className="tabular-nums text-muted-foreground">
                          {num(f.count)}{i > 0 && <span className="ml-2 text-xs">({share(stepRate)} lanjut)</span>}
                        </span>
                      </div>
                      <div className="h-7 overflow-hidden rounded-lg bg-muted">
                        <div className="flex h-full items-center rounded-lg bg-primary/85 px-2 text-xs font-medium tabular-nums text-primary-foreground" style={{ width: `${width}%` }}>
                          {width > 14 && share(width, 0)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="mt-4 rounded-lg bg-muted/50 px-3 py-2.5 text-sm text-muted-foreground">
                Tingkat konversi keseluruhan{" "}
                <span className="font-semibold text-foreground tabular-nums">
                  {/* ⚠️ THE BOUNDARY IS THE DENOMINATOR. `steps[0].count` is the visit count, and a
                      store with no visits divided 0/0 → NaN → "NaN%" on the screen. `share()` puts
                      that on the same NO_FIGURE floor every other formatter here lands on. */}
                  {steps[0].count ? share((steps[steps.length - 1].count / steps[0].count) * 100) : NO_FIGURE}
                </span>{" "}
                — {num(steps[steps.length - 1].count)} pembelian dari {num(steps[0].count)} kunjungan.
              </p>
            </>
          )}
      </Widget>

      {/* Wilayah + perangkat/pelanggan */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Widget icon={MapPin} id="penjualan-wilayah" title="Penjualan per Wilayah" note="Kota pengiriman dengan penjualan tertinggi · semua pesanan" className="lg:col-span-2">
            {regions.length ? (
              <ul className="space-y-3">
                {regions.map((r) => (
                  <li key={r.city} className="flex items-center gap-3">
                    <span className="w-24 shrink-0 truncate text-sm">{r.city}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${topRegion ? (r.sales / topRegion) * 100 : 0}%` }} />
                    </div>
                    <span className="w-20 shrink-0 text-right text-sm font-medium tabular-nums">{IDR(r.sales, { compact: true })}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState text="Belum ada pesanan — data wilayah muncul dari kota tujuan pengiriman." />
            )}
        </Widget>

        <Widget icon={MonitorSmartphone} id="perangkat-pelanggan" title="Perangkat & Pelanggan" note={`Sesi kunjungan · ${rangeLabel(range)}`} className="lg:col-span-1" bodyClassName="space-y-3">
            {!deviceSplit ? (
              <EmptyState text="Belum ada data kunjungan." />
            ) : (
              deviceSplit.map((d, i) => (
                <div key={d.device}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span>{d.device}</span>
                    <span className="font-medium tabular-nums">{share(d.pct, 0)}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full" style={{ width: `${d.pct}%`, background: `var(--chart-${i + 1})` }} />
                  </div>
                </div>
              ))
            )}
            {/* Spacing, not a rule, between the device split and the customer mix. */}
            <div aria-hidden className="h-1" />
            {totalMix === 0 ? (
              <p className="text-xs text-muted-foreground">Belum ada pelanggan dengan pesanan.</p>
            ) : (
              mixRows.map((m, i) => {
                // Named `mixShare`, not `share`: a local of that name shadows the imported
                // formatter for the whole callback, so the fix below would not have compiled.
                const mixShare = (m.value / totalMix) * 100;
                return (
                  <div key={m.type} className="flex items-center gap-2 text-sm">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: `var(--chart-${i + 2})` }} />
                    <span className="flex-1 text-muted-foreground">{m.type}</span>
                    <span className="font-medium tabular-nums">{num(m.value)} · {share(mixShare, 0)}</span>
                  </div>
                );
              })
            )}
        </Widget>
      </div>
    </div>
  );
}
