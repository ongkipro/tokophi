import { redirect } from "next/navigation";
import { platformRouteGate } from "@/lib/platform-auth";
import Link from "next/link";
import {
  ArrowUpRight,
  ArrowRight,
  Check,
  Clock,
  TriangleAlert,
  UserPlus,
  Banknote,
  Undo2,
  LifeBuoy,
  DatabaseBackup,
  LayoutList,
  type LucideIcon,
} from "lucide-react";
import { Avatar, AvatarFallback } from "@tokophi/ui/avatar";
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
import { Widget } from "@tokophi/ui/admin/widget";
import { DistributionBar } from "@tokophi/ui/admin/distribution-bar";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import type { StatusTone } from "@tokophi/ui/admin/status-tones";
import { cn } from "@tokophi/ui/lib/utils";

export const dynamic = "force-dynamic";

// Keyed on `StatusSlice`, not `StoreStatus`: this widget's slices must sum to EVERY store, and VIP —
// which has no `StoreStatus` member — was simply missing. The card totalled 6 while the KPI beside
// it read "Toko aktif 2 / 7", and every share on it was a share of the wrong denominator.
// One tone per slice, so the bar reads as seven distinct bands; the legend carries glyph + word + count.
const SLICE_TONE: Record<StatusSlice, StatusTone> = {
  aktif: "good",
  digratiskan: "neutral", // active on a granted period — open, not paying (8.26)
  vip: "progress",
  trial: "info",
  menunggak: "warn",
  ditangguhkan: "bad",
  demo: "done", // the seeded demo store — counted, never money (8.27)
};

// Tone tiles (UI-BOARD): a tile is a grey tone on the white widget, never an outlined box. An alert
// tile changes tone AND carries a glyph and its own words, so the colour is never the only signal.
const TILE = "flex h-full min-w-0 flex-col gap-1 rounded-lg px-3 py-3";
const tileTone = (alert: boolean, danger = false) => (alert ? (danger ? "bg-destructive/10" : "bg-warning/10") : "bg-muted/50");
const figureTone = (alert: boolean, danger = false) => (alert ? (danger ? "text-destructive" : "text-warning") : "");
const WIDGET_LINK = "inline-flex min-h-9 items-center gap-1 rounded-md text-sm font-medium text-primary hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none max-md:min-h-11";
const ROW_LINK = "flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";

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
  const KPIS: { label: string; value: string; helper: string }[] = [
    { label: "MRR", value: IDR(platform.mrr, { compact: true }), helper: `${num(subStats.active)} toko berbayar · ${num(subStats.comped)} digratiskan · ARPU ${IDR(platform.arpu, { compact: true })}${subStats.demo ? " · demo dikecualikan" : ""}` },
    { label: "ARR (proyeksi)", value: IDR(platform.mrr * 12, { compact: true }), helper: "MRR × 12" },
    { label: "Diterima (total)", value: IDR(fin.revenuePaid, { compact: true }), helper: `${num(fin.invoicesPaid)} tagihan lunas` },
    {
      label: "Saldo merchant",
      value: IDR(float.available + float.pending, { compact: true }),
      helper: `uang milik ${num(float.storesWithBalance)} toko — bukan pendapatan kami`,
      // No blue figure: the caption already says "bukan pendapatan kami", and meaning carried by
      // colour alone is read by nobody who cannot see it (UI-UNIFY 4a).
    },
    { label: "Toko aktif", value: `${num(platform.activeStores)} / ${num(platform.totalStores)}`, helper: `${num(platform.trialStores)} trial · ${num(platform.suspendedStores)} ditangguhkan` },
    { label: "Pendaftar baru (30h)", value: num(platform.newSignups30d), helper: "30 hari terakhir" },
  ];

  const topStores = [...stores].sort((a, b) => b.gmv - a.gmv).slice(0, 5);
  const totalStatus = statusDistribution.reduce((a, s) => a + s.count, 0);
  const recentInvoices = invoices.slice(0, 6);
  const worklist = risk.slice(0, 6);

  // THE OPERATOR'S QUEUE, one row of counts (2026-11-16). Each of these lived on its own screen —
  // payouts on /pencairan, tickets only as a sidebar badge, backups nowhere at all — so "is anything
  // waiting on us?" took five clicks. Zero renders calm ("beres"), never as an alarm.
  const ago = (m: number | null) => (m === null ? "belum pernah" : timeAgo(m));
  const backupWord: Record<BackupState, string> = { ok: "OK", stale: "Bermasalah", unknown: "—" };
  const QUEUE: { key: string; label: string; value: string; sub: string; href?: string; alert: boolean; tone?: "danger"; icon: LucideIcon }[] = [
    { key: "signup", label: "Pendaftaran", value: num(pending.length), sub: pending.length ? "menunggu persetujuan" : "beres", href: "/toko", alert: pending.length > 0, icon: UserPlus },
    { key: "payout", label: "Pencairan", value: num(float.payoutPendingCount), sub: float.payoutPendingCount ? `${IDR(float.payoutObligation, { compact: true })} wajib ditransfer` : "beres", href: "/pencairan", alert: float.payoutPendingCount > 0, icon: Banknote },
    { key: "refund", label: "Refund pembeli", value: num(float.refundPendingCount), sub: float.refundPendingCount ? `${IDR(float.refundObligation, { compact: true })} belum kembali` : "beres", href: "/pencairan", alert: float.refundPendingCount > 0, icon: Undo2 },
    { key: "ticket", label: "Tiket terbuka", value: num(openTickets), sub: openTickets ? "menunggu balasan" : "beres", href: "/tiket", alert: openTickets > 0, icon: LifeBuoy },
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
      icon: DatabaseBackup,
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="Dashboard" desc="Ringkasan performa seluruh platform" />

      {/* KPIs */}
      {/* Two rows of three (UI-UNIFY 4a): our money first (MRR · ARR · Diterima), then operations
          (Saldo merchant · Toko aktif · Pendaftar baru). At six-up each long caption wrapped to 3-4
          lines in a 180px tile; the shared KpiTile is the same tile Seller's dashboard uses. */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {KPIS.map((k) => (
          <KpiTile key={k.label} label={k.label} value={k.value} caption={k.helper} />
        ))}
      </div>

      {/* PERLU TINDAKAN — the operator's morning. Stacked reasons, each one a fact. */}
      <Widget
        id="perlu-tindakan"
        title="Perlu tindakan"
        note={
          risk.length > 0 || pending.length > 0 ? (
            <span className="mt-1 flex flex-wrap gap-1.5">
              {risk.length > 0 && (
                <StatusCell tone="warn" icon={TriangleAlert} weight="soft">{num(risk.length)} toko berisiko</StatusCell>
              )}
              {/* Counted separately from `risk`, and shown separately below — the two answer different
                  questions ("who is about to stop paying us" vs "who is waiting on us"), and one number
                  covering both would be a total nobody could act on. */}
              {pending.length > 0 && (
                <StatusCell tone="info" icon={Clock} weight="soft">{num(pending.length)} menunggu persetujuan</StatusCell>
              )}
            </span>
          ) : undefined
        }
        action={
          <Link href="/toko" className={WIDGET_LINK}>
            Kelola toko <ArrowUpRight aria-hidden className="size-3.5" />
          </Link>
        }
      >
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {QUEUE.map((q) => {
            const danger = q.tone === "danger";
            const Glyph = q.alert ? TriangleAlert : Check;
            const body = (
              <>
                <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <q.icon aria-hidden className="size-3.5 shrink-0" />
                  <span className="truncate">{q.label}</span>
                </span>
                <span className={cn("flex items-center gap-1.5 text-lg leading-tight font-bold tabular-nums", figureTone(q.alert, danger))}>
                  {q.value}
                  <Glyph aria-hidden className={cn("size-4 shrink-0", !q.alert && "text-success")} />
                </span>
                <span className="text-xs leading-snug text-muted-foreground">{q.sub}</span>
              </>
            );
            return q.href ? (
              <Link
                key={q.key}
                href={q.href}
                className={cn(TILE, tileTone(q.alert, danger), "transition-colors hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none")}
              >
                {body}
              </Link>
            ) : (
              <div key={q.key} className={cn(TILE, tileTone(q.alert, danger))} title={backup.newestDumpBytes ? `Dump terbaru ${(backup.newestDumpBytes / 1048576).toFixed(1)} MB · ${num(backup.dumpCount)} dump tersimpan lokal` : undefined}>{body}</div>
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
          <ul className="mb-3 space-y-0.5 rounded-lg bg-warning/10 p-1">
            {pending.slice(0, 5).map((p) => (
              <li key={p.id}>
                <Link href={`/toko/${p.id}`} className="flex items-center gap-3 rounded-md px-3 py-2.5 transition-colors hover:bg-warning/15 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
                  <Clock aria-hidden className="size-4 shrink-0 text-warning" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{p.name}</div>
                    {/* The email is the thing being judged — nobody has proved they own it. */}
                    <div className="truncate text-xs text-muted-foreground">{p.email || "—"}</div>
                  </div>
                  <span className="shrink-0 text-xs tabular-nums text-warning">
                    menunggu {p.hoursWaiting < 1 ? "<1" : num(p.hoursWaiting)} jam
                  </span>
                  <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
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
          <ul className="space-y-0.5">
            {worklist.map((r) => (
              <li key={r.id}>
                <Link href={`/toko/${r.id}`} className={ROW_LINK}>
                  <Avatar className="size-9">
                    <AvatarFallback className="bg-primary/12 text-xs font-semibold text-primary">{initials(r.name)}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{r.name}</div>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {r.reasons.map((reason, i) => (
                        <RiskReasonChip key={i} reason={reason} />
                      ))}
                    </div>
                  </div>
                  <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex min-h-24 items-center justify-center gap-2 rounded-lg bg-muted/50 px-3 text-center text-sm text-muted-foreground">
            <Check aria-hidden className="size-4 shrink-0 text-success" />
            {pending.length ? "Tidak ada risiko langganan — sisanya antrean pendaftaran di atas." : "Tidak ada toko yang butuh tindakan"}
          </div>
        )}
      </Widget>

      {/* Collected revenue + subscription summary */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Widget
          id="pendapatan"
          className="lg:col-span-2"
          title="Pendapatan Langganan Diterima"
          note={
            platformFinance.subscriptionPpnEnabled
              ? "Tagihan berstatus dibayar, per bulan terbit (tagihan baru termasuk PPN 11%)."
              : "Tagihan berstatus dibayar, per bulan terbit (PPN langganan nonaktif — faktur lama tetap sesuai PPN saat terbit)."
          }
          // The total rides in the header from md up; on a phone it would squeeze the title into an
          // ellipsis, so it is said once above the chart instead.
          action={<span className="whitespace-nowrap text-sm font-semibold tabular-nums max-md:hidden">{IDR(fin.revenuePaid, { compact: true })} total</span>}
        >
          <p className="mb-2 text-sm font-semibold tabular-nums md:hidden">{IDR(fin.revenuePaid, { compact: true })} total</p>
          <div className="h-64 w-full">
            <RevenueChart data={revenue} />
          </div>
        </Widget>

        <Widget id="ringkasan-langganan" title="Ringkasan Langganan" bodyClassName="space-y-3">
          <div className="rounded-lg bg-primary/5 p-3">
            <p className="text-xs text-muted-foreground">Paket TokoΦ · satu paket, semua fitur</p>
            <p className="mt-0.5 text-lg font-bold tabular-nums">
              {IDR(BILLING.MONTHLY_IDR)}
              <span className="text-sm font-normal text-muted-foreground">/bln</span>
            </p>
            <p className="text-xs text-muted-foreground">{BILLING.TRIAL_DAYS} hari trial → {IDR(BILLING.MONTHLY_IDR)}/bln · tahunan {IDR(BILLING.ANNUAL_IDR)} (hemat {BILLING.ANNUAL_DISCOUNT_PCT}%)</p>
          </div>
          {/* Plain rows: the label names the group and the figure is right-aligned; spacing, not a
              rule under each row, keeps them apart. No coloured figures: a count is not a verdict. */}
          <dl className="space-y-2">
            {[
              { label: "Pelanggan berbayar", value: `${num(subStats.active)} · ${IDR(subStats.mrr, { compact: true })} MRR` },
              { label: "Digratiskan (comp)", value: num(subStats.comped) },
              { label: "VIP (gratis)", value: num(subStats.vip) },
              { label: "Uji coba", value: `${num(subStats.trial)}${subStats.trialEndingSoon ? ` · ${num(subStats.trialEndingSoon)} berakhir ≤1h` : ""}` },
              { label: "Menunggak", value: num(subStats.pastDue) },
              { label: "Ditangguhkan", value: num(subStats.suspended) },
            ].map((r) => (
              <div key={r.label} className="flex items-center justify-between gap-3 text-sm">
                <dt className="text-muted-foreground">{r.label}</dt>
                <dd className="text-right font-medium tabular-nums">{r.value}</dd>
              </div>
            ))}
          </dl>
          <div className="rounded-lg bg-muted/50 p-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-xs text-muted-foreground">Konversi trial → bayar</span>
              <span className="text-sm font-semibold tabular-nums">
                {num(conv.converted)} dari {num(conv.trialsEnded)}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {conv.trialsEnded ? `${Math.round(conv.rate * 100)}% toko yang trialnya berakhir pernah membayar` : "Belum ada trial yang berakhir"}
            </p>
          </div>
        </Widget>
      </div>

      {/* SALDO MERCHANT (float) + store status */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Widget
          id="uang-merchant"
          className="lg:col-span-2"
          title="Uang Merchant yang Kami Pegang"
          note={
            <>
              Kewajiban platform, bukan pendapatan. Sumber: <code className="font-mono text-xs">ledger_entries</code> + <code className="font-mono text-xs">payouts</code>.
            </>
          }
          action={
            <Link href="/pencairan" className={cn(WIDGET_LINK, "max-md:min-w-11 max-md:justify-center")}>
              <span className="max-md:sr-only">Antrean pencairan</span> <ArrowUpRight aria-hidden className="size-3.5 max-md:size-4" />
            </Link>
          }
          bodyClassName="grid gap-3 sm:grid-cols-3"
        >
          <div className={cn(TILE, "bg-muted/50 p-4")}>
            <div className="text-xs text-muted-foreground">Tersedia (bisa ditarik)</div>
            <div className="text-xl font-bold tabular-nums">{IDR(float.available)}</div>
            <p className="text-xs text-muted-foreground">Merchant boleh menariknya kapan saja.</p>
          </div>
          <div className={cn(TILE, "bg-muted/50 p-4")}>
            <div className="text-xs text-muted-foreground">Dalam proses (belum settle)</div>
            <div className="text-xl font-bold tabular-nums">{IDR(float.pending)}</div>
            <p className="text-xs text-muted-foreground">Cair saat pesanan selesai.</p>
          </div>
          <div className={cn(TILE, tileTone(float.payoutPendingCount > 0), "p-4")}>
            <div className="text-xs text-muted-foreground">Wajib ditransfer</div>
            <div className={cn("flex items-center gap-1.5 text-xl font-bold tabular-nums", figureTone(float.payoutPendingCount > 0))}>
              {IDR(float.payoutObligation)}
              {float.payoutPendingCount > 0 && <TriangleAlert aria-hidden className="size-4 shrink-0" />}
            </div>
            <p className="text-xs text-muted-foreground">{num(float.payoutPendingCount)} permintaan pencairan menunggu kami.</p>
          </div>
          {/* Task 8.31 — the BUYERS' side of the counter: prepaid orders cancelled after payment.
              Kept apart from the payout tile, which is money owed to MERCHANTS out of the ledger. */}
          <div className={cn(TILE, tileTone(float.refundPendingCount > 0, true), "p-4 sm:col-span-3")}>
            <div className="text-xs text-muted-foreground">Refund ke pembeli</div>
            <div className={cn("flex items-center gap-1.5 text-xl font-bold tabular-nums", figureTone(float.refundPendingCount > 0, true))}>
              {IDR(float.refundObligation)}
              {float.refundPendingCount > 0 && <TriangleAlert aria-hidden className="size-4 shrink-0" />}
            </div>
            <p className="text-xs text-muted-foreground">
              {num(float.refundPendingCount)} pesanan prabayar dibatalkan setelah dibayar — uang pembeli yang masih kami pegang. Sumber: <code className="font-mono text-xs">refunds</code>.
            </p>
          </div>
        </Widget>

        {/* The legend rows are NOT links to a filtered Toko list: that list keeps its filters in
            client state, and its status filter has four values where this has seven slices. The one
            honest destination is the list grouped by status, so the widget's action goes there. */}
        <Widget
          id="status-toko"
          title="Status Toko"
          note={`${num(totalStatus)} toko, jumlah dan porsinya`}
          action={
            <Link href="/toko?tampilan=status" className={WIDGET_LINK}>
              <LayoutList aria-hidden className="size-3.5" /> Per status
            </Link>
          }
          bodyClassName="space-y-4"
        >
          <DistributionBar
            className="sm:[&>ul]:grid-cols-1"
            emptyLabel="Belum ada toko"
            format={(n) => `${num(n)} · ${share(totalStatus ? (n / totalStatus) * 100 : 0)}`}
            segments={statusDistribution.map((s) => ({ key: s.status, label: s.label, value: s.count, tone: SLICE_TONE[s.status] }))}
          />
          {fin.invoicesFailed > 0 && (
            <div className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
              <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
              <span>
                {fin.invoicesFailed} tagihan <b>gagal dibayar</b> ({IDR(fin.revenueFailed)}) — pembayaran ditolak, bukan sekadar telat.
              </span>
            </div>
          )}
        </Widget>
      </div>

      {/* Recent invoices + activity */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Widget
          id="tagihan-terbaru"
          className="lg:col-span-2"
          title="Tagihan Terbaru"
          action={
            <Link href="/paket" className={WIDGET_LINK}>
              Lihat semua <ArrowUpRight aria-hidden className="size-3.5" />
            </Link>
          }
          bodyClassName="space-y-3"
        >
          {recentInvoices.length === 0 ? <EmptyState title="Belum ada tagihan" /> : (
            <ResponsiveTable
              cards={recentInvoices.map((inv) => (
                <DataCard key={inv.id} className="px-0" title={<span className="wrap-anywhere font-mono text-sm">{inv.id}</span>} badge={<InvoiceBadge status={inv.status} />}>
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
                        <th className="px-2 pb-2 font-medium">Invoice</th>
                        <th className="px-2 pb-2 font-medium">Toko</th>
                        <th className="px-2 pb-2 text-right font-medium">Jumlah</th>
                        <th className="px-2 pb-2 font-medium">Status</th>
                        <th className="px-2 pb-2 text-right font-medium">Terbit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentInvoices.map((inv) => (
                        <tr key={inv.id} className="transition-colors hover:bg-muted/60">
                          <td className="rounded-l-md px-2 py-2 font-mono text-xs">{inv.id}</td>
                          {/* max-width is ignored on a table cell and `truncate` made the name's full width the
                              column's minimum (table 463px in a 429px card at 1024); a one-line
                              clamp that may wrap lets the column shrink. */}
                          <td className="px-2 py-2 font-medium"><span className="line-clamp-1 wrap-anywhere" title={inv.store}>{inv.store}</span></td>
                          <td className="px-2 py-2 text-right tabular-nums">{IDR(inv.amount)}</td>
                          <td className="px-2 py-2">
                            <InvoiceBadge status={inv.status} />
                          </td>
                          <td className="rounded-r-md px-2 py-2 text-right text-xs text-muted-foreground tabular-nums">{timeAgo(inv.daysAgo * 1440)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              }
            />
          )}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-muted/50 px-3 py-2.5 text-sm">
            <span className="text-muted-foreground">Belum dibayar ({num(fin.invoicesPending)}) · gagal ({num(fin.invoicesFailed)})</span>
            <span className="font-semibold tabular-nums">{IDR(fin.revenuePending + fin.revenueFailed)}</span>
          </div>
        </Widget>

        <Widget id="aktivitas" title="Aktivitas Platform" bodyClassName="space-y-3">
          {activity.length ? (
            activity.slice(0, 8).map((a) => (
              <div key={a.id} className="flex items-start gap-3">
                <span className="mt-0.5"><ActivityIcon kind={a.kind} /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-snug">{a.text}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">{timeAgo(a.minutesAgo)}</p>
                </div>
              </div>
            ))
          ) : (
            <p className="py-4 text-sm text-muted-foreground">Belum ada aktivitas.</p>
          )}
        </Widget>
      </div>

      {/* Top stores by GMV — merchants' money, labelled as such */}
      <Widget
        id="toko-teratas"
        title="Toko Teratas (GMV)"
        note={
          <>
            GMV = nilai transaksi merchant ({IDR(platform.gmv, { compact: true })} total, di luar pesanan batal) — <b>uang mereka, bukan pendapatan kami</b>.
          </>
        }
        action={
          <Link href="/toko" className={WIDGET_LINK}>
            Semua toko <ArrowUpRight aria-hidden className="size-3.5" />
          </Link>
        }
        bodyClassName="space-y-0.5"
      >
        {topStores.map((s) => (
          <Link key={s.id} href={`/toko/${s.id}`} className={cn(ROW_LINK, "max-md:flex-wrap max-md:gap-y-1.5")}>
            <Avatar className="size-9">
              <AvatarFallback className="bg-primary/12 text-xs font-semibold text-primary">{initials(s.name)}</AvatarFallback>
            </Avatar>
            {/* On a phone the name takes the first line whole; the stage and the GMV wrap under it. */}
            <div className="min-w-0 flex-1 max-md:basis-[calc(100%-3rem)]">
              <div className="wrap-anywhere text-sm font-medium md:truncate">{s.name}</div>
              <div className="text-xs text-muted-foreground md:truncate">
                {s.city || "—"} · {num(s.orders)} pesanan · {num(s.orders30d)} dalam 30h
              </div>
            </div>
            <SegmentBadge segment={s.segment} className="max-md:ml-12" />
            <div className="w-24 text-right text-sm font-semibold tabular-nums max-md:ml-auto">{IDR(s.gmv, { compact: true })}</div>
          </Link>
        ))}
      </Widget>
    </div>
  );
}
