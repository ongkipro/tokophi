"use client";

import { refusalOr } from "@/lib/gate-error";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Plus,
  Copy,
  Check,
  Percent,
  Tag,
  Truck,
  MoreHorizontal,
  Pencil,
  CirclePause,
  Trash2,
  Ticket,
  List,
  Rows3,
  Table2,
  type LucideIcon,
  TicketPercent,
} from "lucide-react";

import { PageHeader } from "@tokophi/ui/admin/page-header";
import { IDR, num } from "@tokophi/lib/format";
import { useCan } from "@/components/admin/permissions";
import { toast } from "sonner";
import { deleteDiscount } from "@/lib/actions/discounts";
import { ConfirmDelete } from "@tokophi/ui/admin/confirm-delete";
import { type Discount, type DiscountType } from "@/lib/types/domain";

import { Card, CardContent } from "@tokophi/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@tokophi/ui/table";
import { Button } from "@tokophi/ui/button";
import { KpiTile } from "@tokophi/ui/admin/kpi-tile";
import { BoardGroup } from "@tokophi/ui/admin/board-group";
import { TabStrip } from "@tokophi/ui/admin/tab-strip";
import { ViewSwitch } from "@tokophi/ui/admin/view-switch";
import {
  DISCOUNT_STATUS_META,
  DISCOUNT_STATUS_ORDER,
  DiscountStatusCell,
} from "@/components/admin/diskon/discount-status";
import { Progress } from "@tokophi/ui/progress";
import { FreeShipCard } from "@/components/admin/diskon/free-ship-card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@tokophi/ui/tabs";
import { ResponsiveTable, DataCard, DataRow } from "@tokophi/ui/admin/responsive-table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@tokophi/ui/dropdown-menu";

// ---- presentation helpers ----
type StatusKey = Discount["status"];

const TYPE_META: Record<DiscountType, { label: string; icon: React.ElementType }> = {
  persen: { label: "Persentase", icon: Percent },
  nominal: { label: "Potongan", icon: Tag },
  ongkir: { label: "Gratis Ongkir", icon: Truck },
};

type ViewKey = "tabel" | "grup";
const VIEW_META: Record<ViewKey, { label: string; icon: LucideIcon }> = {
  tabel: { label: "Tabel", icon: Table2 },
  grup: { label: "Grup", icon: Rows3 },
};

function discountValueLabel(d: Discount): string {
  if (d.type === "persen") return `${d.value}%`;
  if (d.type === "nominal") return IDR(d.value);
  return "Gratis Ongkir";
}

// `limit` 0 is `usage_limit IS NULL` (no cap), not a cap of zero: "12 / 0" read as over-used.
const usageText = (d: Pick<Discount, "used" | "limit">) =>
  d.limit > 0 ? `${num(d.used)} / ${num(d.limit)}` : `${num(d.used)} · tanpa batas`;

function endsLabel(days: number | null): { text: string; muted: boolean } {
  // `null` = `ends_at IS NULL` = no end date at all. It is NOT `0`, which means "ends today" — the
  // two used to collapse, so a voucher that never expires was announced as expiring within the hour.
  if (days === null) return { text: "Tanpa batas waktu", muted: true };
  if (days > 0) return { text: `${days} hari lagi`, muted: false };
  if (days === 0) return { text: "Berakhir hari ini", muted: false };
  return { text: "Berakhir", muted: true };
}

// `estimateSaving()` is GONE. Its own comment said "Fabricated": it multiplied `used_count` by a
// hardcoded AVG_ORDER = 200.000 and rendered ≈Rp90,3jt for a store whose real `sum(discount_idr)` is
// **0**, over 0 discounted orders. The number now comes from the orders table (`getDiscountSavings`).

// Every state the server can derive has a tab. "Kuota habis" and "Nonaktif" had none, so a voucher
// the seller switched off was reachable only by scrolling "Semua".
const FILTERS: { key: "semua" | StatusKey; label: string; icon: LucideIcon }[] = [
  { key: "semua", label: "Semua", icon: List },
  ...DISCOUNT_STATUS_ORDER.map((k) => ({ key: k, label: DISCOUNT_STATUS_META[k].label, icon: DISCOUNT_STATUS_META[k].icon })),
];

// ---- small components ----
function CopyButton({ code }: { code: string }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={`Salin kode ${code}`}
      className="min-h-11 min-w-11 text-muted-foreground hover:text-foreground md:min-h-0 md:min-w-0"
      onClick={(e) => {
        e.stopPropagation();
        try {
          navigator.clipboard?.writeText(code);
        } catch {
          /* noop */
        }
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }}
    >
      {copied ? <Check className="text-success" /> : <Copy />}
    </Button>
  );
}

// The type is a property of the voucher, not a state: glyph + word in body text, no cell.
function TypeBadge({ type }: { type: DiscountType }) {
  const meta = TYPE_META[type];
  const Icon = meta.icon;
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
      <Icon aria-hidden className="size-4 shrink-0" />
      {meta.label}
    </span>
  );
}

const StatusBadge = ({ status }: { status: StatusKey }) => <DiscountStatusCell status={status} />;

function UsageCell({ used, limit }: { used: number; limit: number }) {
  const value = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <div className="flex w-40 flex-col gap-1.5">
      {limit > 0 && <Progress value={value} className="w-full" />}
      <span className="text-xs text-muted-foreground tabular-nums">{usageText({ used, limit })}</span>
    </div>
  );
}

function RowActions({ id }: { id: string }) {
  const canWrite = useCan("discounts:write");
  const router = useRouter();
  const [pending, start] = useActionTransition();
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const del = () =>
    start(async () => {
      try {
        await deleteDiscount(id);
        toast.success("Diskon dihapus.");
        router.refresh();
      } catch (error) {
        toast.error(refusalOr(error, "Gagal menghapus — coba lagi."));
      } finally {
        setConfirmOpen(false);
      }
    });
  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label="Aksi diskon" className="min-h-11 min-w-11 md:min-h-0 md:min-w-0">
            <MoreHorizontal />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuItem render={<Link href={`/diskon/${id}`} />}>
          <Pencil />
          Edit
        </DropdownMenuItem>
        {/* Nonaktifkan: the list's status is derived from the dates, not the DB status column, so
            setting status='nonaktif' would be invisible — needs read-layer + storefront work first. */}
        {canWrite && (
          <DropdownMenuItem disabled className="opacity-60">
            <CirclePause />
            Nonaktifkan
            <span className="ml-auto text-xs text-muted-foreground">segera</span>
          </DropdownMenuItem>
        )}
        {canWrite && <DropdownMenuSeparator />}
        {canWrite && (
          <DropdownMenuItem variant="destructive" disabled={pending} onClick={() => setConfirmOpen(true)}>
            <Trash2 />
            Hapus
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
    {/* `deleteDiscount` hard-deletes the row AND its `discount_usages` trail; `orders.discount_idr`
        on past orders is untouched, which is what the copy promises. */}
    <ConfirmDelete
      open={confirmOpen}
      onOpenChange={setConfirmOpen}
      title="Hapus diskon?"
      description="Kode ini beserta riwayat pemakaiannya dihapus permanen dan tidak bisa dikembalikan. Pesanan yang sudah memakainya tidak berubah."
      onConfirm={del}
      pending={pending}
    />
    </>
  );
}

// ---- page ----
/** `savings` = Σ orders.discount_idr — the real rupiah customers were given, not an estimate. */
export function DiskonClient({ discounts, savings }: { discounts: Discount[]; savings: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const view: ViewKey = params.get("view") === "grup" ? "grup" : "tabel";
  const viewHref = (key: ViewKey) => (key === "tabel" ? pathname : `${pathname}?view=${key}`);
  const canWrite = useCan("discounts:write");
  const [filter, setFilter] = React.useState<"semua" | StatusKey>("semua");

  const counts = React.useMemo(() => {
    const c: Record<"semua" | StatusKey, number> = {
      semua: discounts.length,
      aktif: 0,
      terjadwal: 0,
      habis: 0,
      nonaktif: 0,
      kadaluarsa: 0,
    };
    for (const d of discounts) c[d.status]++;
    return c;
  }, [discounts]);

  // ⚠️ `discounts` in EVERY dependency list. It was missing from all four, and `router.refresh()`
  // re-renders with new props WITHOUT remounting — so nothing recomputed: a deleted voucher stayed in
  // the table under a "Diskon dihapus." toast, and the three KPI tiles never moved.
  const totalUsed = React.useMemo(
    () => discounts.reduce((s, d) => s + d.used, 0),
    [discounts],
  );

  const rows = React.useMemo(
    () => (filter === "semua" ? discounts : discounts.filter((d) => d.status === filter)),
    [filter, discounts],
  );

  const empty = rows.length === 0 && (
        <div className="flex flex-col items-center gap-2 py-10 text-center">
          <Ticket className="size-6 text-muted-foreground" />
          {/* "pada kategori ini" points at a tab. A store with zero discounts is not
              on the wrong tab — it has never made one. */}
          {discounts.length === 0 ? (
            <>
              <p className="text-sm font-medium">Belum ada diskon</p>
              <p className="text-sm text-muted-foreground">
                Buat kode promo pertama untuk mendorong pembeli menyelesaikan checkout.
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Tidak ada diskon pada kategori ini.
            </p>
          )}
        </div>
  );
  return (
    <div>
      <PageHeader icon={TicketPercent} title="Diskon" desc="Kelola kode promo dan diskon otomatis.">
        <ViewSwitch LinkComponent={Link} current={view} options={(Object.keys(VIEW_META) as ViewKey[]).map((key) => ({ key, ...VIEW_META[key], href: viewHref(key) }))} />
        {canWrite && (
          <Button nativeButton={false} render={<Link href="/diskon/baru" />}>
            <Plus />
            Buat Diskon
          </Button>
        )}
      </PageHeader>

      <FreeShipCard />

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 [&>:last-child]:max-sm:col-span-2">
        <KpiTile label="Diskon aktif" value={num(counts.aktif)} caption={`dari ${num(discounts.length)} total kode`} />
        <KpiTile label="Total penggunaan" value={num(totalUsed)} caption="kali dipakai, semua kode" />
        <KpiTile
          label="Penghematan pelanggan"
          value={IDR(savings, { compact: true })}
          caption="nilai yang benar-benar dipotong dari pesanan"
        />
      </div>

      <Tabs value={filter} onValueChange={(v) => setFilter(v as typeof filter)}>
        {/* Each filter carries a count, so the strip measured 372px and overflowed a 360px phone —
            the most common Android (audit:responsive). It scrolls rather than squeezes. */}
        <div className="mb-4">
          <TabStrip>
            <TabsList className="w-max">
              {FILTERS.map((f) => (
                <TabsTrigger key={f.key} value={f.key} className="gap-1.5 px-2.5">
                  <f.icon aria-hidden className="size-4" />
                  {f.label}
                  <span className="rounded-full bg-muted-foreground/15 px-1.5 py-px text-xs font-medium tabular-nums text-muted-foreground">
                    {num(counts[f.key])}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </TabStrip>
        </div>

        <TabsContent value={filter}>
          {view === "grup" ? (
            rows.length === 0 ? (
              <Card className="py-0">{empty}</Card>
            ) : (
              <div className="flex flex-col gap-3" data-discount-groups>
                {DISCOUNT_STATUS_ORDER.map((st) => {
                  const list = rows.filter((d) => d.status === st);
                  if (list.length === 0) return null;
                  const meta = DISCOUNT_STATUS_META[st];
                  return (
                    <BoardGroup key={st} tone={meta.tone} title={meta.label} count={list.length} summary={`${num(list.reduce((s, d) => s + d.used, 0))}× dipakai`}>
                      <ul className="flex flex-col gap-0.5 pr-1">
                        {list.map((d) => (
                          <li key={d.id} className="flex min-h-14 items-center gap-2 rounded-md px-3 py-2 transition-colors hover:bg-muted/60">
                            <Link
                              href={`/diskon/${d.id}`}
                              className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-sm focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block truncate font-mono text-sm font-semibold">{d.code}</span>
                                <span className="block truncate text-xs text-muted-foreground tabular-nums">
                                  {TYPE_META[d.type].label} · {d.status === "terjadwal" && d.startsInDays ? `mulai ${num(d.startsInDays)} hari lagi` : endsLabel(d.endsInDays).text}
                                </span>
                              </span>
                              <span className="shrink-0 text-right">
                                <span className="block text-sm font-semibold tabular-nums">{discountValueLabel(d)}</span>
                                <span className="block text-xs text-muted-foreground tabular-nums">{usageText(d)}</span>
                              </span>
                            </Link>
                            <CopyButton code={d.code} />
                            <RowActions id={d.id} />
                          </li>
                        ))}
                      </ul>
                    </BoardGroup>
                  );
                })}
              </div>
            )
          ) : (
          <ResponsiveTable
            table={
              <Card className="py-0">
                <CardContent className="px-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="pl-4">Kode</TableHead>
                        <TableHead className="hidden xl:table-cell">Tipe</TableHead>
                        <TableHead>Nilai</TableHead>
                        <TableHead>Penggunaan</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Berakhir</TableHead>
                        <TableHead className="w-10 pr-4" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((d) => {
                        const ends = endsLabel(d.endsInDays);
                        return (
                          <TableRow
                            key={d.id}
                            className="cursor-pointer"
                            onClick={() => router.push(`/diskon/${d.id}`)}
                          >
                            <TableCell className="pl-4">
                              <div className="flex items-center gap-1">
                                <span className="font-mono text-sm font-bold">{d.code}</span>
                                <CopyButton code={d.code} />
                              </div>
                            </TableCell>
                            {/* Below xl the value already says the type ("40%", "Rp…", "Gratis ongkir"). */}
                            <TableCell className="hidden xl:table-cell">
                              <TypeBadge type={d.type} />
                            </TableCell>
                            <TableCell className="font-medium tabular-nums">
                              {discountValueLabel(d)}
                            </TableCell>
                            <TableCell>
                              <UsageCell used={d.used} limit={d.limit} />
                            </TableCell>
                            <TableCell>
                              <StatusBadge status={d.status} />
                            </TableCell>
                            <TableCell
                              className={
                                ends.muted
                                  ? "text-sm text-muted-foreground"
                                  : "text-sm tabular-nums"
                              }
                            >
                              {ends.text}
                            </TableCell>
                            <TableCell
                              className="pr-4 text-right"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <RowActions id={d.id} />
                            </TableCell>
                          </TableRow>
                        );
                      })}
                      {rows.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={7}>
                            {empty}
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            }
            cards={rows.length ? rows.map((d) => (
              <DataCard
                key={d.id}
                title={<Link href={`/diskon/${d.id}`} className="block min-h-11 content-center font-mono font-semibold wrap-anywhere hover:underline focus-visible:outline-2 focus-visible:outline-ring">{d.code}</Link>}
                badge={<StatusBadge status={d.status} />}
                actions={<><CopyButton code={d.code} /><RowActions id={d.id} /></>}
              >
                <DataRow label="Tipe"><TypeBadge type={d.type} /></DataRow>
                <DataRow label="Nilai" strong>{discountValueLabel(d)}</DataRow>
                <DataRow label="Penggunaan"><span className="tabular-nums">{usageText(d)}</span></DataRow>
                <DataRow label="Berakhir">{endsLabel(d.endsInDays).text}</DataRow>
              </DataCard>
            )) : empty}
          />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
