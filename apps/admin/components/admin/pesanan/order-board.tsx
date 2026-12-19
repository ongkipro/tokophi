"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, ArrowRightLeft, ChevronRight, Eye, XCircle } from "lucide-react";

import { BoardColumns } from "@tokophi/ui/admin/board-columns";
import { BoardGroup } from "@tokophi/ui/admin/board-group";
import { ItemPanel } from "@tokophi/ui/admin/item-panel";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import { Button } from "@tokophi/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@tokophi/ui/dropdown-menu";
import { courierName } from "@tokophi/lib/couriers";
import { IDR, num, timeAgo } from "@tokophi/lib/format";

import { ORDER_STATUS_META, OrderStatusBadge } from "@/components/admin/order-status";
import { ProductThumb } from "@/components/admin/product-thumb";
import {
  paymentMethodLabel,
  paymentState,
  type OrderBoardGroup,
  type OrderBoardRow,
} from "@/components/admin/pesanan/order-list-types";
import { boardMovesFor, type BoardMove } from "@/components/admin/pesanan/order-moves";
import { RowAction, type AdvanceFn } from "@/components/admin/pesanan/order-row-action";

/** The past-tense word the toast uses after each move, as the table's own buttons say it. */
export const MOVE_DONE: Record<BoardMove, string> = {
  diproses: "diproses",
  dikirim: "ditandai dikirim",
  selesai: "diselesaikan",
  batal: "dibatalkan",
};

type Shared = {
  groups: OrderBoardGroup[];
  perStatus: number;
  canWrite: boolean;
  pending: boolean;
  onOpen: (o: OrderBoardRow) => void;
  onMove: AdvanceFn;
  /** The same tab and filters as a table: where the rows past the cap are. */
  tableHref: string;
};

const FOCUS = "focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";

/** Paid or not, as glyph + word. Nothing at all for a cancelled order that was never paid. */
function PaymentCell({ o, className }: { o: OrderBoardRow; className?: string }) {
  const p = paymentState(o);
  if (!p) return null;
  return <StatusCell tone={p.paid ? "good" : "warn"} weight="soft" className={className}>{p.label}</StatusCell>;
}

const itemSummary = (o: OrderBoardRow) => {
  const first = o.lines[0];
  if (!first) return "Tidak ada item";
  const more = o.lineCount - 1;
  return `${first.title} x${first.qty}${more > 0 ? ` · +${more} produk lain` : ""}`;
};

/** "20 terbaru dari 312" — said whenever a group holds more orders than it lists. */
function Capped({ g, tableHref }: { g: OrderBoardGroup; tableHref: string }) {
  if (g.count <= g.rows.length) return null;
  return (
    <p className="px-3 py-2 text-sm text-muted-foreground tabular-nums">
      {num(g.rows.length)} terbaru dari {num(g.count)}.{" "}
      <Link href={tableHref} className={`rounded-sm font-medium text-foreground underline-offset-4 hover:underline ${FOCUS}`}>
        Lihat semuanya di tampilan Tabel
      </Link>
    </p>
  );
}

// ── Grup ─────────────────────────────────────────────────────────────────────────────────────────

export function OrderGroups({ groups, onOpen, tableHref }: Shared) {
  return (
    <div className="flex flex-col gap-3" data-order-groups>
      {groups.map((g) => {
        const meta = ORDER_STATUS_META[g.status];
        return (
          <BoardGroup key={g.status} tone={meta.tone} title={meta.label} count={g.count} summary={IDR(g.total)}>
            <ul className="flex flex-col gap-0.5 pr-1">
              {g.rows.map((o) => (
                <li key={o.number}>
                  <button
                    type="button"
                    onClick={() => onOpen(o)}
                    aria-label={`Buka ringkasan ${o.id}`}
                    className={`group/row flex min-h-14 w-full items-center gap-3 rounded-md px-3 py-2 text-left transition-colors hover:bg-muted/60 ${FOCUS}`}
                  >
                    <span className="w-32 shrink-0 max-sm:hidden">
                      <span className="block truncate font-mono text-sm font-medium">{o.id}</span>
                      <span className="block text-xs text-muted-foreground tabular-nums">{timeAgo(o.minutesAgo)}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{o.buyer}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        <span className="font-mono sm:hidden">{o.id} · </span>
                        {itemSummary(o)}
                      </span>
                    </span>
                    <span className="w-36 shrink-0 max-md:hidden"><PaymentCell o={o} /></span>
                    <span className="shrink-0 text-right">
                      <span className="block text-sm font-semibold tabular-nums">{IDR(o.total)}</span>
                      <span className="block text-xs text-muted-foreground md:hidden">{paymentState(o)?.label ?? paymentMethodLabel(o)}</span>
                      <span className="block text-xs text-muted-foreground max-md:hidden">{paymentMethodLabel(o)}</span>
                    </span>
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover/row:translate-x-0.5" />
                  </button>
                </li>
              ))}
            </ul>
            <Capped g={g} tableHref={tableHref} />
          </BoardGroup>
        );
      })}
    </div>
  );
}

// ── Papan ────────────────────────────────────────────────────────────────────────────────────────

function MoveMenu({ o, pending, onMove }: { o: OrderBoardRow; pending: boolean; onMove: AdvanceFn }) {
  const moves = boardMovesFor(o);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon-sm" className="max-sm:size-11" aria-label={`Pindahkan ${o.id}`}>
            <ArrowRightLeft className="size-4" aria-hidden />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel>Pindahkan ke</DropdownMenuLabel>
        {moves.filter((to) => to !== "batal").map((to) => {
          const Icon = ORDER_STATUS_META[to].icon;
          return (
            <DropdownMenuItem key={to} disabled={pending} onClick={() => onMove(o, to, MOVE_DONE[to])}>
              <Icon className="size-4" aria-hidden /> {ORDER_STATUS_META[to].label}
            </DropdownMenuItem>
          );
        })}
        {moves.includes("batal") && (
          <DropdownMenuItem variant="destructive" disabled={pending} onClick={() => onMove(o, "batal", MOVE_DONE.batal)}>
            <XCircle className="size-4" aria-hidden /> {ORDER_STATUS_META.batal.label}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem render={<Link href={`/pesanan/${o.number}`} />}>
          <Eye className="size-4" aria-hidden /> Lihat detail
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function OrderCard({ o, canWrite, pending, onOpen, onMove }: { o: OrderBoardRow } & Pick<Shared, "canWrite" | "pending" | "onOpen" | "onMove">) {
  const movable = canWrite && boardMovesFor(o).length > 0;
  return (
    <article data-order-card={o.number} className="relative flex flex-col gap-2 rounded-lg bg-card p-3 transition-shadow hover:shadow-sm">
      <div className="flex min-h-8 items-start justify-between gap-2">
        {/* The stretched button makes the whole card the target; the menu sits above it. */}
        <button
          type="button"
          onClick={() => onOpen(o)}
          aria-label={`Buka ringkasan ${o.id}`}
          className={`min-w-0 rounded-lg text-left after:absolute after:inset-0 after:rounded-lg ${FOCUS} focus-visible:after:ring-[3px] focus-visible:after:ring-ring/50`}
        >
          <span className="block truncate font-mono text-sm font-medium">{o.id}</span>
          <span className="block text-xs text-muted-foreground tabular-nums">{timeAgo(o.minutesAgo)}</span>
        </button>
        {movable && <span className="relative z-10 -mt-1 -mr-1 shrink-0"><MoveMenu o={o} pending={pending} onMove={onMove} /></span>}
      </div>
      <div className="min-w-0">
        <div className="truncate text-sm font-medium">{o.buyer}</div>
        <div className="truncate text-xs text-muted-foreground">{itemSummary(o)}</div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <PaymentCell o={o} />
        <span className="ml-auto text-sm font-semibold tabular-nums">{IDR(o.total)}</span>
      </div>
      {o.problem && (
        <StatusCell tone="bad" weight="soft" icon={AlertTriangle}>Kendala pengiriman</StatusCell>
      )}
    </article>
  );
}

export function OrderBoard({ groups, canWrite, pending, onOpen, onMove, tableHref }: Shared) {
  return (
    <BoardColumns
      emptyLabel="Tidak ada pesanan"
      columns={groups.map((g) => {
        const meta = ORDER_STATUS_META[g.status];
        return {
          key: g.status,
          title: meta.label,
          tone: meta.tone,
          count: g.count,
          summary: IDR(g.total),
          children: (
            <>
              {g.rows.map((o) => <OrderCard key={o.number} o={o} canWrite={canWrite} pending={pending} onOpen={onOpen} onMove={onMove} />)}
              <Capped g={g} tableHref={tableHref} />
            </>
          ),
        };
      })}
    />
  );
}

// ── Item panel ───────────────────────────────────────────────────────────────────────────────────

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-muted/50 px-3 py-2.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 min-w-0 text-sm">{children}</dd>
    </div>
  );
}

export function OrderPanel({
  order,
  onClose,
  canWrite,
  pending,
  onMove,
}: {
  /** The open order, or null. The panel keeps showing the last one while it slides shut. */
  order: OrderBoardRow | null;
  onClose: () => void;
} & Pick<Shared, "canWrite" | "pending" | "onMove">) {
  // Adjusting state during render: remember the last open order so the closing animation has content.
  const [shown, setShown] = useState(order);
  if (order && order !== shown) setShown(order);
  const o = order ?? shown;
  if (!o) return null;
  const more = o.lineCount - o.lines.length;
  return (
    <ItemPanel
      open={order !== null}
      onOpenChange={(open) => { if (!open) onClose(); }}
      title={`Pesanan ${o.id}`}
      description={<span className="tabular-nums">{timeAgo(o.minutesAgo)}</span>}
      footer={
        <>
          {canWrite && boardMovesFor(o).includes("batal") && (
            <Button variant="ghost" className="mr-auto gap-1.5 text-destructive hover:text-destructive max-sm:h-11" disabled={pending} onClick={() => onMove(o, "batal", MOVE_DONE.batal)}>
              <XCircle className="size-4" aria-hidden /> Batalkan
            </Button>
          )}
          <RowAction o={o} canWrite={canWrite} pending={pending} onAdvance={onMove} className="h-9 px-3 max-sm:h-11" />
          <Button variant="secondary" className="gap-1.5 max-sm:h-11" nativeButton={false} render={<Link href={`/pesanan/${o.number}`} />}>
            Halaman pesanan <ArrowRight className="size-4" aria-hidden />
          </Button>
        </>
      }
    >
      <dl className="flex flex-col gap-2" data-order-panel={o.number}>
        <Fact label="Status">
          <span className="flex flex-wrap gap-1.5">
            <OrderStatusBadge status={o.status} />
            <PaymentCell o={o} />
          </span>
        </Fact>
        <Fact label="Pembeli">
          <span className="block font-medium">{o.buyer}</span>
          <span className="block text-muted-foreground">{o.city || "—"}</span>
        </Fact>
        <Fact label={`Produk · ${num(o.totalQty)} barang`}>
          {o.lines.length === 0 ? (
            <span className="text-muted-foreground">Tidak ada item</span>
          ) : (
            <ul className="flex flex-col gap-2">
              {o.lines.map((l, i) => (
                <li key={i} className="flex items-center gap-2.5">
                  <ProductThumb src={l.image ?? undefined} emoji={l.emoji ?? undefined} alt={l.title} className="size-10" emojiClassName="text-lg" />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 break-words font-medium">{l.title}</span>
                    <span className="block text-xs text-muted-foreground tabular-nums">{[l.variant, `x${l.qty}`].filter(Boolean).join(" · ")}</span>
                  </span>
                </li>
              ))}
              {more > 0 && <li className="text-xs text-muted-foreground tabular-nums">+{num(more)} produk lain di halaman pesanan</li>}
            </ul>
          )}
        </Fact>
        <Fact label="Total">
          <span className="block text-base font-semibold tabular-nums">{IDR(o.total)}</span>
          <span className="block text-muted-foreground">{paymentMethodLabel(o)}</span>
        </Fact>
        <Fact label="Pengiriman">
          {o.courier ? (
            <>
              <span className="block font-medium">{courierName(o.courier)}</span>
              {o.awb ? <span className="block font-mono text-xs text-muted-foreground">{o.awb}</span> : <span className="block text-muted-foreground">Belum ada resi</span>}
            </>
          ) : (
            <span className="text-muted-foreground">Belum diatur</span>
          )}
          {o.problem && (
            <span className="mt-2 flex flex-col gap-1">
              <StatusCell tone="bad" weight="soft" icon={AlertTriangle}>Kendala pengiriman</StatusCell>
              <span className="text-xs text-muted-foreground">{o.problemNote ?? "Kurir melaporkan kendala pengiriman."}</span>
            </span>
          )}
        </Fact>
      </dl>
    </ItemPanel>
  );
}
