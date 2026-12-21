"use client";

import { useActionTransition } from "@/components/admin/use-action-transition";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  Download, MoreHorizontal, Plus, Eye, XCircle, AlertTriangle, Handshake,
  CircleCheck, Columns3, List, PackageCheck, RotateCcw, Rows3, Table2, Truck, Wallet, type LucideIcon,
  ShoppingBag,
} from "lucide-react";

import { PageHeader } from "@tokophi/ui/admin/page-header";
import { EmptyState } from "@tokophi/ui/admin/empty-state";
import { OrderStatusBadge } from "@/components/admin/order-status";
import { useCan } from "@/components/admin/permissions";
import { ReturnSummary, type CourierReturnRow } from "@/components/admin/pesanan/return-summary";
import { OrderFilters, type OrderFiltersValue } from "@/components/admin/pesanan/order-filters";
import { OrderProductCell } from "@/components/admin/pesanan/order-product-cell";
import { MOVE_DONE, OrderBoard, OrderGroups, OrderPanel } from "@/components/admin/pesanan/order-board";
import { RowAction } from "@/components/admin/pesanan/order-row-action";
import type { BoardMove } from "@/components/admin/pesanan/order-moves";
import { setOrderStatus } from "@/lib/actions/orders";
import { orderStatusRefusalMessage } from "@/lib/order-status-refusal";
import { IDR, num, timeAgo } from "@tokophi/lib/format";
import { courierName } from "@tokophi/lib/couriers";
import { COMMISSION_STATE } from "@/lib/commission-state";
import { cn } from "@tokophi/ui/lib/utils";
import { exportCsv } from "@/lib/csv";
import {
  ORDER_TABS,
  PAYMENT_METHOD_LABEL,
  TAB_STATUSES,
  paymentMethodLabel,
  paymentState,
  type OrderBoardResult,
  type OrderBoardRow,
  type OrderListResult,
  type OrderListRow,
  type OrderTab,
  type OrderView,
} from "@/components/admin/pesanan/order-list-types";

import { Card } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Badge } from "@tokophi/ui/badge";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@tokophi/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@tokophi/ui/tabs";
import { TabStrip } from "@tokophi/ui/admin/tab-strip";
import { ViewSwitch } from "@tokophi/ui/admin/view-switch";
import { ConfirmDelete } from "@tokophi/ui/admin/confirm-delete";
import { ResponsiveTable, DataCard, DataRow } from "@tokophi/ui/admin/responsive-table";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@tokophi/ui/dropdown-menu";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@tokophi/ui/pagination";

const TAB_ICON: Record<OrderTab, LucideIcon> = {
  semua: List,
  belum_bayar: Wallet,
  perlu_dikirim: PackageCheck,
  dikirim: Truck,
  selesai: CircleCheck,
  pengembalian: RotateCcw,
};

const VIEW_META: Record<OrderView, { label: string; icon: LucideIcon }> = {
  tabel: { label: "Tabel", icon: Table2 },
  grup: { label: "Grup", icon: Rows3 },
  papan: { label: "Papan", icon: Columns3 },
};

export function PesananClient({
  list,
  view,
  board,
  tab,
  filters,
  returns,
  unattributedReturns,
}: {
  list: OrderListResult;
  /** `?view=`: the table (default), the same tab grouped by status, or a column per status. */
  view: OrderView;
  /** Rows per status for the Grup and Papan views; null on the table view, which does not read it. */
  board: OrderBoardResult | null;
  tab: OrderTab;
  filters: OrderFiltersValue;
  returns: CourierReturnRow[];
  /** Shipped orders with no courier — outside every row in `returns`; named, never dropped. */
  unattributedReturns: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useActionTransition();
  const canWrite = useCan("orders:write");

  const { rows, counts, total, page, pageCount, pageSize, couriers, methods } = list;

  // Every control writes the URL; the server re-runs the query. Nothing is filtered in the browser.
  function hrefFor(next: Record<string, string | number | undefined>) {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) {
      if (v === undefined || v === "" || v === 0) sp.delete(k);
      else sp.set(k, String(v));
    }
    if (!("page" in next)) sp.delete("page"); // any filter change resets to page 1
    const qs = sp.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  }
  function go(next: Record<string, string | number | undefined>) {
    const href = hrefFor(next);
    startTransition(() => router.push(href, { scroll: false }));
  }
  // Pagination controls carry a real href (focusable, Enter activates it — an href-less <a> is neither);
  // a plain left click stays a client-side push, a modified click opens the page natively.
  const pageLink = (target: number) => ({
    href: hrefFor({ page: target }),
    onClick: (e: React.MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      go({ page: target });
    },
  });

  // Report what the state machine DID. This row was rendered from a snapshot; the tracking poller or
  // the expiry cron can move the order to a terminal state in between, and the refusal is silent by
  // design (0 rows, no throw). A success toast over it is how a merchant learns the wrong thing.
  function advance(o: OrderBoardRow, to: BoardMove, label: string) {
    startTransition(async () => {
      const res = await setOrderStatus(o.id, to);
      if (res.applied) toast.success(`${o.id} — ${label}`);
      else toast.error(`${o.id} — ${orderStatusRefusalMessage(res.reason)}`);
      router.refresh(); // refresh either way: on a refusal this is what corrects the stale row
      setConfirm(null);
    });
  }

  // `batal` and `selesai` are TERMINAL (`applyOrderStatusChange`): batal restocks, fails the pending
  // payment and claws back the sale; selesai releases the money to Saldo (and books COD as collected).
  // Both ran on one click — "Selesaikan" even sits directly on the mobile card. They now ask first;
  // `diproses` stays one click because it is reversible in effect (nothing is paid out or undone).
  // `dikirim` asks too: from the board it is a hand edit with no courier booked (the order page calls
  // the same move "Tandai dikirim (manual)"), and the seller should know no resi comes with it.
  const [confirm, setConfirm] = useState<{ o: OrderBoardRow; to: "batal" | "selesai" | "dikirim" } | null>(null);
  const request = (o: OrderBoardRow, to: BoardMove, label: string) =>
    to === "diproses" ? advance(o, to, label) : setConfirm({ o, to });

  // ── Grup / Papan ───────────────────────────────────────────────────────────────────────────────
  // Only the statuses the active tab can hold; Grup also drops the empty ones (a column stays, so the
  // board keeps its shape while cards move through it).
  const boardGroups = (board?.groups ?? []).filter((g) => TAB_STATUSES[tab].includes(g.status));
  const boardTotal = boardGroups.reduce((s, g) => s + g.count, 0);
  const filtered = Boolean(filters.q || filters.courier || filters.method);

  // The open item lives in the URL (`?buka=INV-…`) so a reload reopens it and Back closes it. It is
  // written with the History API, which Next syncs into `useSearchParams` without a server round trip:
  // opening a panel must not re-run the list queries.
  const openNumber = view === "tabel" ? null : params.get("buka");
  const openOrder = openNumber ? (boardGroups.flatMap((g) => g.rows).find((o) => o.number === openNumber) ?? null) : null;
  const openedHere = useRef(false);
  function openItem(o: OrderBoardRow) {
    openedHere.current = true;
    window.history.pushState(null, "", hrefFor({ buka: o.number }));
  }
  function closeItem() {
    // Opened by a click here: Back is the inverse and leaves no duplicate entry. Opened by a link or a
    // reload: there is nothing of ours to go back to, so the parameter is dropped in place.
    if (openedHere.current) {
      openedHere.current = false;
      window.history.back();
    } else {
      window.history.replaceState(null, "", hrefFor({ buka: undefined }));
    }
  }
  const viewOptions = (Object.keys(VIEW_META) as OrderView[]).map((key) => ({
    key,
    ...VIEW_META[key],
    href: hrefFor({ view: key === "tabel" ? undefined : key, buka: undefined }),
  }));

  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, total);

  return (
    <div className="space-y-5">
      <ConfirmDelete
        open={confirm !== null}
        onOpenChange={(open) => { if (!open) setConfirm(null); }}
        title={
          confirm?.to === "selesai" ? `Selesaikan ${confirm.o.id}?`
            : confirm?.to === "dikirim" ? `Tandai ${confirm.o.id} dikirim?`
            : `Batalkan ${confirm?.o.id ?? "pesanan"}?`
        }
        description={
          confirm?.to === "selesai"
            ? "Tandai selesai hanya kalau paket sudah diterima pembeli. Status ini tidak bisa dikembalikan (selain lewat retur)."
            : confirm?.to === "dikirim"
              ? "Status diubah tanpa booking kurir dan tanpa nomor resi. Untuk booking pengiriman, buka halaman pesanan dan gunakan Cek Ongkir."
              : cancelCopy(confirm?.o)
        }
        confirmLabel={confirm?.to === "selesai" ? "Ya, selesaikan" : confirm?.to === "dikirim" ? "Ya, tandai dikirim" : "Ya, batalkan pesanan"}
        onConfirm={() => confirm && advance(confirm.o, confirm.to, MOVE_DONE[confirm.to])}
        pending={pending}
      />
      <PageHeader icon={ShoppingBag} title="Pesanan Saya">
        <ViewSwitch options={viewOptions} current={view} LinkComponent={Link} />
        {canWrite && (
          <Button nativeButton={false} className="gap-2" render={<Link href="/pesanan/baru" />}>
            <Plus className="size-4" aria-hidden /> Buat pesanan
          </Button>
        )}
        {view === "tabel" && <Button
          variant="secondary"
          className="gap-2"
          onClick={() =>
            exportCsv(
              "pesanan",
              rows.map((o) => ({
                No: o.id,
                Pembeli: o.buyer,
                Produk: o.lines.map((l) => `${l.title}${l.variant ? ` (${l.variant})` : ""} x${l.qty}`).join(" | "),
                Total: o.total,
                "Hak Seller": o.sellerEntitlement,
                "Diskon Barang": o.goodsDiscount,
                "Diskon Ongkir": o.shippingDiscount,
                "Sumber Alokasi": o.allocationLegacy ? "Legacy — belum dialokasikan" : "Snapshot checkout",
                Metode: o.paymentMethod ? (PAYMENT_METHOD_LABEL[o.paymentMethod] ?? o.paymentMethod) : "",
                Status: o.status,
                "Jasa Kirim": o.courier ?? "",
                Resi: o.awb ?? "",
              })),
            )
          }
        >
          {/* exports what is on screen — the rest of the list lives on the server, and pretending
              otherwise would hand the merchant a file that does not match what they were looking at */}
          <Download className="size-4" aria-hidden /> Ekspor halaman
        </Button>}
      </PageHeader>

      {/* Status tabs. Counts are count(*) group by, computed on the server against the SAME filters
          as the table below — so a badge can never promise rows the table does not have. */}
      <Tabs value={tab} onValueChange={(v) => go({ tab: v === "semua" ? undefined : (v as string), buka: undefined })}>
        {/* Was `h-9 flex-wrap`: the height was pinned to ONE row while six counted labels took three
            on a phone, so rows 2-3 rendered on top of the toolbar below. Scrolls now — see TabStrip. */}
        <TabStrip>
          <TabsList className="w-max">
            {ORDER_TABS.map((t) => (
              <TabsTrigger key={t.value} value={t.value} className="gap-1.5 px-2.5">
                <TabIcon tab={t.value} />
                {t.label}
                <span className="rounded-full bg-muted-foreground/15 px-1.5 py-px text-xs font-medium tabular-nums text-muted-foreground group-data-[variant=default]/tabs-list:data-active:bg-primary/15 group-data-[variant=default]/tabs-list:data-active:text-primary">
                  {num(counts[t.value])}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
        </TabStrip>
      </Tabs>

      <Card className="gap-0 overflow-hidden p-0">
        <OrderFilters
          value={filters}
          couriers={couriers}
          methods={methods}
          pending={pending}
          onApply={(next) => {
            const m = { ...filters, ...next }; // merge — a courier click must not clear the search
            go({ field: m.field === "no" ? undefined : m.field, q: m.q, kurir: m.courier, bayar: m.method });
          }}
          onReset={() => go({ field: undefined, q: undefined, kurir: undefined, bayar: undefined })}
        />

        {view === "tabel" && <>
        <div data-pending={pending ? "" : undefined} className="transition-opacity data-pending:opacity-60">
          <ResponsiveTable
            table={
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4 xl:w-[32%]">Pesanan</TableHead>
                  <TableHead>Pembeli</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden xl:table-cell">Pengiriman</TableHead>
                  <TableHead className="pr-4 text-right"><span className="sr-only">Aksi</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={6} className="whitespace-normal">
                      <OrderEmptyState tab={tab} hasOrders={counts.semua > 0} filtered={Boolean(filters.q || filters.courier || filters.method)} />
                    </TableCell>
                  </TableRow>
                )}
                {rows.map((o) => (
                  <TableRow key={o.id} className="align-top">
                    <TableCell className="py-3 pl-4">
                      <div className="mb-1.5 flex items-center gap-2 text-xs text-muted-foreground">
                        <Link href={`/pesanan/${o.number}`} className="font-mono font-medium text-foreground hover:underline">
                          {o.id}
                        </Link>
                        <span aria-hidden>·</span>
                        <span className="tabular-nums">{timeAgo(o.minutesAgo)}</span>
                      </div>
                      <OrderProductCell lines={o.lines} lineCount={o.lineCount} href={`/pesanan/${o.number}`} />
                    </TableCell>

                    <TableCell className="py-3">
                      <div className="leading-tight">
                        <div className="text-sm font-medium">{o.buyer}</div>
                        <div className="text-xs text-muted-foreground">{o.city || "—"}</div>
                      </div>
                    </TableCell>

                    {/* Total + HOW it is paid: the method decides the next step (COD ships now,
                        transfer waits), so it sits under the amount it qualifies. */}
                    <TableCell className="py-3 text-right">
                      <div className="text-sm font-semibold tabular-nums">{IDR(o.total)}</div>
                      <div className="text-xs text-muted-foreground">{methodLabel(o)}</div>
                    </TableCell>

                    {/* Two axes, two badges, one cell: is it paid, and where is it in the flow. */}
                    <TableCell className="py-3">
                      <div className="flex flex-col items-start gap-1">
                        <OrderStatusBadge status={o.status} />
                        <PaymentBadge o={o} />
                        {/* Below xl the Pengiriman column is hidden (the table overflowed 768–1279),
                            so the shipping state rides under the two badges instead. */}
                        <div className="mt-0.5 xl:hidden">
                          <ShippingCell o={o} />
                        </div>
                      </div>
                    </TableCell>

                    <TableCell className="hidden py-3 xl:table-cell">
                      <ShippingCell o={o} />
                    </TableCell>

                    <TableCell className="py-3 pr-4">
                      <div className="flex items-center justify-end gap-1">
                        <RowAction o={o} canWrite={canWrite} pending={pending} onAdvance={request} />
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button variant="ghost" size="icon-sm" aria-label={`Aksi ${o.id}`}>
                                <MoreHorizontal className="size-4" aria-hidden />
                              </Button>
                            }
                          />
                          <DropdownMenuContent align="end" className="w-44">
                            <DropdownMenuItem render={<Link href={`/pesanan/${o.number}`} />}>
                              <Eye className="size-4" /> Lihat detail
                            </DropdownMenuItem>
                            {canWrite && o.status !== "batal" && o.status !== "selesai" && o.status !== "retur" && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  variant="destructive"
                                  disabled={pending}
                                  onClick={() => setConfirm({ o, to: "batal" })}
                                >
                                  <XCircle className="size-4" /> Batalkan
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            }
            cards={
              rows.length === 0 ? (
                <OrderEmptyState tab={tab} hasOrders={counts.semua > 0} filtered={Boolean(filters.q || filters.courier || filters.method)} />
              ) : (
                rows.map((o) => (
                  <DataCard
                    key={o.id}
                    href={`/pesanan/${o.number}`}
                    title={
                      <span className="flex min-h-11 flex-col justify-center gap-0.5">
                        <span className="font-mono text-sm font-medium">{o.id}</span>
                        <span className="text-xs tabular-nums text-muted-foreground">{timeAgo(o.minutesAgo)}</span>
                      </span>
                    }
                    actions={<RowAction o={o} canWrite={canWrite} pending={pending} onAdvance={request} className="h-11 px-4" />}
                    media={<OrderProductCell lines={o.lines} lineCount={o.lineCount} />}
                  >
                    <DataRow label="Pembeli">
                      {o.buyer}
                      {o.city ? <span className="text-muted-foreground"> · {o.city}</span> : null}
                    </DataRow>
                    <DataRow label="Total" strong>
                      {IDR(o.total)} <span className="font-normal text-muted-foreground">· {methodLabel(o)}</span>
                    </DataRow>
                    <DataRow label="Status">
                      <span className="inline-flex flex-wrap justify-end gap-1">
                        <OrderStatusBadge status={o.status} />
                        <PaymentBadge o={o} />
                      </span>
                    </DataRow>
                    <DataRow label="Pengiriman"><ShippingCell o={o} align="end" /></DataRow>
                  </DataCard>
                ))
              )
            }
          />
        </div>

        {/* footer */}
        <div className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            Menampilkan{" "}
            <span className="font-medium tabular-nums text-foreground">
              {num(rangeStart)}–{num(rangeEnd)}
            </span>{" "}
            dari <span className="font-medium tabular-nums text-foreground">{num(total)}</span> pesanan
          </p>
          <Pagination className="mx-0 w-auto justify-end">
            <PaginationContent>
              <PaginationItem>
                <PaginationPrevious
                  text="Sebelumnya"
                  aria-disabled={page === 1}
                  className={page === 1 ? "pointer-events-none opacity-50" : undefined}
                  {...(page === 1 ? {} : pageLink(page - 1))}
                />
              </PaginationItem>
              {Array.from({ length: pageCount }, (_, i) => i + 1)
                .filter((p) => p === 1 || p === pageCount || Math.abs(p - page) <= 1)
                .map((p, idx, arr) => (
                  <PaginationItem key={p}>
                    {idx > 0 && arr[idx - 1] !== p - 1 && <span className="px-1 text-muted-foreground">…</span>}
                    <PaginationLink isActive={p === page} {...pageLink(p)}>
                      {p}
                    </PaginationLink>
                  </PaginationItem>
                ))}
              <PaginationItem>
                <PaginationNext
                  text="Berikutnya"
                  aria-disabled={page === pageCount}
                  className={page === pageCount ? "pointer-events-none opacity-50" : undefined}
                  {...(page === pageCount ? {} : pageLink(page + 1))}
                />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
        </div>
        </>}
      </Card>

      {view !== "tabel" && board && (
        <div data-pending={pending ? "" : undefined} className="transition-opacity data-pending:opacity-60">
          {boardTotal === 0 ? (
            <Card><OrderEmptyState tab={tab} hasOrders={counts.semua > 0} filtered={filtered} /></Card>
          ) : view === "grup" ? (
            <OrderGroups groups={boardGroups.filter((g) => g.count > 0)} perStatus={board.perStatus} canWrite={canWrite} pending={pending} onOpen={openItem} onMove={request} tableHref={hrefFor({ view: undefined, buka: undefined })} />
          ) : (
            <OrderBoard groups={boardGroups} perStatus={board.perStatus} canWrite={canWrite} pending={pending} onOpen={openItem} onMove={request} tableHref={hrefFor({ view: undefined, buka: undefined })} />
          )}
          <OrderPanel order={openOrder} onClose={closeItem} canWrite={canWrite} pending={pending} onMove={request} />
        </div>
      )}

      {/* Retur — real numbers from the orders that actually shipped (lib/data/returns.ts).
          Shown on the tab where it is the question being asked. */}
      {tab === "pengembalian" && <ReturnSummary rows={returns} unattributed={unattributedReturns} />}
    </div>
  );
}

const methodLabel = paymentMethodLabel;

function TabIcon({ tab }: { tab: OrderTab }) {
  const Icon = TAB_ICON[tab];
  return <Icon aria-hidden className="size-4" />;
}

// Courier by its NAME ("Shopee Express (SPX)"), not the stored code ("spx"); resi under it.
function ShippingCell({ o, align = "start" }: { o: OrderListRow; align?: "start" | "end" }) {
  return (
    <div className={cn("flex flex-col gap-1 leading-tight", align === "end" ? "items-end" : "items-start")}>
      {o.courier ? (
        <>
          <span className="text-sm">{courierName(o.courier)}</span>
          {o.awb ? <span className="font-mono text-xs text-muted-foreground">{o.awb}</span> : <span className="text-xs text-muted-foreground">Belum ada resi</span>}
        </>
      ) : (
        <span className="text-sm text-muted-foreground">Belum diatur</span>
      )}
      <ProblemBadge o={o} />
      <AffiliateBadge o={o} />
    </div>
  );
}

// A cancelled order that was never paid has nothing left to collect: a yellow "Belum dibayar" beside
// "Batal" read as a task. Paid-then-cancelled keeps its badge (a refund question may follow).
function PaymentBadge({ o }: { o: OrderListRow }) {
  const p = paymentState(o);
  if (!p) return null;
  return <Badge variant={p.paid ? "success" : "warning"}>{p.label}</Badge>;
}

// "Kurir melaporkan kendala" — the tracking poller's `problem` outcome, made visible.
//
// It sits in the Jasa Kirim column rather than the Status column because it is NOT a status: the
// order is still `dikirim` and that badge stays correct. This is a fact about the PARCEL.
//
// The poller clears the flag as soon as the courier reports movement again, so a badge on screen
// means the parcel is stuck NOW — which is the only reason it earns a red. The full reason and the
// "sejak" date are on the order detail; here it is one glanceable word so a seller scanning the list
// can find the rows that need a phone call. `title` carries the note for a hover without spending a
// second line on every row.
function ProblemBadge({ o }: { o: OrderListRow }) {
  if (!o.problem) return null;
  return (
    <Badge
      variant="destructive"
      title={o.problemNote ?? "Kurir melaporkan kendala pengiriman."}
    >
      <AlertTriangle className="size-3" /> Kendala
    </Badge>
  );
}

// Who brought this order, and what it costs the seller. The commission is the SELLER's own to pay
// (v1: outside TokoΦ) — it is not taken from the order or the balance, so this is a note, not a deduction.
function AffiliateBadge({ o }: { o: OrderListRow }) {
  const a = o.affiliate;
  if (!a) return null;
  const st = COMMISSION_STATE[a.state];
  return (
    <Badge
      variant="secondary"
      className={`border-0 font-medium ${st.className}`}
      title={`Affiliate ${a.name} (${a.code}) — komisi ${IDR(a.commissionIdr)}, ${st.label.toLowerCase()}. Dibayar seller langsung; tidak memotong saldo.`}
    >
      <Handshake className="size-3" /> {a.code} · {IDR(a.commissionIdr)}
    </Badge>
  );
}

// What `applyOrderStatusChange(…, "batal")` does to THIS order, read off `lib/order-status.ts`:
// restock, a still-unpaid bill fails, a payment already received (non-COD) becomes a refund row owed
// to the buyer, and a booked shipment is NOT cancelled with it.
function cancelCopy(o: OrderBoardRow | undefined): string {
  if (!o) return "";
  const parts = ["Pesanan dibatalkan dan stok dikembalikan."];
  parts.push(o.paid && o.paymentMethod !== "cod" ? "Pembeli sudah membayar — dananya dicatat untuk dikembalikan ke pembeli." : "Tagihan yang belum dibayar ditutup.");
  if (o.courier || o.awb) parts.push("Pengiriman yang sudah dibooking TIDAK ikut dibatalkan — batalkan dulu dari halaman detail pesanan.");
  parts.push("Status ini tidak bisa dikembalikan.");
  return parts.join(" ");
}

function OrderEmptyState({ tab, hasOrders, filtered }: { tab: OrderTab; hasOrders: boolean; filtered: boolean }) {
  if (filtered) return <EmptyState kind="filter" title="Tidak ada pesanan yang cocok" desc="Ubah pencarian atau filter untuk melihat hasil lain." />;
  if (!hasOrders) return <EmptyState kind="kosong" icon={ShoppingBag} title="Belum ada pesanan" desc="Pesanan dari toko Anda akan muncul di sini." />;
  return <EmptyState kind="filter" title={tab === "belum_bayar" ? "Tidak ada pesanan menunggu pembayaran" : "Tidak ada pesanan di tab ini"} />;
}
