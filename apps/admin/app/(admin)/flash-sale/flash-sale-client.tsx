"use client";

import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Plus, Zap, MoreHorizontal, Pencil, Trash2, Rows3, Table2, type LucideIcon } from "lucide-react";

import { PageHeader } from "@tokophi/ui/admin/page-header";
import { useCan } from "@/components/admin/permissions";
import { toast } from "sonner";
import { deleteFlashSale } from "@/lib/actions/flash";
import { ConfirmDelete } from "@tokophi/ui/admin/confirm-delete";
import type { FlashSaleRow } from "@/lib/data/flash";

import { Card, CardContent } from "@tokophi/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@tokophi/ui/table";
import { Button } from "@tokophi/ui/button";
import { BoardGroup } from "@tokophi/ui/admin/board-group";
import { ViewSwitch } from "@tokophi/ui/admin/view-switch";
import { ResponsiveTable, DataCard, DataRow } from "@tokophi/ui/admin/responsive-table";
import { num } from "@tokophi/lib/format";
import { FLASH_STATE_META, FLASH_STATE_ORDER, FlashStatusCell, flashState } from "@/components/admin/diskon/discount-status";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@tokophi/ui/dropdown-menu";
import { DateTimeCell } from "@/components/admin/date-time-cell";

// Server-derived (`lib/data/flash.ts` `isLive` / `isUpcoming`), NOT `Date.now()` — the price is
// decided by this server's clock, so the cell has to be too. Mapping: `components/admin/diskon/discount-status.tsx`.
const StatusBadge = ({ row }: { row: FlashSaleRow }) => <FlashStatusCell row={row} />;

type ViewKey = "tabel" | "grup";
const VIEW_META: Record<ViewKey, { label: string; icon: LucideIcon }> = {
  tabel: { label: "Tabel", icon: Table2 },
  grup: { label: "Grup", icon: Rows3 },
};

function RowActions({ id, className }: { id: string; className?: string }) {
  const canWrite = useCan("discounts:write");
  const router = useRouter();
  const [pending, start] = useActionTransition();
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const del = () =>
    start(async () => {
      // The action RETURNS its outcome now — awaiting and ignoring it reported "dihapus" over a
      // DELETE that matched no row (a sale already gone, or another store's id under RLS).
      try {
        const r = await deleteFlashSale(id);
        if (!r.ok) return void toast.error(r.error, { duration: 9000 });
        toast.success("Flash sale dihapus.");
        router.refresh();
      } catch { toast.error("Gagal menghapus — coba lagi."); }
      finally { setConfirmOpen(false); }
    });
  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className={className} aria-label="Aksi flash sale"><MoreHorizontal /></Button>} />
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuItem render={<Link href={`/flash-sale/${id}`} />}><Pencil /> Edit</DropdownMenuItem>
        {canWrite && <DropdownMenuSeparator />}
        {canWrite && <DropdownMenuItem variant="destructive" disabled={pending} onClick={() => setConfirmOpen(true)}><Trash2 /> Hapus</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
    {/* `deleteFlashSale` hard-deletes the sale; `flash_sale_items` go with it (ON DELETE CASCADE). */}
    <ConfirmDelete
      open={confirmOpen}
      onOpenChange={setConfirmOpen}
      title="Hapus flash sale?"
      description="Flash sale ini beserta daftar produk dan harga promonya dihapus permanen dan tidak bisa dikembalikan. Produk-produknya kembali ke harga normal di toko."
      onConfirm={del}
      pending={pending}
    />
    </>
  );
}

export function FlashSaleClient({ sales }: { sales: FlashSaleRow[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const view: ViewKey = params.get("view") === "grup" ? "grup" : "tabel";
  const viewHref = (key: ViewKey) => (key === "tabel" ? pathname : `${pathname}?view=${key}`);
  const canWrite = useCan("discounts:write");

  const empty = (
    <div className="flex flex-col items-center gap-2 py-12 text-center">
      <Zap aria-hidden className="size-6 text-muted-foreground" />
      <p className="text-sm text-muted-foreground">Belum ada flash sale.</p>
      {canWrite && (
        <Button size="sm" nativeButton={false} render={<Link href="/flash-sale/baru" />}><Plus /> Buat yang pertama</Button>
      )}
    </div>
  );

  return (
    <div>
      <PageHeader icon={Zap} title="Flash Sale" desc="Turunkan harga produk pilihan untuk waktu terbatas — harga otomatis kembali normal setelah periode berakhir.">
        {sales.length > 0 && <ViewSwitch LinkComponent={Link} current={view} options={(Object.keys(VIEW_META) as ViewKey[]).map((key) => ({ key, ...VIEW_META[key], href: viewHref(key) }))} />}
        {canWrite && (
          <Button nativeButton={false} render={<Link href="/flash-sale/baru" />}>
            <Plus /> Buat Flash Sale
          </Button>
        )}
      </PageHeader>

      {sales.length === 0 ? (
        <Card className="py-0">{empty}</Card>
      ) : view === "grup" ? (
        <div className="flex flex-col gap-3" data-flash-groups>
          {FLASH_STATE_ORDER.map((st) => {
            const list = sales.filter((s) => flashState(s) === st);
            if (list.length === 0) return null;
            const meta = FLASH_STATE_META[st];
            return (
              <BoardGroup key={st} tone={meta.tone} title={meta.label} count={list.length} summary={`${num(list.reduce((n, s) => n + s.itemCount, 0))} produk`}>
                <ul className="flex flex-col gap-0.5 pr-1">
                  {list.map((s) => (
                    <li key={s.id} className="flex min-h-14 items-center gap-2 rounded-md px-3 py-2 transition-colors hover:bg-muted/60">
                      <Link
                        href={`/flash-sale/${s.id}`}
                        className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-sm focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium" title={s.name}>{s.name}</span>
                          <span className="block text-xs text-muted-foreground tabular-nums">{num(s.itemCount)} produk</span>
                        </span>
                        <span className="shrink-0 text-right text-xs text-muted-foreground max-sm:hidden">
                          <DateTimeCell value={s.startsAt} />
                        </span>
                        <span aria-hidden className="text-muted-foreground max-sm:hidden">→</span>
                        <span className="shrink-0 text-right text-xs text-muted-foreground">
                          <DateTimeCell value={s.endsAt} />
                        </span>
                      </Link>
                      <RowActions id={s.id} className="max-sm:size-11" />
                    </li>
                  ))}
                </ul>
              </BoardGroup>
            );
          })}
        </div>
      ) : (
        <Card className="py-0">
          <CardContent className="px-0">
            <ResponsiveTable
              table={
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[36%] pl-4">Nama</TableHead>
                      <TableHead className="text-right">Produk</TableHead>
                      <TableHead>Mulai</TableHead>
                      <TableHead>Berakhir</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="w-10 pr-4" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sales.map((s) => (
                      <TableRow key={s.id} className="cursor-pointer" onClick={() => router.push(`/flash-sale/${s.id}`)}>
                        <TableCell className="max-w-sm pl-4">
                          <Link
                            href={`/flash-sale/${s.id}`}
                            className="line-clamp-2 whitespace-normal break-words font-medium hover:underline"
                            title={s.name}
                            onClick={(e) => e.stopPropagation()}
                          >
                            {s.name}
                          </Link>
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-muted-foreground">{num(s.itemCount)} produk</TableCell>
                        <TableCell className="py-3.5 text-sm text-muted-foreground"><DateTimeCell value={s.startsAt} /></TableCell>
                        <TableCell className="py-3.5 text-sm text-muted-foreground"><DateTimeCell value={s.endsAt} /></TableCell>
                        <TableCell><StatusBadge row={s} /></TableCell>
                        <TableCell className="pr-4 text-right" onClick={(e) => e.stopPropagation()}>
                          <RowActions id={s.id} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              }
              cards={sales.map((s) => (
                <DataCard
                  key={s.id}
                  href={`/flash-sale/${s.id}`}
                  title={<p className="line-clamp-2 break-words text-sm font-medium">{s.name}</p>}
                  badge={<StatusBadge row={s} />}
                  actions={<RowActions id={s.id} className="size-11" />}
                >
                  <DataRow label="Produk"><span className="tabular-nums">{num(s.itemCount)} produk</span></DataRow>
                  <DataRow label="Mulai"><DateTimeCell value={s.startsAt} /></DataRow>
                  <DataRow label="Berakhir"><DateTimeCell value={s.endsAt} /></DataRow>
                </DataCard>
              ))}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
