"use client";
import { refusalOr } from "@/lib/gate-error";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDownToLine, ArrowLeftRight, ArrowRight, CalendarDays, ChevronDown, Clock, Hourglass, Info, Landmark, Loader2, ReceiptText, Save, Wallet } from "lucide-react";
import { Alert } from "@tokophi/ui/alert";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { EmptyState } from "@tokophi/ui/admin/empty-state";
import { Card, CardContent } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { Badge } from "@tokophi/ui/badge";
import { KpiTile } from "@tokophi/ui/admin/kpi-tile";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import { Widget } from "@tokophi/ui/admin/widget";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@tokophi/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@tokophi/ui/table";
import { IDR } from "@tokophi/lib/format";
import { DateTimeCell } from "@/components/admin/date-time-cell";
import { OrderStatusBadge } from "@/components/admin/order-status";
import { useCan } from "@/components/admin/permissions";
import { InvoiceDialog } from "@/components/admin/saldo/invoice-dialog";
import { SaldoFilters } from "@/components/admin/saldo/saldo-filters";
import { SaldoPager } from "@/components/admin/saldo/saldo-pager";
import { useSaldoUrl } from "@/components/admin/saldo/use-saldo-url";
import { MOVEMENT_STATUS, movementState, payoutStatus, type StatusMeta } from "@/components/admin/keuangan/board-status";
import { TileLink } from "@/components/admin/keuangan/tile-link";
import { fetchInvoiceDetail, saveBankAccount } from "@/lib/actions/ledger";
import type {
  Balance,
  InvoiceDetail,
  LedgerCounts,
  LedgerFilters,
  Movement,
  Paged,
  PayoutContext,
  PayoutRow,
  PendingFund,
  SaldoTab,
} from "@/lib/data/ledger";
import type { OrderStatus } from "@/lib/types/domain";

const KIND_LABEL: Record<string, string> = {
  sale: "Penjualan",
  retur: "Retur",
  payout: "Penarikan",
  adjustment: "Penyesuaian",
};

// ── DAILY "FOLDER" GROUPING for the mutasi list (owner request 2026-08-24) ──────────────────────
// The flat list read as one long unbroken table: a 16-char mono order number inline with the label
// made rows ragged, and a merchant reconciling "kemarin" had to scan timestamps row by row. Rows on
// one PAGE are grouped under a day header (WIB — the same day definition every report uses) carrying
// the count and the day's net, folder-style. Grouping is per page deliberately: the server pages by
// PAGE_SIZE, and a day that spans a page boundary re-announces its header on the next page rather
// than pulling unbounded rows to keep a "complete" folder.
const DAY_WIB = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", weekday: "long", day: "numeric", month: "long", year: "numeric" });
const dayKeyWib = (d: Date | string | number) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
function groupByDay<T extends { createdAt: Date | string | number; amount: number }>(rows: T[]) {
  const out: { key: string; label: string; net: number; rows: T[] }[] = [];
  for (const r of rows) {
    const key = dayKeyWib(r.createdAt);
    const last = out[out.length - 1];
    if (last && last.key === key) { last.rows.push(r); last.net += r.amount; }
    else out.push({ key, label: DAY_WIB.format(new Date(r.createdAt)), net: r.amount, rows: [r] });
  }
  return out;
}

/** A state as a filled cell: glyph + word (UI-BOARD B2). One renderer for movements and payouts. */
function StateCell({ meta }: { meta: StatusMeta }) {
  return <StatusCell tone={meta.tone} icon={meta.icon}>{meta.label}</StatusCell>;
}

/**
 * Saldo filters IN SQL, so a zero-row tab has two causes and they need two sentences. `counts` is
 * the unfiltered landmark (see the Tabs below) — it is what says whether the ledger has ever held
 * one of these — while `<paged>.total` is what survived the date/status filter.
 *
 * Every one of these three used to read "…pada filter ini" unconditionally, so a seller who had
 * never withdrawn anything was told to check a filter they had never set, on the money screen.
 */
function FilteredEmpty({ what, onClear }: { what: string; onClear: () => void }) {
  return (
    <EmptyState
      kind="filter"
      title={`Tidak ada ${what} pada rentang ini`}
      desc="Longgarkan rentang tanggal atau statusnya untuk melihat lebih banyak."
      action={{ label: "Hapus filter", onClick: onClear }}
    />
  );
}

function MoneyRow({ label, value, muted, strong }: { label: string; value: string; muted?: boolean; strong?: boolean }) {
  return (
    <div className={`flex justify-between ${strong ? "text-sm font-semibold" : "text-sm"} ${muted ? "text-muted-foreground" : ""}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

/** The order behind a Mutasi row, unfolded INLINE under it: what the buyer bought and the money
 *  breakdown (produk → ongkir → diskon → total). Fetched on expand, so it can be loading or absent. */
function MovementDetail({ number, detail, loading }: { number: string | null; detail: InvoiceDetail | null | undefined; loading: boolean }) {
  if (loading || detail === undefined) {
    return (
      <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Memuat rincian…
      </div>
    );
  }
  if (!detail) {
    return <p className="py-6 text-center text-sm text-muted-foreground">Rincian pesanan tidak ditemukan.</p>;
  }
  return (
    <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
      {/* Isi pesanan */}
      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">Isi pesanan</p>
        {/* Each line's left cell is flex-1 + min-w-0 and the TITLE is clamped to 2 lines — a
            100-char marketplace-style product name used to run into the price column (owner report,
            2026-08-24). The full name stays reachable via title=. */}
        <ul className="space-y-1.5">
          {detail.lines.map((l) => (
            <li key={l.id} className="flex items-start justify-between gap-3 text-sm">
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 break-words font-medium" title={l.product}>{l.product}</span>
                <span className="block text-xs text-muted-foreground">
                  {l.variant ? `${l.variant} · ` : ""}× {l.qty}
                </span>
              </span>
              <span className="shrink-0 tabular-nums text-muted-foreground">{IDR(l.total)}</span>
            </li>
          ))}
          {detail.lines.length === 0 && <li className="text-sm text-muted-foreground">Tidak ada item tercatat.</li>}
        </ul>
        {detail.customer && (
          <p className="pt-1 text-xs text-muted-foreground">
            Pembeli: {detail.customer}
            {detail.courier && <> · {detail.courier}</>}
          </p>
        )}
      </div>
      {/* Rincian dana */}
      <div className="space-y-1.5 rounded-lg bg-card p-3">
        <MoneyRow label="Subtotal produk" value={IDR(detail.subtotal)} muted />
        {detail.discount > 0 && <MoneyRow label="Diskon" value={`− ${IDR(detail.discount)}`} muted />}
        <MoneyRow label="Ongkos kirim" value={detail.shipping === 0 ? "Gratis" : IDR(detail.shipping)} muted />
        <div className="pt-1.5">
          <MoneyRow label="Total pesanan" value={IDR(detail.total)} strong />
        </div>
        <div className="pt-1.5">
          <Button variant="outline" size="sm" nativeButton={false} render={<Link href={`/pesanan/${number ?? detail.number}`} />}>
            Buka pesanan <ArrowRight aria-hidden />
          </Button>
        </div>
      </div>
    </div>
  );
}

export function SaldoClient({
  balance,
  counts,
  ctx,
  tab,
  filters,
  movements,
  pending,
  payouts,
  today,
}: {
  /** The merchant's (WIB) today, from the server — the date picker's presets count back from it. */
  today: string;
  balance: Balance;
  counts: LedgerCounts;
  ctx: PayoutContext;
  tab: SaldoTab | "rekening";
  filters: LedgerFilters;
  movements: Paged<Movement> | null;
  pending: Paged<PendingFund> | null;
  payouts: Paged<PayoutRow> | null;
}) {
  const router = useRouter();
  const { filter } = useSaldoUrl();
  const canWrite = useCan("settings:write");
  const [busy, start] = useActionTransition();

  /**
   * Wipe every filter this screen owns; `filter()` also resets the page for us.
   * ⚠️ These are the URL's OWN keys (`dari`/`sampai`), NOT the parsed `LedgerFilters` field names
   * (`from`/`to`) — `filter()` patches the query string verbatim, so the parsed names delete nothing
   * and the button silently does nothing. Same keys the Reset in `saldo-filters.tsx` uses.
   */
  const clearFilters = () => filter({ dari: undefined, sampai: undefined, status: undefined });

  const [bankName, setBankName] = React.useState(ctx.bankName ?? "");
  const [bankAccount, setBankAccount] = React.useState(ctx.bankAccount ?? "");
  const [bankHolder, setBankHolder] = React.useState(ctx.bankHolder ?? "");
  const [tried, setTried] = React.useState(false);

  // Which held invoice the merchant opened. The dialog opens immediately (spinner) and the row's
  // detail is fetched in the same click — an effect would just re-render the tree to say "now go".
  const [invoice, setInvoice] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<InvoiceDetail | null>(null);
  const [loadingInvoice, setLoadingInvoice] = React.useState(false);

  const openInvoice = async (orderId: string, number: string) => {
    setInvoice(number);
    setDetail(null);
    setLoadingInvoice(true);
    try {
      setDetail(await fetchInvoiceDetail(orderId));
    } catch (error) {
      toast.error(refusalOr(error, "Gagal memuat rincian invoice."));
    } finally {
      setLoadingInvoice(false);
    }
  };

  // Mutasi rows expand INLINE (accordion) rather than opening the dialog: click a sale row → its
  // order detail unfolds in a row right below it; click again to hide. One open at a time. The
  // detail is fetched on first expand and cached per order so re-opening is instant.
  const [expandedOrder, setExpandedOrder] = React.useState<string | null>(null);
  // Day folders open by default; a collapsed day keeps its header as the summary line (count + net).
  const [collapsedDays, setCollapsedDays] = React.useState<Record<string, boolean>>({});
  const [rowDetail, setRowDetail] = React.useState<Record<string, InvoiceDetail | null>>({});
  const [rowLoading, setRowLoading] = React.useState<string | null>(null);
  const toggleRow = async (orderId: string) => {
    if (expandedOrder === orderId) {
      setExpandedOrder(null);
      return;
    }
    setExpandedOrder(orderId);
    if (rowDetail[orderId] === undefined) {
      setRowLoading(orderId);
      try {
        const d = await fetchInvoiceDetail(orderId);
        setRowDetail((prev) => ({ ...prev, [orderId]: d }));
      } catch (error) {
        toast.error(refusalOr(error, "Gagal memuat rincian pesanan."));
        setRowDetail((prev) => ({ ...prev, [orderId]: null }));
      } finally {
        setRowLoading(null);
      }
    }
  };

  const saveBank = () =>
    start(async () => {
      const r = await saveBankAccount({ bankName, bankAccount, bankHolder });
      if (r.ok) {
        toast.success("Rekening disimpan.");
        router.refresh();
      } else toast.error(r.error ?? "Gagal menyimpan rekening.");
    });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Saldo (Riwayat)"
        desc="Riwayat saldo dan pencairan terdahulu. Pembayaran pesanan baru langsung masuk ke rekening atau akun penjual."
      />

      {/* SOM-6a (ADR 0023): platform ledger is read-only history; no new withdrawals are created. */}
      <Alert variant="info" role="note" data-saldo-readonly="" className="border-transparent flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5 text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
          <p>
            <span className="font-medium text-foreground">Mode riwayat:</span> TokoΦ tidak lagi menahan dana hasil penjualan atau membuka penarikan saldo baru. Pembeli mentransfer langsung ke rekening bank Anda atau lewat akun pembayaran Anda sendiri.
          </p>
        </div>
        <Button size="sm" variant="outline" className="shrink-0" nativeButton={false} render={<Link href="/pengaturan?section=rekening" />}>
          <Landmark aria-hidden /> Atur rekening penerima transfer
        </Button>
      </Alert>

      {/* ── Ringkasan riwayat ───────────────────────────────────────────────
          Each tile opens the tab that lists its rows (UI-BOARD B5). "Ditarik kembali (retur)" has no
          list of its own (the mutasi status filter has no retur slice), so it is shown and not linked. */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <TileLink href="/saldo?tab=mutasi">
          <KpiTile label="Saldo tersedia (riwayat)" value={IDR(balance.available)} caption="catatan saldo platform terdahulu" />
        </TileLink>
        <TileLink href="/saldo?tab=proses">
          <KpiTile label="Dana dalam proses" value={IDR(balance.pending)} caption={<span className="tabular-nums">menunggu {counts.pending} pesanan selesai</span>} />
        </TileLink>
        <TileLink href="/saldo?tab=penarikan">
          <KpiTile label="Sudah ditarik" value={IDR(balance.withdrawn)} caption="total pencairan historis" />
        </TileLink>
        <KpiTile label="Ditarik kembali (retur)" value={IDR(balance.returned)} caption="paket yang kembali (historis)" />
      </div>

      {/* ── Rincian ───────────────────────────────────────────────────────────
          Tab / periode / status / halaman all live in the URL, so every list below is paged and
          filtered IN SQL. The tab counts are deliberately unfiltered totals — they are landmarks,
          and a landmark that moves when you filter is not a landmark. */}
      <Tabs value={tab} onValueChange={(v) => filter({ tab: String(v) })}>
        {/* These four labels carry counts, so they are ~452px wide and overflowed every real phone
            (audit:responsive: 360/390/414 by 108/78/54px). Squeezing them would shred the labels; a
            landmark you cannot read is not a landmark. So the strip SCROLLS instead — the same rule
            the storefront's gallery uses, and the reason the audit excuses horizontal scrollers.
            `-mx-4 px-4` lets it bleed to the screen edge on mobile so the scroll reads as intentional. */}
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <TabsList className="w-max">
            <TabsTrigger value="mutasi" className="tabular-nums"><ArrowLeftRight aria-hidden /> Mutasi ({counts.movements})</TabsTrigger>
            <TabsTrigger value="proses" className="tabular-nums"><Hourglass aria-hidden /> Dana dalam proses ({counts.pending})</TabsTrigger>
            <TabsTrigger value="penarikan" className="tabular-nums"><ArrowDownToLine aria-hidden /> Penarikan ({counts.payouts})</TabsTrigger>
            <TabsTrigger value="rekening"><Landmark aria-hidden /> Rekening</TabsTrigger>
          </TabsList>
        </div>

        {/* Mutasi — the full book. */}
        <TabsContent value="mutasi">
          {movements && (
            <Card>
              <CardContent className="space-y-3 p-0">
                <div className="px-4 pt-4">
                  <SaldoFilters tab="mutasi" today={today} filters={filters} total={movements.total} />
                </div>
                {movements.total === 0 ? (
                  counts.movements === 0 ? (
                    <EmptyState
                      icon={Wallet}
                      title="Belum ada mutasi saldo"
                      desc="Setiap pesanan yang selesai menambah saldo di sini, dan setiap penarikan menguranginya."
                      action={{ label: "Lihat pesanan", href: "/pesanan" }}
                    />
                  ) : (
                    <FilteredEmpty what="mutasi" onClear={clearFilters} />
                  )
                ) : (
                  <>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          {/* The DAY lives in each folder header now; this column is only the clock. */}
                          <TableHead>Jam</TableHead>
                          <TableHead>Keterangan</TableHead>
                          {/* Below sm the status rides under Keterangan so Jumlah fits a phone (O-13). */}
                          <TableHead className="hidden sm:table-cell">Status</TableHead>
                          <TableHead className="text-right">Jumlah</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {groupByDay(movements.rows).map((day) => (
                          <React.Fragment key={day.key}>
                            {/* The day "folder" is a DROPDOWN now (owner 2026-08-24): a store doing
                                hundreds of movements a day buries every other day — collapsing a
                                day keeps its header (count + net) as the summary line. Open by
                                default: the common case is reading today, not archiving it. */}
                            <DayHeader
                              colSpan={4}
                              label={day.label}
                              count={`${day.rows.length} mutasi`}
                              open={!collapsedDays[day.key]}
                              onToggle={() => setCollapsedDays((prev) => ({ ...prev, [day.key]: !prev[day.key] }))}
                              total={
                                <span className={day.net < 0 ? "text-destructive" : "text-success"}>
                                  {day.net < 0 ? "−" : "+"}{IDR(Math.abs(day.net))}
                                </span>
                              }
                            />
                            {!collapsedDays[day.key] && day.rows.map((m) => {
                          const s = MOVEMENT_STATUS[movementState(m)];
                          const canExpand = !!m.orderId;
                          const isOpen = expandedOrder === m.orderId;
                          return (
                            <React.Fragment key={m.id}>
                              <TableRow
                                className={canExpand ? "cursor-pointer" : undefined}
                                data-state={isOpen ? "selected" : undefined}
                                onClick={canExpand ? () => toggleRow(m.orderId!) : undefined}
                              >
                                {/* The day lives in the folder header — the row keeps only the clock,
                                    so the column stays one short tabular token instead of two lines. */}
                                <TableCell className="py-3.5 text-muted-foreground"><time dateTime={new Date(m.createdAt).toISOString()} className="tabular-nums">{new Date(m.createdAt).toLocaleTimeString("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit" }).replace(".", ":")}</time></TableCell>
                                <TableCell>
                                  {/* Short title: the label alone carries the line; the long mono
                                      order number drops to its own truncated small line (it used to
                                      sit inline and made every row as wide as PHI-542364344CTQ). */}
                                  {/* The row is clickable for a mouse; this button is the same toggle for
                                      the keyboard and announces whether the detail is open. */}
                                  {canExpand ? (
                                    <button
                                      type="button"
                                      aria-expanded={isOpen}
                                      onClick={(e) => { e.stopPropagation(); toggleRow(m.orderId!); }}
                                      className="-mx-1 flex items-center rounded-md px-1 font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                                    >
                                      {KIND_LABEL[m.kind] ?? m.kind}
                                      <ChevronDown aria-hidden className={`ml-1.5 inline size-3.5 text-muted-foreground transition-transform ${isOpen ? "rotate-180" : ""}`} />
                                    </button>
                                  ) : (
                                    <span className="flex items-center font-medium">{KIND_LABEL[m.kind] ?? m.kind}</span>
                                  )}
                                  {m.orderNumber && (
                                    <span className="block max-w-[11rem] truncate font-mono text-xs leading-4 text-muted-foreground" title={m.orderNumber}>{m.orderNumber}</span>
                                  )}
                                  <div className="mt-1 sm:hidden"><StateCell meta={s} /></div>
                                </TableCell>
                                <TableCell className="hidden sm:table-cell">
                                  <StateCell meta={s} />
                                </TableCell>
                                <TableCell
                                  className={`text-right tabular-nums ${m.amount < 0 ? "text-destructive" : ""}`}
                                >
                                  {m.amount < 0 ? "−" : "+"}
                                  {IDR(Math.abs(m.amount))}
                                </TableCell>
                              </TableRow>
                              {isOpen && (
                                <TableRow className="hover:bg-transparent">
                                  <TableCell colSpan={4} className="bg-muted/50 p-0">
                                    <MovementDetail
                                      number={m.orderNumber}
                                      detail={m.orderId ? rowDetail[m.orderId] : null}
                                      loading={rowLoading === m.orderId}
                                    />
                                  </TableCell>
                                </TableRow>
                              )}
                            </React.Fragment>
                          );
                            })}
                          </React.Fragment>
                        ))}
                      </TableBody>
                    </Table>
                    <SaldoPager
                      page={movements.page}
                      pageCount={movements.pageCount}
                      total={movements.total}
                      unit="mutasi"
                    />
                  </>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* Dana tertahan, PER INVOICE — a lump sum reads as the platform sitting on the seller's
            cash. Showing which order holds which rupiah, who is waiting for it, and what has to
            happen to release it, is the difference between a ledger and an excuse. */}
        <TabsContent value="proses">
          {pending && (
            <Card>
              <CardContent className="space-y-3 p-0">
                <div className="px-4 pt-4">
                  <SaldoFilters tab="proses" today={today} filters={filters} total={pending.total} />
                </div>
                {pending.total === 0 ? (
                  counts.pending === 0 ? (
                    <EmptyState
                      icon={Clock}
                      title="Tidak ada dana dalam proses"
                      desc="Dana dari pesanan yang belum selesai ditahan di sini, lalu pindah ke saldo begitu pesanannya diselesaikan."
                      action={{ label: "Lihat pesanan", href: "/pesanan" }}
                    />
                  ) : (
                    <FilteredEmpty what="dana tertahan" onClear={clearFilters} />
                  )
                ) : (
                  <>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Invoice</TableHead>
                          <TableHead className="hidden sm:table-cell">Pembeli</TableHead>
                          <TableHead className="hidden md:table-cell">Tanggal</TableHead>
                          <TableHead className="hidden sm:table-cell">Status pesanan</TableHead>
                          <TableHead className="text-right">Jumlah</TableHead>
                          <TableHead className="hidden w-0 sm:table-cell" />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {pending.rows.map((p) => (
                          <TableRow key={p.orderId}>
                            <TableCell>
                              <button
                                type="button"
                                className="rounded-md font-mono font-medium outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
                                onClick={() => openInvoice(p.orderId, p.number)}
                              >
                                {p.number}
                              </button>
                              {p.isCod && (
                                <Badge variant="secondary" className="ml-2 h-5 px-1.5 text-xs">
                                  COD
                                </Badge>
                              )}
                              {/* Phone: buyer + status fold under the invoice so Jumlah fits (O-13). */}
                              <div className="mt-1 flex flex-col items-start gap-1 sm:hidden">
                                <span className="text-xs text-muted-foreground">{p.customer ?? "—"}</span>
                                <OrderStatusBadge status={p.status as OrderStatus} />
                              </div>
                            </TableCell>
                            <TableCell className="hidden sm:table-cell">
                              <div className="font-medium">{p.customer ?? "—"}</div>
                              <div className="text-xs text-muted-foreground">{p.city ?? "—"}</div>
                            </TableCell>
                            <TableCell className="hidden py-3.5 text-muted-foreground md:table-cell"><DateTimeCell value={p.placedAt} /></TableCell>
                            <TableCell className="hidden sm:table-cell">
                              <OrderStatusBadge status={p.status as OrderStatus} />
                            </TableCell>
                            <TableCell className="text-right tabular-nums">{IDR(p.amount)}</TableCell>
                            <TableCell className="hidden text-right sm:table-cell">
                              <Button variant="ghost" size="sm" onClick={() => openInvoice(p.orderId, p.number)}>
                                <ReceiptText aria-hidden /> Rincian
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    <SaldoPager page={pending.page} pageCount={pending.pageCount} total={pending.total} unit="invoice" />
                  </>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="penarikan">
          {payouts && (
            <Card>
              <CardContent className="space-y-3 p-0">
                <div className="px-4 pt-4">
                  <SaldoFilters tab="penarikan" today={today} filters={filters} total={payouts.total} />
                </div>
                {payouts.total === 0 ? (
                  counts.payouts === 0 ? (
                    <EmptyState
                      icon={ArrowDownToLine}
                      title="Belum ada riwayat penarikan"
                      desc="Riwayat pencairan saldo lama muncul di sini. Penarikan baru sudah ditutup karena pembayaran pembeli kini masuk langsung ke rekening atau akun penjual."
                    />
                  ) : (
                    <FilteredEmpty what="penarikan" onClear={clearFilters} />
                  )
                ) : (
                  <>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Diajukan</TableHead>
                          <TableHead className="hidden md:table-cell">Cair</TableHead>
                          <TableHead className="hidden sm:table-cell">Rekening</TableHead>
                          <TableHead className="hidden sm:table-cell">Status</TableHead>
                          <TableHead className="text-right">Jumlah</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {/* Same day-folder dropdown as Mutasi (owner: hundreds of payouts a day
                            stack into one wall) — grouped on the REQUEST day, sum = day's total. */}
                        {groupByDay(payouts.rows.map((p) => ({ ...p, createdAt: p.requestedAt }))).map((day) => (
                          <React.Fragment key={day.key}>
                            <DayHeader
                              colSpan={5}
                              label={day.label}
                              count={`${day.rows.length} penarikan`}
                              open={!collapsedDays["po-" + day.key]}
                              onToggle={() => setCollapsedDays((prev) => ({ ...prev, ["po-" + day.key]: !prev["po-" + day.key] }))}
                              total={IDR(Math.abs(day.net))}
                            />
                            {!collapsedDays["po-" + day.key] && day.rows.map((p) => {
                          const s = payoutStatus(p.status);
                          return (
                            <TableRow key={p.id}>
                              <TableCell className="py-3.5 text-muted-foreground">
                                <DateTimeCell value={p.requestedAt} />
                                <div className="mt-1 flex flex-col items-start gap-1 sm:hidden">
                                  <span className="text-xs text-foreground">{p.bankName} · <span className="tabular-nums">{p.bankAccount}</span></span>
                                  <StateCell meta={s} />
                                </div>
                              </TableCell>
                              <TableCell className="hidden py-3.5 text-muted-foreground md:table-cell">
                                {p.paidAt ? <DateTimeCell value={p.paidAt} /> : "—"}
                              </TableCell>
                              <TableCell className="hidden sm:table-cell">
                                <div className="font-medium">
                                  {p.bankName} · <span className="tabular-nums">{p.bankAccount}</span>
                                </div>
                                {p.bankHolder && <div className="text-xs text-muted-foreground">a.n. {p.bankHolder}</div>}
                                {/* payouts.note is keyed by status: gagal ⇒ why it was refused (the
                                    money is back in the balance), selesai ⇒ the operator's bank
                                    transfer reference — the number to match against mutasi rekening. */}
                                {p.status === "gagal" && p.note && (
                                  <div className="text-xs text-destructive">Alasan: {p.note}</div>
                                )}
                                {p.status === "selesai" && p.note && (
                                  <div className="text-xs text-muted-foreground">Ref: {p.note}</div>
                                )}
                              </TableCell>
                              <TableCell className="hidden sm:table-cell">
                                <StateCell meta={s} />
                              </TableCell>
                              <TableCell className="text-right tabular-nums">{IDR(p.amount)}</TableCell>
                            </TableRow>
                          );
                            })}
                          </React.Fragment>
                        ))}
                      </TableBody>
                    </Table>
                    <SaldoPager
                      page={payouts.page}
                      pageCount={payouts.pageCount}
                      total={payouts.total}
                      unit="penarikan"
                    />
                  </>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="rekening">
          <Widget
            id="rekening"
            title="Rekening untuk menerima transfer pembeli"
            note="Rekening ini ditampilkan ke pembeli saat memilih metode Transfer Bank di checkout."
          >
            {/* `saveBankAccount` refuses a blank field; the same rule is checked here first so the
                sentence lands under the field that is missing instead of in a toast. */}
            <form
              noValidate
              className="grid max-w-xl gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                setTried(true);
                if (bankName.trim() && bankAccount.trim() && bankHolder.trim()) saveBank();
              }}
            >
              <BankField id="bank" label="Nama bank" error={tried && !bankName.trim() ? "Nama bank wajib diisi." : null}>
                <Input id="bank" value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="mis. BCA" autoComplete="off" disabled={!canWrite} aria-invalid={tried && !bankName.trim() ? true : undefined} aria-describedby={tried && !bankName.trim() ? "bank-error" : undefined} />
              </BankField>
              <BankField id="rek" label="Nomor rekening" error={tried && !bankAccount.trim() ? "Nomor rekening wajib diisi." : null}>
                <Input
                  id="rek"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="Angka saja, mis. 1234567890"
                  value={bankAccount}
                  onChange={(e) => setBankAccount(e.target.value.replace(/\D/g, ""))}
                  className="tabular-nums"
                  disabled={!canWrite}
                  aria-invalid={tried && !bankAccount.trim() ? true : undefined}
                  aria-describedby={tried && !bankAccount.trim() ? "rek-error" : undefined}
                />
              </BankField>
              <BankField id="an" label="Nama pemilik rekening" error={tried && !bankHolder.trim() ? "Nama pemilik rekening wajib diisi." : null}>
                <Input id="an" value={bankHolder} onChange={(e) => setBankHolder(e.target.value)} placeholder="Sesuai buku tabungan" autoComplete="off" disabled={!canWrite} aria-invalid={tried && !bankHolder.trim() ? true : undefined} aria-describedby={tried && !bankHolder.trim() ? "an-error" : undefined} />
              </BankField>
              {canWrite && (
                <div className="flex justify-end">
                  <Button type="submit" disabled={busy}>
                    {busy ? <Loader2 aria-hidden className="animate-spin" /> : <Save aria-hidden />} Simpan rekening
                  </Button>
                </div>
              )}
            </form>
          </Widget>
        </TabsContent>
      </Tabs>

      <InvoiceDialog
        number={invoice}
        data={detail}
        loading={loadingInvoice}
        open={!!invoice}
        onOpenChange={(v) => !v && setInvoice(null)}
      />
    </div>
  );
}

/**
 * A day "folder" row of the Mutasi / Penarikan tables. The whole row is the toggle: a real button
 * spanning the cell, so it is reachable by keyboard and says whether the day is open.
 */
function DayHeader({ colSpan, label, count, total, open, onToggle }: { colSpan: number; label: string; count: string; total: React.ReactNode; open: boolean; onToggle: () => void }) {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={colSpan} className="p-0">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex min-h-10 w-full items-center justify-between gap-2 bg-muted/50 px-2 py-2 text-left outline-none select-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
        >
          <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold">
            <ChevronDown aria-hidden className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${open ? "" : "-rotate-90"}`} />
            <CalendarDays aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">{label}</span>
            <span className="shrink-0 font-normal text-muted-foreground tabular-nums">· {count}</span>
          </span>
          <span className="shrink-0 text-xs font-medium tabular-nums">{total}</span>
        </button>
      </TableCell>
    </TableRow>
  );
}

function BankField({ id, label, error, children }: { id: string; label: string; error: string | null; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && <p id={`${id}-error`} className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
