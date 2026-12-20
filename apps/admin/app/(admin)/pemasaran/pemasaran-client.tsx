"use client";

import Link from "next/link";
import { toast } from "sonner";
import { Download, Settings2, Plug } from "lucide-react";

import { PageHeader } from "@tokophi/ui/admin/page-header";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import { IDR, num } from "@tokophi/lib/format";
import type { AdChannelStatus } from "@/lib/data/marketing";
import type { TrackingChannelKey, TrackingStatus } from "@/lib/data/tracking";
import { useStoreHref } from "@/components/admin/store-context";
import { exportCsv } from "@/lib/csv";

import { Card, CardContent, CardHeader, CardTitle } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@tokophi/ui/table";
import { FeedCard } from "./feed-card";
import type { FeedStatus } from "@/lib/data/feed";
import { PLATFORM_CARDS, cardState, type PlatformCard } from "./platforms";

// ---------------------------------------------------------------------------
// NOTHING on this page may show ad spend, impressions, clicks, ROAS, or a Pixel
// ID: TokoΦ has no Meta/Google/TikTok Ads integration, so there is no source of
// truth for any of it. The only real figures here are orders + revenue
// ATTRIBUTED to a channel via `orders.channel` (counted from the store's own
// non-cancelled orders) — they say nothing about what was spent.
//
// Layout (owner 2026-12-20, "pisah … secara config, menu di dalam halamannya rapikan"): one card per
// platform, each opening its OWN Kelola page (`/pemasaran/<channel>`) — the plugin model. The old
// "Pelacakan" tab stacked three full forms on one screen.
// ---------------------------------------------------------------------------

function Mark({ name, className = "size-9 rounded-lg text-sm" }: { name: string; className?: string }) {
  return (
    <span aria-hidden className={`inline-flex shrink-0 items-center justify-center bg-muted font-semibold text-muted-foreground ${className}`}>
      {name.charAt(0)}
    </span>
  );
}

function PlatformTile({ card, status }: { card: PlatformCard; status: TrackingStatus }) {
  const storeHref = useStoreHref();
  const state = cardState(card, status);
  const connected = state.tone !== "neutral";
  return (
    <div data-platform-card={card.id} className="flex h-full flex-col gap-3 rounded-lg bg-card p-5">
      {/* Mark beside the name only, the blurb full width: four cards share a 1280 px row, and an
          indented text column wrapped "Google Analytics 4" onto two lines. */}
      <div className="flex items-center gap-3">
        <Mark name={card.name} />
        <div className="min-w-0 font-medium leading-snug">{card.name}</div>
      </div>
      <p className="text-sm text-muted-foreground">{card.blurb}</p>
      {/* Status and action share the bottom row, so every card lines up whatever its blurb's length. */}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
        <StatusCell tone={state.tone} weight={state.tone === "neutral" ? "soft" : undefined}>
          {state.label}
        </StatusCell>
        <Button
          nativeButton={false}
          size="sm"
          variant={connected ? "outline" : "default"}
          className="gap-1.5 max-md:min-h-11"
          render={<Link href={storeHref(card.href)} />}
        >
          {connected ? <Settings2 className="size-4" aria-hidden /> : <Plug className="size-4" aria-hidden />}
          {connected ? "Kelola" : "Hubungkan"}
        </Button>
      </div>
    </div>
  );
}

function SalesByChannel({ channels, status }: { channels: AdChannelStatus[]; status: TrackingStatus }) {
  const totals = channels.reduce((a, c) => ({ orders: a.orders + c.orders, revenue: a.revenue + c.revenue }), { orders: 0, revenue: 0 });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Penjualan per saluran</CardTitle>
        <p className="text-xs text-muted-foreground">
          Dari pesanan toko Anda (tanpa yang dibatalkan). Belanja iklan dan ROAS hanya ada di platform iklannya.
        </p>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Saluran</TableHead>
                <TableHead className="hidden sm:table-cell">Pelacakan</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Pesanan</TableHead>
                <TableHead className="text-right">Pendapatan</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {channels.map((c) => {
                const card = PLATFORM_CARDS.find((p) => p.channel === c.key && p.id !== "google-ads")!;
                const state = cardState(card, status);
                return (
                  <TableRow key={c.key}>
                    <TableCell>
                      <span className="flex items-center gap-2.5 font-medium">
                        <Mark name={c.name} className="size-6 rounded-md text-xs" />
                        {/* The `google` channel's sales cover GA4 and Google Ads alike. */}
                        {c.key === "google" ? "Google" : c.name}
                      </span>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <StatusCell tone={state.tone} weight={state.tone === "neutral" ? "soft" : undefined}>{state.label}</StatusCell>
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">{num(c.orders)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {IDR(c.revenue)}
                      <div className="text-xs text-muted-foreground sm:hidden">{num(c.orders)} pesanan</div>
                    </TableCell>
                  </TableRow>
                );
              })}
              {channels.length === 0 && (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={4} className="py-10 text-center text-sm text-muted-foreground">
                    Belum ada pesanan dari saluran iklan. Baris muncul sendiri begitu ada pesanan yang tercatat
                    berasal dari sebuah saluran.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell className="font-semibold">Total</TableCell>
                <TableCell className="hidden sm:table-cell" />
                <TableCell className="hidden text-right font-semibold tabular-nums sm:table-cell">{num(totals.orders)}</TableCell>
                <TableCell className="text-right font-semibold tabular-nums">
                  {IDR(totals.revenue)}
                  <div className="text-xs font-normal text-muted-foreground sm:hidden">{num(totals.orders)} pesanan</div>
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

export function PemasaranClient({ channels, feed, status }: { channels: AdChannelStatus[]; feed: FeedStatus; status: TrackingStatus }) {
  return (
    <>
      <PageHeader title="Pemasaran" desc="Hubungkan platform iklan dan lihat penjualan dari setiap saluran.">
        <Button
          variant="outline"
          onClick={() => {
            exportCsv(
              "pemasaran",
              channels.map((c) => {
                const card = PLATFORM_CARDS.find((p) => p.channel === c.key && p.id !== "google-ads")!;
                return {
                  // Same label as the table: the `google` channel's sales cover GA4 and Google Ads alike.
                  Saluran: c.key === "google" ? "Google" : c.name,
                  // The SAME words the cards show — `cardState` is the one definition.
                  Status: cardState(card, status).label,
                  ...(c.key === ("google" as TrackingChannelKey) ? { "Google Ads": cardState(PLATFORM_CARDS[2], status).label } : {}),
                  Pesanan: c.orders,
                  Pendapatan: c.revenue,
                };
              }),
            );
            toast.success("Laporan pemasaran diekspor.");
          }}
        >
          <Download /> Ekspor laporan
        </Button>
      </PageHeader>

      <div className="space-y-6">
        <section aria-labelledby="platform-iklan" className="space-y-3">
          <h2 id="platform-iklan" className="text-sm font-medium text-muted-foreground">Platform iklan</h2>
          <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
            {PLATFORM_CARDS.map((c) => (
              <PlatformTile key={c.id} card={c} status={status} />
            ))}
          </div>
        </section>

        <FeedCard feed={feed} />

        <SalesByChannel channels={channels} status={status} />
      </div>
    </>
  );
}
