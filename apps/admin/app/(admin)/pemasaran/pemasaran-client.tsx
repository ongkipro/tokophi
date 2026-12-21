"use client";

import Link from "next/link";
import { toast } from "sonner";
import { Download, Settings2, Plug, Megaphone, ChartPieIcon, HeartPulseIcon } from "lucide-react";

import { PageHeader } from "@tokophi/ui/admin/page-header";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import type { StatusTone } from "@tokophi/ui/admin/status-tones";
import { IDR, num } from "@tokophi/lib/format";
import type { AdChannelStatus } from "@/lib/data/marketing";
import type { EngineSummary, TrackingChannelKey, TrackingStatus } from "@/lib/data/tracking";
import { ENGINE_KEYS, ENGINE_ORDER, sharePct, type EngineKey } from "@/lib/engine-keys";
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
        <CardTitle><ChartPieIcon aria-hidden />Penjualan per saluran</CardTitle>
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

// Same four as the platform cards above. Google Ads is its own column: it is its own delivery (T1).
const ENGINE_META: Record<EngineKey, { name: string; href: string; server: (s: TrackingStatus) => boolean }> = {
  meta: { name: "Meta", href: "/pemasaran/meta", server: (s) => s.meta.server },
  google: { name: "Google Analytics 4", href: "/pemasaran/google", server: (s) => s.google.server },
  "google-ads": { name: "Google Ads", href: "/pemasaran/google#google-ads", server: (s) => s.google.adsServer },
  tiktok: { name: "TikTok", href: "/pemasaran/tiktok", server: (s) => s.tiktok.server },
};

/** One platform's verdict. Failures outrank everything: a single dead letter is the thing to fix. */
function engineState(ch: EngineSummary["channels"][EngineKey], serverOn: boolean): { tone: StatusTone; label: string } {
  if (ch.failed > 0) return { tone: "bad", label: `${num(ch.failed)} gagal` };
  if (!serverOn && ch.queuedTotal === 0) return { tone: "neutral", label: "Jalur server mati" };
  if (ch.pending > 0) return { tone: "progress", label: "Sedang dikirim" };
  if (ch.succeeded > 0) return { tone: "good", label: "Berjalan" };
  if (ch.held > 0) return { tone: "warn", label: "Menunggu bayar" };
  return { tone: "neutral", label: "Belum ada kiriman" };
}

function pctLabel(v: number | null) {
  return v === null ? "—" : `${v}%`;
}

// TRACK-ENGINE T2: Meta, Google and TikTok side by side — what reached each platform from the store's
// own website orders, and how often each delivery carried that platform's match keys. Delivery
// diagnostics, so the page renders this only for `integrations:write`.
function EngineHealth({ engine, status }: { engine: EngineSummary; status: TrackingStatus }) {
  const storeHref = useStoreHref();
  return (
    <Card>
      <CardHeader>
        <CardTitle><HeartPulseIcon aria-hidden />Kesehatan konversi</CardTitle>
        <p className="text-xs text-muted-foreground">
          7 hari terakhir: {num(engine.webOrders)} pesanan web toko Anda, dan berapa yang terkirim lewat server ke setiap
          platform.
        </p>
      </CardHeader>
      <CardContent>
        <div className="grid gap-6 md:grid-cols-2 md:gap-8 2xl:grid-cols-4">
          {ENGINE_ORDER.map((key) => {
            const meta = ENGINE_META[key];
            const ch = engine.channels[key];
            const serverOn = meta.server(status);
            const state = engineState(ch, serverOn);
            // Server path off and nothing queued: a column of zeros and dashes says less than one line.
            const off = !serverOn && ch.queuedTotal === 0;
            return (
              <section key={key} data-engine-channel={key} aria-labelledby={`engine-${key}`} className="min-w-0 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 id={`engine-${key}`} className="font-medium">{meta.name}</h3>
                  <StatusCell tone={state.tone} weight={state.tone === "neutral" ? "soft" : undefined}>
                    {state.label}
                  </StatusCell>
                </div>
                {off ? (
                  <p className="text-sm text-muted-foreground">
                    Belum ada yang dikirim lewat server. Aktifkan di halaman Kelola agar pembelian tetap tercatat walau
                    pixel diblokir.
                  </p>
                ) : (
                  <>
                    <div>
                      <div className="text-2xl font-semibold tabular-nums">
                        {num(ch.succeeded)}
                        <span className="text-sm font-normal text-muted-foreground"> / {num(engine.webOrders)}</span>
                      </div>
                      <div className="text-xs text-muted-foreground">terkirim dari pesanan web</div>
                    </div>
                    <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
                      <dt className="text-muted-foreground">Gagal</dt>
                      <dd className="text-right tabular-nums">{num(ch.failed)}</dd>
                      <dt className="text-muted-foreground">Menunggu bayar</dt>
                      <dd className="text-right tabular-nums">{num(ch.held)}</dd>
                    </dl>
                    <div>
                      <div className="mb-1 text-xs font-medium text-muted-foreground">Data pencocokan per kiriman</div>
                      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
                        {ENGINE_KEYS[key].map((k) => (
                          <div key={k.key} className="contents">
                            <dt className="text-muted-foreground">{k.label}</dt>
                            <dd className="text-right tabular-nums">{pctLabel(sharePct(ch.keys[k.key] ?? 0, ch.queuedTotal))}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  </>
                )}
                <Button nativeButton={false} size="sm" variant="outline" className="max-md:min-h-11" render={<Link href={storeHref(meta.href)} />} aria-label={`Kelola ${meta.name}`}>
                  <Settings2 className="size-4" aria-hidden /> Kelola
                </Button>
              </section>
            );
          })}
        </div>
        <p className="mt-5 text-xs text-muted-foreground">
          Data pencocokan: berapa persen kiriman membawa data itu. Makin lengkap, makin mudah platform mencocokkan
          pembelian dengan iklannya. Angka dari pesanan toko Anda, bukan dari laporan platform.
        </p>
      </CardContent>
    </Card>
  );
}

export function PemasaranClient({
  channels,
  feed,
  status,
  engine,
}: {
  channels: AdChannelStatus[];
  feed: FeedStatus;
  status: TrackingStatus;
  engine: EngineSummary | null;
}) {
  return (
    <>
      <PageHeader icon={Megaphone} title="Pemasaran" desc="Hubungkan platform iklan dan lihat penjualan dari setiap saluran.">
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

        {engine && <EngineHealth engine={engine} status={status} />}

        <FeedCard feed={feed} />

        <SalesByChannel channels={channels} status={status} />
      </div>
    </>
  );
}
