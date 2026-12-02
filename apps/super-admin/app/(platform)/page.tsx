import { redirect } from "next/navigation";
import { platformRouteGate } from "@/lib/platform-auth";
import Link from "next/link";
import {
  Wallet,
  ShoppingBag,
  Store,
  UserPlus,
  Coins,
  ArrowUpRight,
  ArrowRight,
  Landmark,
  Receipt,
  TriangleAlert,
  Clock,
  DatabaseBackup,
  type LucideIcon,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@tokophi/ui/card";
import { Avatar, AvatarFallback } from "@tokophi/ui/avatar";
import { Badge } from "@tokophi/ui/badge";
import { ResponsiveTable, DataCard, DataRow } from "@tokophi/ui/admin/responsive-table";
import { EmptyState } from "@tokophi/ui/admin/empty-state";
import { IDR, num, share, timeAgo } from "@tokophi/lib/format";
import { BILLING } from "@tokophi/lib/billing";
import { initials, SegmentBadge, ActivityIcon, InvoiceBadge, RiskReasonChip } from "@/components/bits";
import { RevenueChart } from "./revenue-chart";
import {
  getPlatform,
  getStores,
  getSubscriptionStats,
  getStatusDistribution,
  type StatusSlice,
  getInvoices,
  getActivity,
  getRevenueSeries,
  getPlatformFloat,
  getRiskQueue,
  getConversion,
  getFinanceStats,
  getPlatformFinance,
  getPendingApprovals,
  getOpenTicketCount,
} from "@/lib/data";
import { getBackupHealth } from "@/lib/backup-health";
import type { BackupState } from "@/lib/backup-verdict";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { KpiTile } from "@tokophi/ui/admin/kpi-tile";

export const dynamic = "force-dynamic";

// Keyed on `StatusSlice`, not `StoreStatus`: this card's slices must sum to EVERY store, and VIP —
// which has no `StoreStatus` member — was simply missing. The card totalled 6 while the KPI beside
// it read "Toko aktif 2 / 7", and every share on it was a share of the wrong denominator.
const STATUS_BAR: Record<StatusSlice, string> = {
  aktif: "bg-success",
  digratiskan: "bg-chart-2", // active on a granted period — open, not paying (8.26)
  vip: "bg-primary",
  trial: "bg-warning",
  menunggak: "bg-chart-5",
  ditangguhkan: "bg-destructive",
  demo: "bg-muted-foreground/40", // the seeded demo store — counted, never money (8.27)
};

export default async function PlatformDashboard() {
  // SEC-9: the rank floor for this route group, BEFORE a single privileged read.
  // `platformGate(min)` inside each action stays the mutation boundary; this is additive.
  //
  // ⚠️ THE DASHBOARD FORWARDS INSTEAD OF REFUSING, and it is the ONE page that does. Every login
  // lands here — `middleware.ts` sends a signed-in operator from `/login` to `/`, and it runs on
  // the edge where it cannot know a rank — so a `support` operator would meet a wall every single
  // time they signed in. They are sent to their own home instead. The enforcement is identical:
  // this returns before a single figure is read.
  const gate = await platformRouteGate("/");
  if (!gate.ok) redirect(gate.landing);

  const [platform, stores, subStats, statusDistribution, invoices, activity, revenue, float, risk, conv, fin, platformFinance, pending, openTickets, backup] =
    await Promise.all([
      getPlatform(),
      getStores(),
      getSubscriptionStats(),
      getStatusDistribution(),
      getInvoices(),
      getActivity(),
      getRevenueSeries(),
      getPlatformFloat(),
      getRiskQueue(),
      getConversion(),
      getFinanceStats(),
      getPlatformFinance(),
      getPendingApprovals(),
      getOpenTicketCount(),
      getBackupHealth(),
    ]);

  // KPIs. Every one of these is a number with a query behind it — there are no deltas, because
  // nothing in the schema records last month's value of any of them.
  const KPIS: { label: string; value: string; helper: string; icon: LucideIcon }[] = [
    { label: "MRR", value: IDR(platform.mrr, { compact: true }), helper: `${num(subStats.active)} toko berbayar · ${num(subStats.comped)} digratiskan · ARPU ${IDR(platform.arpu, { compact: true })}${subStats.demo ? " · demo dikecualikan" : ""}`, icon: Wallet },
    { label: "ARR (proyeksi)", value: IDR(platform.mrr * 12, { compact: true }), helper: "MRR × 12", icon: Coins },
    { label: "Diterima (total)", value: IDR(fin.revenuePaid, { compact: true }), helper: `${num(fin.invoicesPaid)} tagihan lunas`, icon: Receipt },
    {
      label: "Saldo merchant",
      value: IDR(float.available + float.pending, { compact: true }),
      helper: `uang milik ${num(float.storesWithBalance)} toko — bukan pendapatan kami`,
      // No blue figure: the caption already says "bukan pendapatan kami", and meaning carried by
      // colour alone is read by nobody who cannot see it (UI-UNIFY 4a).
      icon: Landmark,
    },
    { label: "Toko aktif", value: `${num(platform.activeStores)} / ${num(platform.totalStores)}`, helper: `${num(platform.trialStores)} trial · ${num(platform.suspendedStores)} ditangguhkan`, icon: Store },
    { label: "Pendaftar baru (30h)", value: num(platform.newSignups30d), helper: "30 hari terakhir", icon: UserPlus },
  ];

  const topStores = [...stores].sort((a, b) => b.gmv - a.gmv).slice(0, 5);
  const totalStatus = statusDistribution.reduce((a, s) => a + s.count, 0) || 1;
  const recentInvoices = invoices.slice(0, 6);
  const worklist = risk.slice(0, 6);

  // THE OPERATOR'S QUEUE, one row of counts (2026-11-16). Each of these lived on its own screen —
  // payouts on /pencairan, tickets only as a sidebar badge, backups nowhere at all — so "is anything
  // waiting on us?" took five clicks. Zero renders calm ("beres"), never as an alarm.
  const ago = (m: number | null) => (m === null ? "belum pernah" : timeAgo(m));
  const backupWord: Record<BackupState, string> = { ok: "OK", stale: "Bermasalah", unknown: "—" };
  const QUEUE: { key: string; label: string; value: string; sub: string; href?: string; alert: boolean; tone?: "danger" }[] = [
    { key: "signup", label: "Pendaftaran", value: num(pending.length), sub: pending.length ? "menunggu persetujuan" : "beres", href: "/toko", alert: pending.length > 0 },
    { key: "payout", label: "Pencairan", value: num(float.payoutPendingCount), sub: float.payoutPendingCount ? `${IDR(float.payoutObligation, { compact: true })} wajib ditransfer` : "beres", href: "/pencairan", alert: float.payoutPendingCount > 0 },
    { key: "refund", label: "Refund pembeli", value: num(float.refundPendingCount), sub: float.refundPendingCount ? `${IDR(float.refundObligation, { compact: true })} belum kembali` : "beres", href: "/pencairan", alert: float.refundPendingCount > 0 },
    { key: "ticket", label: "Tiket terbuka", value: num(openTickets), sub: openTickets ? "menunggu balasan" : "beres", href: "/tiket", alert: openTickets > 0 },
    {
      key: "backup",
      label: "Backup database",
      // Worst of the two sides decides the headline; the sub-line names both.
      value: backupWord[backup.needsAction ? "stale" : backup.local === "unknown" || backup.offsite === "unknown" ? "unknown" : "ok"],
      sub:
        backup.local === "unknown" && backup.offsite === "unknown"
          ? "volume backup tidak terpasang di sini"
          : `lokal ${backup.local === "unknown" ? "—" : ago(backup.localAgeMin)} · offsite ${backup.offsite === "unknown" ? "—" : ago(backup.offsiteAgeMin)}`,
      alert: backup.needsAction,
      tone: "danger",
    },
  ];

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <PageHeader title="Dashboard" desc="Ringkasan performa seluruh platform" />

      {/* KPIs */}
      {/* Two rows of three (UI-UNIFY 4a): our money first (MRR · ARR · Diterima), then operations
          (Saldo merchant · Toko aktif · Pendaftar baru). At six-up each long caption wrapped to 3-4
          lines in a 180px tile; the shared KpiTile is the same tile Seller's dashboard uses. */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {KPIS.map((k) => (
          <KpiTile key={k.label} icon={k.icon} label={k.label} value={k.value} caption={k.helper} />
        ))}
      </div>

      {/* PERLU TINDAKAN — the operator's morning. Stacked reasons, each one a fact. */}
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="flex items-center gap-2">
            <TriangleAlert className="size-4 text-warning" />
            Perlu tindakan
            {risk.length > 0 && (
              <Badge variant="warning">
                {num(risk.length)}
              </Badge>
            )}
            {/* Counted separately from `risk`, and shown separately below — the two answer different
                questions ("who is about to stop paying us" vs "who is waiting on us"), and one number
                covering both would be a total nobody could act on. */}
            {pending.length > 0 && (
              <Badge variant="secondary" className="border-transparent bg-primary/12 text-primary">
                {num(pending.length)} menunggu persetujuan
              </Badge>
            )}
          </CardTitle>
          <Link href="/toko" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
            Kelola toko <ArrowUpRight className="size-3.5" />
          </Link>
        </CardHeader>
        <CardContent>
          <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {QUEUE.map((q) => {
              const box = `flex h-full flex-col gap-0.5 rounded-xl border px-3 py-2.5 ${
                q.alert ? (q.tone === "danger" ? "border-destructive/40 bg-destructive/5" : "border-warning/40 bg-warning/5") : "border-border"
              }`;
              const body = (
                <>
                  <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    {q.key === "backup" && <DatabaseBackup className="size-3.5" aria-hidden="true" />}
                    {q.label}
                  </span>
                  <span className={`text-lg font-bold tabular-nums ${q.alert ? (q.tone === "danger" ? "text-destructive" : "text-warning") : ""}`}>{q.value}</span>
                  <span className="text-[11px] leading-snug text-muted-foreground">{q.sub}</span>
                </>
              );
              return q.href ? (
                <Link key={q.key} href={q.href} className={`${box} transition-colors hover:bg-muted/60`}>{body}</Link>
              ) : (
                <div key={q.key} className={box} title={backup.newestDumpBytes ? `Dump terbaru ${(backup.newestDumpBytes / 1048576).toFixed(1)} MB · ${num(backup.dumpCount)} dump tersimpan lokal` : undefined}>{body}</div>
              );
            })}
          </div>
          {/* ── THE SIGNUP QUEUE, ABOVE THE CHURN LIST ────────────────────────────────────────────
              First because it is the only block here with a promise attached: the merchant's own
              dashboard tells them "biasanya dalam 1×24 jam", and nothing else notifies anybody —
              there is no mailer in this repo, so this row IS the notification. Rendered only when
              somebody is actually waiting; an empty box that says "0" every morning is how a queue
              stops being read. Oldest first, and the wait is stated in hours, because "3 jam" and
              "31 jam" are the same word ("menunggu") until you write the number. */}
          {pending.length > 0 && (
            <ul className="mb-3 divide-y rounded-xl border border-warning/40 bg-warning/5">
              {pending.slice(0, 5).map((p) => (
                <li key={p.id}>
                  <Link href={`/toko/${p.id}`} className="flex items-center gap-3 rounded-lg px-3 py-3 transition-colors hover:bg-warning/10">
                    <Clock className="size-4 shrink-0 text-warning" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{p.name}</div>
                      {/* The email is the thing being judged — nobody has proved they own it. */}
                      <div className="truncate text-xs text-muted-foreground">{p.email || "—"}</div>
                    </div>
                    <span className="shrink-0 text-xs tabular-nums text-warning">
                      menunggu {p.hoursWaiting < 1 ? "<1" : num(p.hoursWaiting)} jam
                    </span>
                    <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              ))}
              {pending.length > 5 && (
                <li className="px-3 py-2 text-xs text-muted-foreground">
                  +{num(pending.length - 5)} lagi menunggu — <Link href="/toko" className="text-primary hover:underline">lihat semua di Toko</Link>
                </li>
              )}
            </ul>
          )}
          {worklist.length ? (
            <ul className="divide-y">
              {worklist.map((r) => (
                <li key={r.id}>
                  <Link href={`/toko/${r.id}`} className="flex items-center gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-muted/60">
                    <Avatar className="size-9">
                      <AvatarFallback className="bg-primary/12 text-xs font-semibold text-primary">{initials(r.name)}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{r.name}</div>
                      <div className="mt-1 flex flex-wrap gap-1.5 max-md:[&_[data-slot=badge]]:h-auto max-md:[&_[data-slot=badge]]:whitespace-normal">
                        {r.reasons.map((reason, i) => (
                          <RiskReasonChip key={i} reason={reason} />
                        ))}
                      </div>
                    </div>
                    <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex min-h-24 items-center justify-center rounded-xl border border-dashed text-sm text-muted-foreground">
              {pending.length ? "Tidak ada risiko langganan — sisanya antrean pendaftaran di atas." : "Tidak ada toko yang butuh tindakan"}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Collected revenue + subscription summary */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-start justify-between">
            <div>
              <CardTitle>Pendapatan Langganan Diterima</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                {platformFinance.subscriptionPpnEnabled
                  ? "Tagihan berstatus dibayar, per bulan terbit (tagihan baru termasuk PPN 11%)."
                  : "Tagihan berstatus dibayar, per bulan terbit (PPN langganan nonaktif — faktur lama tetap sesuai PPN saat terbit)."}
              </p>
            </div>
            <span className="whitespace-nowrap text-sm font-semibold tabular-nums">{IDR(fin.revenuePaid, { compact: true })} total</span>
          </CardHeader>
          <CardContent>
            <div className="h-64 w-full">
              <RevenueChart data={revenue} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Ringkasan Langganan</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="rounded-lg border bg-primary/5 p-3">
              <p className="text-xs text-muted-foreground">Paket TokoΦ · satu paket, semua fitur</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums">
                {IDR(BILLING.MONTHLY_IDR)}
                <span className="text-sm font-normal text-muted-foreground">/bln</span>
              </p>
              <p className="text-[11px] text-muted-foreground">{BILLING.TRIAL_DAYS} hari trial → {IDR(BILLING.MONTHLY_IDR)}/bln · tahunan {IDR(BILLING.ANNUAL_IDR)} (hemat {BILLING.ANNUAL_DISCOUNT_PCT}%)</p>
            </div>
            {[
              { label: "Pelanggan berbayar", value: `${num(subStats.active)} · ${IDR(subStats.mrr, { compact: true })} MRR`, cls: "text-success" },
              { label: "Digratiskan (comp)", value: num(subStats.comped), cls: "text-info" },
              { label: "VIP (gratis)", value: num(subStats.vip), cls: "text-primary" },
              { label: "Uji coba", value: `${num(subStats.trial)}${subStats.trialEndingSoon ? ` · ${num(subStats.trialEndingSoon)} berakhir ≤1h` : ""}`, cls: "text-warning" },
              { label: "Menunggak", value: num(subStats.pastDue), cls: "text-destructive" },
              { label: "Ditangguhkan", value: num(subStats.suspended), cls: "text-destructive" },
            ].map((r) => (
              <div key={r.label} className="flex items-center justify-between border-b pb-2 text-sm last:border-0 last:pb-0">
                <span className="text-muted-foreground">{r.label}</span>
                <span className={`font-medium tabular-nums ${r.cls}`}>{r.value}</span>
              </div>
            ))}
            <div className="rounded-lg border p-3">
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-muted-foreground">Konversi trial → bayar</span>
                <span className="text-sm font-semibold tabular-nums">
                  {num(conv.converted)} dari {num(conv.trialsEnded)}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {conv.trialsEnded ? `${Math.round(conv.rate * 100)}% toko yang trialnya berakhir pernah membayar` : "Belum ada trial yang berakhir"}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* SALDO MERCHANT (float) + store status */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-start justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Landmark className="size-4 text-muted-foreground" /> Uang Merchant yang Kami Pegang
              </CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Kewajiban platform, bukan pendapatan. Sumber: <code className="font-mono text-[11px]">ledger_entries</code> + <code className="font-mono text-[11px]">payouts</code>.
              </p>
            </div>
            <Link href="/pencairan" className="inline-flex shrink-0 items-center gap-1 text-sm text-primary hover:underline">
              Antrean pencairan <ArrowUpRight className="size-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border p-4">
              <div className="text-xs text-muted-foreground">Tersedia (bisa ditarik)</div>
              <div className="mt-1 text-xl font-bold tabular-nums">{IDR(float.available)}</div>
              <p className="mt-1 text-[11px] text-muted-foreground">Merchant boleh menariknya kapan saja.</p>
            </div>
            <div className="rounded-xl border p-4">
              <div className="text-xs text-muted-foreground">Dalam proses (belum settle)</div>
              <div className="mt-1 text-xl font-bold tabular-nums">{IDR(float.pending)}</div>
              <p className="mt-1 text-[11px] text-muted-foreground">Cair saat pesanan selesai.</p>
            </div>
            <div className={`rounded-xl border p-4 ${float.payoutPendingCount ? "border-warning/40 bg-warning/5" : ""}`}>
              <div className="text-xs text-muted-foreground">Wajib ditransfer</div>
              <div className={`mt-1 text-xl font-bold tabular-nums ${float.payoutPendingCount ? "text-warning" : ""}`}>
                {IDR(float.payoutObligation)}
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">{num(float.payoutPendingCount)} permintaan pencairan menunggu kami.</p>
            </div>
            {/* Task 8.31 — the BUYERS' side of the counter: prepaid orders cancelled after payment.
                Kept apart from the payout tile, which is money owed to MERCHANTS out of the ledger. */}
            <div className={`rounded-xl border p-4 sm:col-span-3 ${float.refundPendingCount ? "border-destructive/40 bg-destructive/5" : ""}`}>
              <div className="text-xs text-muted-foreground">Refund ke pembeli</div>
              <div className={`mt-1 text-xl font-bold tabular-nums ${float.refundPendingCount ? "text-destructive" : ""}`}>
                {IDR(float.refundObligation)}
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {num(float.refundPendingCount)} pesanan prabayar dibatalkan setelah dibayar — uang pembeli yang masih kami pegang. Sumber: <code className="font-mono text-[11px]">refunds</code>.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Status Toko</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex h-3 overflow-hidden rounded-full">
              {statusDistribution.map((s) => (
                <div key={s.status} className={STATUS_BAR[s.status]} style={{ width: `${(s.count / totalStatus) * 100}%` }} title={`${s.label}: ${s.count}`} />
              ))}
            </div>
            <div className="space-y-2.5">
              {statusDistribution.map((s) => (
                <div key={s.status} className="flex items-center gap-2.5 text-sm">
                  <span className={`size-2.5 shrink-0 rounded-full ${STATUS_BAR[s.status]}`} />
                  <span className="flex-1">{s.label}</span>
                  <span className="font-semibold tabular-nums">{s.count}</span>
                  <span className="w-12 text-right text-xs tabular-nums text-muted-foreground">{share((s.count / totalStatus) * 100)}</span>
                </div>
              ))}
            </div>
            {fin.invoicesFailed > 0 && (
              <div className="rounded-lg bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
                {fin.invoicesFailed} tagihan <b>gagal dibayar</b> ({IDR(fin.revenueFailed)}) — pembayaran ditolak, bukan sekadar telat.
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent invoices + activity */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Tagihan Terbaru</CardTitle>
            <Link href="/paket" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
              Lihat semua <ArrowUpRight className="size-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="px-0 pb-0">
            {recentInvoices.length === 0 ? <EmptyState title="Belum ada tagihan" /> : (
            <ResponsiveTable
              cards={recentInvoices.map((inv) => (
                <DataCard key={inv.id} title={<span className="wrap-anywhere font-mono text-sm">{inv.id}</span>} badge={<InvoiceBadge status={inv.status} />}>
                  <DataRow label="Toko"><span className="wrap-anywhere">{inv.store}</span></DataRow>
                  <DataRow label="Jumlah" strong>{IDR(inv.amount)}</DataRow>
                  <DataRow label="Terbit">{timeAgo(inv.daysAgo * 1440)}</DataRow>
                </DataCard>
              ))}
              table={
                <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="px-6 pb-2 font-medium">Invoice</th>
                    <th className="px-2 pb-2 font-medium">Toko</th>
                    <th className="px-2 pb-2 text-right font-medium">Jumlah</th>
                    <th className="px-2 pb-2 font-medium">Status</th>
                    <th className="px-6 pb-2 text-right font-medium">Terbit</th>
                  </tr>
                </thead>
                <tbody>
                  {recentInvoices.map((inv) => (
                    <tr key={inv.id} className="border-b last:border-0 hover:bg-muted/40">
                      <td className="px-6 py-2.5 font-mono text-xs">{inv.id}</td>
                      <td className="max-w-[12rem] truncate px-2 py-2.5 font-medium">{inv.store}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{IDR(inv.amount)}</td>
                      <td className="px-2 py-2.5">
                        <InvoiceBadge status={inv.status} />
                      </td>
                      <td className="px-6 py-2.5 text-right text-xs text-muted-foreground">{timeAgo(inv.daysAgo * 1440)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
                </div>
              }
            />
            )}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t px-6 py-3 text-sm">
              <span className="text-muted-foreground">Belum dibayar ({num(fin.invoicesPending)}) · gagal ({num(fin.invoicesFailed)})</span>
              <span className="font-semibold tabular-nums text-warning">{IDR(fin.revenuePending + fin.revenueFailed)}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Aktivitas Platform</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {activity.length ? (
              activity.slice(0, 8).map((a) => (
                <div key={a.id} className="flex items-start gap-3">
                  <ActivityIcon kind={a.kind} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm leading-snug">{a.text}</p>
                    <p className="text-xs text-muted-foreground">{timeAgo(a.minutesAgo)}</p>
                  </div>
                </div>
              ))
            ) : (
              <p className="py-4 text-sm text-muted-foreground">Belum ada aktivitas.</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Top stores by GMV — merchants' money, labelled as such */}
      <Card>
        <CardHeader className="flex-row items-start justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ShoppingBag className="size-4 text-muted-foreground" /> Toko Teratas (GMV)
            </CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              GMV = nilai transaksi merchant ({IDR(platform.gmv, { compact: true })} total, di luar pesanan batal) — <b>uang mereka, bukan pendapatan kami</b>.
            </p>
          </div>
          <Link href="/toko" className="inline-flex shrink-0 items-center gap-1 text-sm text-primary hover:underline">
            Semua toko <ArrowUpRight className="size-3.5" />
          </Link>
        </CardHeader>
        <CardContent className="space-y-1">
          {topStores.map((s) => (
            <Link key={s.id} href={`/toko/${s.id}`} className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted/60">
              <Avatar className="size-9">
                <AvatarFallback className="bg-primary/12 text-xs font-semibold text-primary">{initials(s.name)}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <div className="wrap-anywhere text-sm font-medium md:truncate">{s.name}</div>
                <div className="text-xs text-muted-foreground md:truncate">
                  {s.city || "—"} · {num(s.orders)} pesanan · {num(s.orders30d)} dalam 30h
                </div>
              </div>
              <SegmentBadge segment={s.segment} />
              <div className="w-24 text-right text-sm font-semibold tabular-nums">{IDR(s.gmv, { compact: true })}</div>
            </Link>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
