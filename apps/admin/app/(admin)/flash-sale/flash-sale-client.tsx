"use client";

import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Zap, MoreHorizontal, Pencil, Trash2 } from "lucide-react";

import { PageHeader } from "@/components/admin/page-header";
import { useCan } from "@/components/admin/permissions";
import { toast } from "sonner";
import { deleteFlashSale } from "@/lib/actions/flash";
import { ConfirmDelete } from "@/components/admin/confirm-delete";
import type { FlashSaleRow } from "@/lib/data/flash";

import { Card, CardContent } from "@tokophi/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@tokophi/ui/table";
import { Badge } from "@tokophi/ui/badge";
import { Button } from "@tokophi/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@tokophi/ui/dropdown-menu";
import { DateTimeCell } from "@/components/admin/date-time-cell";

function StatusBadge({ row }: { row: FlashSaleRow }) {
  if (row.isLive) return <Badge className="gap-1 bg-emerald-500/10 text-emerald-600"><span className="inline-block size-1.5 animate-pulse rounded-full bg-emerald-500" />Berlangsung</Badge>;
  if (row.status === "nonaktif") return <Badge className="bg-muted text-muted-foreground">Nonaktif</Badge>;
  // Server-derived (`lib/data/flash.ts`), NOT `Date.now()` — the price is decided by this server's
  // clock, so the badge has to be too.
  if (row.isUpcoming) return <Badge className="bg-blue-500/10 text-blue-600">Terjadwal</Badge>;
  return <Badge className="bg-muted text-muted-foreground">Berakhir</Badge>;
}

function RowActions({ id }: { id: string }) {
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
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Aksi flash sale"><MoreHorizontal /></Button>} />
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
  const canWrite = useCan("discounts:write");
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Flash Sale" desc="Turunkan harga produk pilihan untuk waktu terbatas — harga otomatis kembali normal setelah periode berakhir.">
        {canWrite && (
          <Button nativeButton={false} render={<Link href="/flash-sale/baru" />}>
            <Plus /> Buat Flash Sale
          </Button>
        )}
      </PageHeader>

      <Card className="py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[36%] pl-4">Nama</TableHead>
                <TableHead>Produk</TableHead>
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
                  <TableCell className="tabular-nums text-muted-foreground">{s.itemCount} produk</TableCell>
                  <TableCell className="py-3.5 text-sm text-muted-foreground"><DateTimeCell value={s.startsAt} /></TableCell>
                  <TableCell className="py-3.5 text-sm text-muted-foreground"><DateTimeCell value={s.endsAt} /></TableCell>
                  <TableCell><StatusBadge row={s} /></TableCell>
                  <TableCell className="pr-4 text-right" onClick={(e) => e.stopPropagation()}>
                    <RowActions id={s.id} />
                  </TableCell>
                </TableRow>
              ))}
              {sales.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6}>
                    <div className="flex flex-col items-center gap-2 py-12 text-center">
                      <Zap className="size-6 text-muted-foreground" />
                      <p className="text-sm text-muted-foreground">Belum ada flash sale.</p>
                      {canWrite && (
                        <Button size="sm" nativeButton={false} render={<Link href="/flash-sale/baru" />}><Plus /> Buat yang pertama</Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
