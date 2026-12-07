"use client";
import { refusalOr } from "@/lib/gate-error";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDownToLine, CalendarDays, ChevronDown, Clock, Info, Loader2, Undo2, Wallet } from "lucide-react";
import { Alert } from "@tokophi/ui/alert";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { EmptyState } from "@tokophi/ui/admin/empty-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Separator } from "@tokophi/ui/separator";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { Badge } from "@tokophi/ui/badge";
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

const PAYOUT_LABEL: Record<string, { label: string; cls: string }> = {
  menunggu: { label: "Menunggu", cls: "bg-warning/15 text-warning" },
  diproses: { label: "Diproses", cls: "bg-info/12 text-info" },
  selesai: { label: "Selesai", cls: "bg-success/12 text-success" },
  gagal: { label: "Gagal", cls: "bg-destructive/12 text-destructive" },
};

/** A ledger row's status in the merchant's words — `payout` rows are stored as `available`. */
function movementStatus(m: Movement): { label: string; cls: string } {
  if (m.kind === "payout") return { label: "Sudah ditarik", cls: "bg-info/12 text-info" };
  if (m.status === "pending") return { label: "Dalam proses", cls: "bg-warning/15 text-warning" };
  return { label: "Belum ditarik", cls: "bg-success/12 text-success" };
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
      <div className="space-y-1.5 sm:border-l sm:pl-4">
        <MoneyRow label="Subtotal produk" value={IDR(detail.subtotal)} muted />
        {detail.discount > 0 && <MoneyRow label="Diskon" value={`− ${IDR(detail.discount)}`} muted />}
        <MoneyRow label="Ongkos kirim" value={detail.shipping === 0 ? "Gratis" : IDR(detail.shipping)} muted />
        <Separator className="my-1.5" />
        <MoneyRow label="Total pesanan" value={IDR(detail.total)} strong />
        <div className="pt-1.5">
          <Button variant="outline" size="sm" nativeButton={false} render={<Link href={`/pesanan/${number ?? detail.number}`} />}>
            Buka pesanan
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
}: {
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
    <div className="mx-auto max-w-[1400px] space-y-5">
      <PageHeader
        title="Saldo (Riwayat)"
        desc="Riwayat saldo dan pencairan terdahulu. Pembayaran pesanan baru langsung masuk ke rekening atau akun penjual."
      />

      {/* SOM-6a (ADR 0023): platform ledger is read-only history; no new withdrawals are created. */}
      <Alert variant="info" role="note" data-saldo-readonly="" className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5 text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
          <p>
            <span className="font-medium text-foreground">Mode riwayat:</span> TokoΦ tidak lagi menahan dana hasil penjualan atau membuka penarikan saldo baru. Pembeli mentransfer langsung ke rekening bank Anda atau lewat akun pembayaran Anda sendiri.
          </p>
        </div>
        <Button size="sm" variant="outline" className="shrink-0" nativeButton={false} render={<Link href="/pengaturan?section=rekening" />}>
          Atur rekening penerima transfer
        </Button>
      </Alert>

      {/* ── Ringkasan riwayat ─────────────────────────────────────────────── */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="border-primary/30">
          <CardContent className="space-y-1 pt-5">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Wallet className="size-4 text-primary" /> Saldo tersedia (riwayat)
            </div>
            <div className="text-2xl font-semibold tabular-nums">{IDR(balance.available)}</div>
            <p className="text-xs text-muted-foreground">Catatan saldo platform terdahulu.</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-1 pt-5">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Clock className="size-4" /> Dana dalam proses
            </div>
            <div className="text-2xl font-semibold tabular-nums text-muted-foreground">{IDR(balance.pending)}</div>
            <p className="text-xs text-muted-foreground">
              Menunggu {counts.pending} pesanan selesai.{" "}
              <button
                type="button"
                className="font-medium text-primary hover:underline"
                onClick={() => filter({ tab: "proses" })}
              >
                Lihat rincian
              </button>
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-1 pt-5">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <ArrowDownToLine className="size-4" /> Sudah ditarik
            </div>
            <div className="text-2xl font-semibold tabular-nums">{IDR(balance.withdrawn)}</div>
            <p className="text-xs text-muted-foreground">Total pencairan historis.</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-1 pt-5">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Undo2 className="size-4" /> Ditarik kembali (retur)
            </div>
            <div className="text-2xl font-semibold tabular-nums">{IDR(balance.returned)}</div>
            <p className="text-xs text-muted-foreground">Paket yang kembali (historis).</p>
          </CardContent>
        </Card>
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
            <TabsTrigger value="mutasi">Mutasi ({counts.movements})</TabsTrigger>
            <TabsTrigger value="proses">Dana dalam proses ({counts.pending})</TabsTrigger>
            <TabsTrigger value="penarikan">Penarikan ({counts.payouts})</TabsTrigger>
            <TabsTrigger value="rekening">Rekening</TabsTrigger>
          </TabsList>
        </div>

        {/* Mutasi — the full book. */}
        <TabsContent value="mutasi">
          {movements && (
            <Card>
              <CardContent className="space-y-3 p-0">
                <div className="px-4 pt-4">
                  <SaldoFilters tab="mutasi" filters={filters} total={movements.total} />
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
                            <TableRow
                              className="cursor-pointer select-none hover:bg-muted/60"
                              onClick={() => setCollapsedDays((prev) => ({ ...prev, [day.key]: !prev[day.key] }))}
                            >
                              <TableCell colSpan={4} className="bg-muted/50 py-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="flex items-center gap-1.5 text-xs font-semibold">
                                    <ChevronDown className={`size-3.5 text-muted-foreground transition-transform ${collapsedDays[day.key] ? "-rotate-90" : ""}`} />
                                    <CalendarDays className="size-3.5 text-muted-foreground" /> {day.label}
                                    <span className="font-normal text-muted-foreground">· {day.rows.length} mutasi</span>
                                  </span>
                                  <span className={`text-xs font-medium tabular-nums ${day.net < 0 ? "text-destructive" : "text-success"}`}>
                                    {day.net < 0 ? "−" : "+"}{IDR(Math.abs(day.net))}
                                  </span>
                                </div>
                              </TableCell>
                            </TableRow>
                            {!collapsedDays[day.key] && day.rows.map((m) => {
                          const s = movementStatus(m);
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
                                  <span className="flex items-center font-medium">
                                    {KIND_LABEL[m.kind] ?? m.kind}
                                    {canExpand && (
                                      <ChevronDown className={`ml-1.5 inline size-3.5 text-muted-foreground transition-transform ${isOpen ? "rotate-180" : ""}`} />
                                    )}
                                  </span>
                                  {m.orderNumber && (
                                    <span className="block max-w-[11rem] truncate font-mono text-[11px] leading-4 text-muted-foreground" title={m.orderNumber}>{m.orderNumber}</span>
                                  )}
                                  <Badge variant="secondary" className={`mt-1 h-5 border-transparent px-1.5 text-[10px] sm:hidden ${s.cls}`}>
                                    {s.label}
                                  </Badge>
                                </TableCell>
                                <TableCell className="hidden sm:table-cell">
                                  <Badge variant="secondary" className={`h-5 border-transparent px-1.5 text-[10px] ${s.cls}`}>
                                    {s.label}
                                  </Badge>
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
                                  <TableCell colSpan={4} className="bg-muted/30 p-0">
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
                  <SaldoFilters tab="proses" filters={filters} total={pending.total} />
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
                                className="font-mono font-medium hover:underline"
                                onClick={() => openInvoice(p.orderId, p.number)}
                              >
                                {p.number}
                              </button>
                              {p.isCod && (
                                <Badge variant="secondary" className="ml-2 h-5 px-1.5 text-[10px]">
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
                                Rincian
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
                  <SaldoFilters tab="penarikan" filters={filters} total={payouts.total} />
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
                            <TableRow
                              className="cursor-pointer select-none hover:bg-muted/60"
                              onClick={() => setCollapsedDays((prev) => ({ ...prev, ["po-" + day.key]: !prev["po-" + day.key] }))}
                            >
                              <TableCell colSpan={5} className="bg-muted/50 py-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="flex items-center gap-1.5 text-xs font-semibold">
                                    <ChevronDown className={`size-3.5 text-muted-foreground transition-transform ${collapsedDays["po-" + day.key] ? "-rotate-90" : ""}`} />
                                    <CalendarDays className="size-3.5 text-muted-foreground" /> {day.label}
                                    <span className="font-normal text-muted-foreground">· {day.rows.length} penarikan</span>
                                  </span>
                                  <span className="text-xs font-medium tabular-nums">{IDR(Math.abs(day.net))}</span>
                                </div>
                              </TableCell>
                            </TableRow>
                            {!collapsedDays["po-" + day.key] && day.rows.map((p) => {
                          const s = PAYOUT_LABEL[p.status] ?? { label: p.status, cls: "" };
                          return (
                            <TableRow key={p.id}>
                              <TableCell className="py-3.5 text-muted-foreground">
                                <DateTimeCell value={p.requestedAt} />
                                <div className="mt-1 flex flex-col items-start gap-1 sm:hidden">
                                  <span className="text-xs text-foreground">{p.bankName} · <span className="tabular-nums">{p.bankAccount}</span></span>
                                  <Badge variant="secondary" className={`h-5 border-transparent px-1.5 text-[10px] ${s.cls}`}>{s.label}</Badge>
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
                                <Badge variant="secondary" className={`h-5 border-transparent px-1.5 text-[10px] ${s.cls}`}>
                                  {s.label}
                                </Badge>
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
          <Card>
            <CardHeader>
              <CardTitle>Rekening untuk menerima transfer pembeli</CardTitle>
              <CardDescription>Rekening ini ditampilkan ke pembeli saat memilih metode Transfer Bank di checkout.</CardDescription>
            </CardHeader>
            <CardContent className="grid max-w-xl gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="bank">Nama bank</Label>
                <Input
                  id="bank"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="BCA"
                  disabled={!canWrite}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rek">Nomor rekening</Label>
                <Input
                  id="rek"
                  inputMode="numeric"
                  value={bankAccount}
                  onChange={(e) => setBankAccount(e.target.value.replace(/\D/g, ""))}
                  className="tabular-nums"
                  disabled={!canWrite}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="an">Nama pemilik rekening</Label>
                <Input id="an" value={bankHolder} onChange={(e) => setBankHolder(e.target.value)} disabled={!canWrite} />
              </div>
              {canWrite && (
                <div className="flex justify-end">
                  <Button onClick={saveBank} disabled={busy}>
                    {busy && <Loader2 className="size-4 animate-spin" />} Simpan rekening
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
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
