"use client";

import { refusalOr } from "@/lib/gate-error";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Plus,MoreHorizontal, Pencil, ExternalLink, Trash2,
  Zap, Hand, FolderTree, CircleCheck, FilePen,
  Tags,
} from "lucide-react";

import { PageHeader } from "@tokophi/ui/admin/page-header";
import { num } from "@tokophi/lib/format";
import { useCan } from "@/components/admin/permissions";
import { toast } from "sonner";
import { deleteCollection } from "@/lib/actions/collections";
import { ConfirmDelete } from "@tokophi/ui/admin/confirm-delete";
import { type Collection } from "@/lib/types/domain";

import { Card } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@tokophi/ui/table";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator,
} from "@tokophi/ui/dropdown-menu";
import { SearchInput } from "@tokophi/ui/admin/search-input";
import { ADMIN_LIST_PAGE_SIZE, ListPagination } from "@tokophi/ui/admin/list-pagination";

// The type is a property, not a state: glyph + word in body text, no cell.
function TypeBadge({ type }: { type: Collection["type"] }) {
  const Icon = type === "otomatis" ? Zap : Hand;
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
      <Icon aria-hidden className="size-4 shrink-0" /> {type === "otomatis" ? "Otomatis" : "Manual"}
    </span>
  );
}

function StatusBadge({ published }: { published: boolean }) {
  return published ? (
    <StatusCell tone="good" icon={CircleCheck}>Terbit</StatusCell>
  ) : (
    <StatusCell tone="neutral" icon={FilePen}>Draft</StatusCell>
  );
}

function RowActions({ c, storefrontBase }: { c: Collection; storefrontBase: string }) {
  const canWrite = useCan("content:write");
  const router = useRouter();
  const [pending, start] = useActionTransition();
  // The live storefront page only resolves for a published category with a handle; a draft would 404.
  const storeUrl = c.published && c.handle && storefrontBase ? `${storefrontBase}/kategori/${c.handle}` : null;
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const del = () =>
    start(async () => {
      try {
        await deleteCollection(c.id);
        toast.success("Kategori dihapus.");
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
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Aksi kategori" />}>
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem render={<Link href={`/produk/kategori/${c.id}`} />}><Pencil /> Edit</DropdownMenuItem>
        {storeUrl ? (
          <DropdownMenuItem render={<a href={storeUrl} target="_blank" rel="noopener noreferrer" />}>
            <ExternalLink /> Lihat di toko
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem disabled className="opacity-60">
            <ExternalLink /> Lihat di toko
            <span className="ml-auto text-xs text-muted-foreground">{c.published ? "—" : "draft"}</span>
          </DropdownMenuItem>
        )}
        {canWrite && <DropdownMenuSeparator />}
        {canWrite && <DropdownMenuItem variant="destructive" disabled={pending} onClick={() => setConfirmOpen(true)}><Trash2 /> Hapus</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
    {/* `deleteCollection` hard-deletes the category plus its `collection_products` / `_conditions`
        rows — the PRODUCTS themselves are untouched, which is the half a merchant worries about. */}
    <ConfirmDelete
      open={confirmOpen}
      onOpenChange={setConfirmOpen}
      title={`Hapus kategori "${c.name}"?`}
      description="Kategori ini dihapus permanen dan tidak bisa dikembalikan. Produk di dalamnya tetap ada — hanya keanggotaannya di kategori ini yang hilang, dan halaman kategorinya di toko menjadi 404."
      onConfirm={del}
      pending={pending}
    />
    </>
  );
}

export function KategoriClient({ collections, storefrontBase }: { collections: Collection[]; storefrontBase: string }) {
  const router = useRouter();
  const canWrite = useCan("content:write");
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(1);

  // ⚠️ `collections` belongs in the deps. `router.refresh()` re-renders with fresh server props
  // WITHOUT remounting, so a memo keyed only on `search` kept a deleted kategori on screen.
  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return collections;
    return collections.filter((c) => c.name.toLowerCase().includes(q));
  }, [search, collections]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / ADMIN_LIST_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageCollections = filtered.slice((currentPage - 1) * ADMIN_LIST_PAGE_SIZE, currentPage * ADMIN_LIST_PAGE_SIZE);

  // Reset ke halaman 1 saat filter berubah — DI RENDER, bukan di effect. Versi effect men-setState
  // sinkron setelah paint (react-hooks/set-state-in-effect): satu frame menampilkan halaman lama dari
  // filter baru, lalu render ulang. Pola resmi React "adjust state during render" (prev-tuple,
  // perbandingan Object.is yang sama dengan deps effect) memotong frame itu dan menghapus cascade.
  const [prevFilter, setPrevFilter] = React.useState([search] as const);
  if (prevFilter.some((v, i) => !Object.is(v, ([search] as const)[i]))) {
    setPrevFilter([search] as const);
    setPage(1);
  }

  return (
    <div>
      <PageHeader icon={Tags} title="Kategori" desc="Kelompokkan produk supaya pembeli mudah menemukannya di toko.">
        {canWrite && (
          <Button nativeButton={false} render={<Link href="/produk/kategori/baru" />}>
            <Plus /> Buat kategori
          </Button>
        )}
      </PageHeader>

      {/* Helper: Otomatis vs Manual */}
      <div className="mb-4 flex flex-col gap-2 rounded-lg bg-muted/50 p-3 text-sm sm:flex-row sm:items-center sm:gap-6">
        <p className="flex items-center gap-2">
          <Zap aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="text-muted-foreground"><span className="font-medium text-foreground">Otomatis</span> — produk masuk sendiri sesuai aturan (tag, harga, stok).</span>
        </p>
        <p className="flex items-center gap-2">
          <Hand aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="text-muted-foreground"><span className="font-medium text-foreground">Manual</span> — Anda pilih produk satu per satu.</span>
        </p>
      </div>

      {/* Search */}
      <SearchInput
        label="Cari kategori"
        value={search}
        onValueChange={setSearch}
        placeholder="Cari kategori…"
        className="mb-3 w-full sm:max-w-xs"
      />

      {/* Table */}
      {filtered.length === 0 ? (
        <Card className="flex flex-col items-center justify-center gap-2 py-16 text-center">
          <FolderTree className="size-8 text-muted-foreground" />
          {/* "Coba kata kunci lain" over a store that has never made a category is advice for a
              search nobody ran. Key on the unfiltered total. */}
          {collections.length === 0 ? (
            <>
              <p className="text-sm font-medium">Belum ada kategori</p>
              <p className="text-sm text-muted-foreground">Buat kategori pertama agar pembeli bisa menelusuri produk Anda per kelompok.</p>
            </>
          ) : (
            <>
              <p className="text-sm font-medium">Kategori tidak ditemukan</p>
              <p className="text-sm text-muted-foreground">Coba kata kunci lain.</p>
            </>
          )}
        </Card>
      ) : (
        <Card className="overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="px-4 sm:w-[40%]">Kategori</TableHead>
                <TableHead className="hidden px-4 text-right sm:table-cell">Jumlah produk</TableHead>
                <TableHead className="hidden px-4 sm:table-cell">Tipe</TableHead>
                <TableHead className="px-4">Status</TableHead>
                <TableHead className="w-12 px-4" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageCollections.map((c) => (
                <TableRow
                  key={c.id}
                  className="group cursor-pointer"
                  onClick={() => router.push(`/produk/kategori/${c.id}`)}
                >
                  <TableCell className="max-w-sm px-4 py-3.5">
                    <div className="flex items-center gap-3">
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-xl">{c.emoji}</div>
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/produk/kategori/${c.id}`}
                          className="block max-md:-my-3 max-md:py-3 rounded-sm whitespace-normal break-words font-medium leading-5 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          title={c.name}
                          onClick={(e) => e.stopPropagation()}
                        >
                      {/* Clamp on the inner span: on the link itself the 44px tap padding showed the clipped third line over the caption (F7 part 2). */}
                      <span className="line-clamp-2">{c.name}</span>
                    </Link>
                        <p className="text-xs whitespace-normal text-muted-foreground sm:hidden">
                          {/* Phones: the count column is hidden (it pushed Status off a 390 screen), so it rides here. */}
                          {c.type === "otomatis" ? "Otomatis" : "Manual"} · <span className="tabular-nums">{num(c.products)}</span> produk
                        </p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="hidden px-4 py-3.5 text-right tabular-nums sm:table-cell">
                    <span className="font-medium">{num(c.products)}</span>
                    <span className="ml-1 text-xs text-muted-foreground">produk</span>
                  </TableCell>
                  <TableCell className="hidden px-4 py-3.5 sm:table-cell"><TypeBadge type={c.type} /></TableCell>
                  <TableCell className="px-4 py-3.5"><StatusBadge published={c.published} /></TableCell>
                  <TableCell
                    className="px-4 text-right"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <RowActions c={c} storefrontBase={storefrontBase} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <ListPagination page={currentPage} total={filtered.length} unit="kategori" onPageChange={setPage} />
        </Card>
      )}
    </div>
  );
}
