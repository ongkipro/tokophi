"use client";

import { refusalOr } from "@/lib/gate-error";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Plus, LayoutGrid, ChevronDown, MoreHorizontal,
  Pencil, Copy, Archive, Package, AlertTriangle, Tags, Check,
  ArrowUpDown, X, CircleCheck, FilePen, Calendar, Sparkles, List, TriangleAlert,
  Rows3, Table2, RotateCcw, type LucideIcon,
} from "lucide-react";

import { PageHeader } from "@tokophi/ui/admin/page-header";
import { ProductThumb } from "@/components/admin/product-thumb";
import { IDR, num } from "@tokophi/lib/format";
import type { Product } from "@/lib/types/domain";
import { cn } from "@tokophi/ui/lib/utils";
import { toast } from "sonner";
import { bulkSetProductStatus, bulkDeleteProducts, duplicateProduct, deleteProduct } from "@/lib/actions/products";
import { ConfirmDelete } from "@tokophi/ui/admin/confirm-delete";
import { useCan } from "@/components/admin/permissions";
import { ImportProductsDialog } from "./import-dialog";

import { Card, CardContent } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Badge } from "@tokophi/ui/badge";
import { Checkbox } from "@tokophi/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@tokophi/ui/table";
import { ResponsiveTable, DataCard, DataRow } from "@tokophi/ui/admin/responsive-table";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator,
} from "@tokophi/ui/dropdown-menu";
import { SearchInput } from "@tokophi/ui/admin/search-input";
import { ADMIN_LIST_PAGE_SIZE, ListPagination } from "@tokophi/ui/admin/list-pagination";
import { Tabs, TabsList, TabsTrigger } from "@tokophi/ui/tabs";
import { TabStrip } from "@tokophi/ui/admin/tab-strip";
import { DateTimeCell } from "@/components/admin/date-time-cell";
import { BoardGroup } from "@tokophi/ui/admin/board-group";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import { ViewSwitch } from "@tokophi/ui/admin/view-switch";
import { LOW_STOCK, PRODUCT_STATUS_META, ProductStatusCell, StockCell } from "./product-states";

type TabKey = "all" | "active" | "draft" | "low";
type ViewKey = "tabel" | "grup" | "kisi";

const TAB_ICON: Record<TabKey, LucideIcon> = { all: List, active: CircleCheck, draft: FilePen, low: TriangleAlert };

// `?view=` keeps the choice in the URL (a reload or a shared link opens the same view).
const VIEW_META: Record<ViewKey, { label: string; icon: LucideIcon }> = {
  tabel: { label: "Tabel", icon: Table2 },
  grup: { label: "Grup", icon: Rows3 },
  kisi: { label: "Kisi", icon: LayoutGrid },
};

/** Rows listed per group in the Grup view; the rest are one click away in the table. */
const GROUP_CAP = 50;
type SortKey = "unggulan" | "nama" | "harga-desc" | "harga-asc" | "stok-asc" | "terlaris";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "unggulan", label: "Unggulan" },
  { key: "nama", label: "Nama A–Z" },
  { key: "harga-desc", label: "Harga tertinggi" },
  { key: "harga-asc", label: "Harga terendah" },
  { key: "stok-asc", label: "Stok paling sedikit" },
  { key: "terlaris", label: "Terlaris" },
];

const DATE_RANGES = [
  { days: 0, label: "Semua tanggal" },
  { days: 7, label: "7 hari terakhir" },
  { days: 30, label: "30 hari terakhir" },
  { days: 90, label: "90 hari terakhir" },
];

const StockBadge = ({ stock }: { stock: number }) => <StockCell qty={stock} showQty />;
const StatusBadge = ({ status }: { status: Product["status"] }) => <ProductStatusCell status={status} />;

function ProductPrice({ product }: { product: Product }) {
  const prices = [...new Set(product.variants?.map((variant) => variant.price) ?? [product.price])].sort((a, b) => a - b);
  const first = prices[0] ?? product.price;
  const last = prices.at(-1) ?? first;
  return <span className="font-medium tabular-nums whitespace-nowrap">{first === last ? IDR(first) : `${IDR(first)} – ${IDR(last)}`}</span>;
}

function VariantLabel({ variant }: { variant: NonNullable<Product["variants"]>[number] }) {
  return [variant.option1, variant.option2, variant.option3].filter(Boolean).join(" · ") || variant.sku || "Varian standar";
}

// Google Product Category on the listing (ADR 0011): the leaf when set, an actionable amber nudge when
// not — an unclassified product is invisible to Google/Meta/TikTok feeds, so the seller should see it.
const leafOf = (path?: string) => (path ? path.split(" > ").pop()! : "");
function GoogleCatBadge({ path }: { path?: string }) {
  if (path)
    return (
      <span className="inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground" title={path}>
        <Sparkles aria-hidden className="size-3.5 shrink-0" /> <span className="truncate">{leafOf(path)}</span>
      </span>
    );
  return <StatusCell tone="warn" weight="soft" icon={AlertTriangle}>Perlu kategori Google</StatusCell>;
}

// A variant with no weight → the checkout prices its parcel with the 500 g fallback, which can be wrong
// (an apparel item is ~200 g; a 3× quote quietly kills the sale). Surface it so the fallback is visible,
// not silent — "the same lie in a smaller font" is exactly what this avoids.
function WeightWarning() {
  return (
    <span
      className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-warning"
      title="Berat produk belum diisi — ongkir dihitung dengan asumsi 500 g dan bisa salah. Isi berat di editor produk."
    >
      <AlertTriangle className="h-3 w-3 shrink-0" /> Berat belum diisi
    </span>
  );
}

function RowActions({ id, number, className }: { id: string; number?: number; className?: string }) {
  const canDelete = useCan("products:delete");
  const canWrite = useCan("products:write");
  const router = useRouter();
  const [pending, start] = useActionTransition();
  const dup = () =>
    start(async () => {
      const r = await duplicateProduct(id);
      if (r.ok) { toast.success("Produk diduplikat sebagai draft."); router.refresh(); }
      else toast.error(r.error ?? "Gagal menduplikat — coba lagi.");
    });
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const archive = () =>
    start(async () => {
      try {
        await deleteProduct(id);
        toast.success("Produk diarsipkan.");
        router.refresh();
      } catch (error) {
        toast.error(refusalOr(error, "Gagal mengarsipkan — coba lagi."));
      } finally {
        setConfirmOpen(false);
      }
    });
  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className={className} aria-label="Aksi produk" />}>
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem render={<Link href={`/produk/${number ?? id}`} />}><Pencil /> Edit</DropdownMenuItem>
        {canWrite && <DropdownMenuItem disabled={pending} onClick={dup}><Copy /> Duplikat</DropdownMenuItem>}
        {canDelete && <DropdownMenuSeparator />}
        {canDelete && <DropdownMenuItem variant="destructive" disabled={pending} onClick={() => setConfirmOpen(true)}><Archive /> Arsipkan</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
    {/* `deleteProduct` is an ARCHIVE (status='archived'), never a DELETE — order line-items reference
        the row. The list filters archived out and offers no restore, so the copy promises neither. */}
    <ConfirmDelete
      open={confirmOpen}
      onOpenChange={setConfirmOpen}
      title="Arsipkan produk?"
      description="Produk ini tidak dihapus — riwayat pesanannya tetap utuh — tetapi disembunyikan dari daftar produk dan dari toko. Belum ada tombol untuk mengembalikannya dari arsip."
      confirmLabel="Ya, arsipkan"
      onConfirm={archive}
      pending={pending}
    />
    </>
  );
}

export function ProdukClient({ products, archivedCount, nowTs }: { products: Product[]; archivedCount: number; nowTs: number }) {
  const CATEGORIES = Array.from(new Set(products.map((p) => p.category).filter(Boolean)));
  const router = useRouter();
  const canWrite = useCan("products:write");
  const canDelete = useCan("products:delete");
  const [search, setSearch] = React.useState("");
  const [category, setCategory] = React.useState("all");
  const [tab, setTab] = React.useState<TabKey>("all");
  const [sort, setSort] = React.useState<SortKey>("unggulan");
  const [dateRange, setDateRange] = React.useState<number>(0);
  const [gcat, setGcat] = React.useState<"all" | "set" | "unset">("all"); // Google-taxonomy filter (feed health)
  const pathname = usePathname();
  const params = useSearchParams();
  const rawView = params.get("view");
  const view: ViewKey = rawView === "grup" || rawView === "kisi" ? rawView : "tabel";
  const viewHref = (key: ViewKey) => {
    const sp = new URLSearchParams(params.toString());
    if (key === "tabel") sp.delete("view");
    else sp.set("view", key);
    const qs = sp.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [page, setPage] = React.useState(1);
  const [expandedVariants, setExpandedVariants] = React.useState<Set<string>>(new Set());

  // ⚠️ `products` belongs in both deps lists below. `router.refresh()` re-renders with fresh server
  // props WITHOUT remounting, so `[]` froze the five tab counters at their first-paint values and
  // the filter memo below kept an archived product in the table.
  const counts = React.useMemo(() => ({
    all: products.length,
    active: products.filter((p) => p.status === "active").length,
    draft: products.filter((p) => p.status === "draft").length,
    low: products.filter((p) => p.stock < LOW_STOCK).length,
    noGcat: products.filter((p) => !p.googleCategoryPath).length,
  }), [products]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    const arr = products.filter((p) => {
      if (q && !p.name.toLowerCase().includes(q)) return false;
      if (category !== "all" && p.category !== category) return false;
      if (tab === "active" && p.status !== "active") return false;
      if (tab === "draft" && p.status !== "draft") return false;
      if (tab === "low" && p.stock >= LOW_STOCK) return false;
      // Real clock, from the server (see the note in page.tsx) — never the seed's frozen TODAY.
      if (dateRange > 0 && p.addedTs < nowTs - dateRange * 86_400_000) return false;
      if (gcat === "set" && !p.googleCategoryPath) return false;
      if (gcat === "unset" && p.googleCategoryPath) return false;
      return true;
    });
    const sorted = [...arr];
    if (sort === "nama") sorted.sort((a, b) => a.name.localeCompare(b.name, "id"));
    else if (sort === "harga-desc") sorted.sort((a, b) => b.price - a.price);
    else if (sort === "harga-asc") sorted.sort((a, b) => a.price - b.price);
    else if (sort === "stok-asc") sorted.sort((a, b) => a.stock - b.stock);
    else if (sort === "terlaris") sorted.sort((a, b) => b.unitsSold - a.unitsSold);
    return sorted;
  }, [search, category, tab, sort, dateRange, gcat, nowTs, products]);

  // Grup view: the filtered set split by lifecycle. Archived rows are not loaded (`getProducts` leaves
  // them out and there is no restore), so that group carries the true count and no rows.
  const groups = (["active", "draft"] as const).map((status) => {
    const rows = filtered.filter((p) => p.status === status);
    return { status, rows, stock: rows.reduce((s, p) => s + p.stock, 0) };
  });

  const TABS: { key: TabKey; label: string; count: number }[] = [
    { key: "all", label: "Semua", count: counts.all },
    { key: "active", label: "Aktif", count: counts.active },
    { key: "draft", label: "Draft", count: counts.draft },
    { key: "low", label: "Stok Menipis", count: counts.low },
  ];

  const pageCount = Math.max(1, Math.ceil(filtered.length / ADMIN_LIST_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageProducts = filtered.slice((currentPage - 1) * ADMIN_LIST_PAGE_SIZE, currentPage * ADMIN_LIST_PAGE_SIZE);

  // Reset ke halaman 1 saat filter berubah — DI RENDER, bukan di effect. Versi effect men-setState
  // sinkron setelah paint (react-hooks/set-state-in-effect): satu frame menampilkan halaman lama dari
  // filter baru, lalu render ulang. Pola resmi React "adjust state during render" (prev-tuple,
  // perbandingan Object.is yang sama dengan deps effect) memotong frame itu dan menghapus cascade.
  const [prevFilter, setPrevFilter] = React.useState([search, category, tab, sort, dateRange, gcat] as const);
  if (prevFilter.some((v, i) => !Object.is(v, ([search, category, tab, sort, dateRange, gcat] as const)[i]))) {
    setPrevFilter([search, category, tab, sort, dateRange, gcat] as const);
    setPage(1);
  }

  const toggle = (id: string) =>
    setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleVariants = (id: string) =>
    setExpandedVariants((current) => {
      const next = new Set(current);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  const clearSel = () => setSelected(new Set());
  const [bulkPending, startBulk] = useActionTransition();
  const [bulkArchiveOpen, setBulkArchiveOpen] = React.useState(false);
  const doBulk = async (fn: (ids: string[]) => Promise<{ ok: boolean; count: number }>, verb: string) => {
    const ids = [...selected];
    try {
      const r = await fn(ids);
      if (!r.ok) throw new Error();
      toast.success(`${num(r.count)} produk ${verb}.`);
      clearSel();
      router.refresh();
    } catch (error) {
      toast.error(refusalOr(error, `Gagal — coba lagi.`));
    }
  };
  const runBulk = (fn: (ids: string[]) => Promise<{ ok: boolean; count: number }>, verb: string) =>
    startBulk(() => doBulk(fn, verb));
  // The confirm closes when the archive settles, not on click — the spinner is the feedback.
  const bulkArchive = () =>
    startBulk(async () => {
      await doBulk(bulkDeleteProducts, "diarsipkan");
      setBulkArchiveOpen(false);
    });
  const visibleIds = pageProducts.map((p) => p.id);
  const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(visibleIds));

  const hasFilters = search !== "" || category !== "all" || tab !== "all" || dateRange !== 0 || gcat !== "all";
  const resetFilters = () => { setSearch(""); setCategory("all"); setTab("all"); setDateRange(0); setGcat("all"); };

  return (
    <div>
      <PageHeader icon={Package} title="Produk" desc="Kelola katalog, stok, dan status produk.">
        <ViewSwitch LinkComponent={Link} current={view} options={(Object.keys(VIEW_META) as ViewKey[]).map((key) => ({ key, ...VIEW_META[key], href: viewHref(key) }))} />
        {/* CSV import (2026-12-19): drafts only, one default variant per row. Rules in lib/product-import.ts. */}
        {canWrite && <ImportProductsDialog />}
        {canWrite && <Button nativeButton={false} render={<Link href="/produk/baru" />}><Plus /> Tambah Produk</Button>}
      </PageHeader>

      {/* UI-REVIEW-1202: the four tinted stat tiles that sat here repeated the tabs' own counts
          (Semua / Aktif / Stok Menipis) one row lower, each in a coloured icon square. The tabs carry
          those counts and the filter; the one figure they do not (how many categories) is a caption. */}
      <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)} className="mb-3">
        <TabStrip>
          <TabsList className="w-max">
            {TABS.map((t) => (
              <TabsTrigger key={t.key} value={t.key} className="gap-1.5 px-2.5">
                {React.createElement(TAB_ICON[t.key], { "aria-hidden": true, className: "size-4" })}
                {t.label}
                <span className="rounded-full bg-muted-foreground/15 px-1.5 py-px text-xs font-medium tabular-nums text-muted-foreground group-data-[variant=default]/tabs-list:data-active:bg-primary/15 group-data-[variant=default]/tabs-list:data-active:text-primary">
                  {num(t.count)}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
        </TabStrip>
      </Tabs>
      <p className="mb-3 text-xs text-muted-foreground">
        {num(new Set(products.map((p) => p.category).filter(Boolean)).size)} kategori
      </p>

      {/* Toolbar */}
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          label="Cari produk"
          value={search}
          onValueChange={setSearch}
          placeholder="Cari produk…"
          className="w-full sm:max-w-xs"
        />
        <div className="flex flex-wrap items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" />}>
              <Tags /> {category === "all" ? "Kategori" : category} <ChevronDown className="text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuLabel>Kategori</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => setCategory("all")}>Semua {category === "all" && <Check className="ml-auto" />}</DropdownMenuItem>
              <DropdownMenuSeparator />
              {CATEGORIES.map((c) => (
                <DropdownMenuItem key={c} onClick={() => setCategory(c)}>{c} {category === c && <Check className="ml-auto" />}</DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" />}>
              <ArrowUpDown /> {SORTS.find((s) => s.key === sort)!.label} <ChevronDown className="text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuLabel>Urutkan</DropdownMenuLabel>
              {SORTS.map((s) => (
                <DropdownMenuItem key={s.key} onClick={() => setSort(s.key)}>{s.label} {sort === s.key && <Check className="ml-auto" />}</DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" />}>
              <Calendar /> {DATE_RANGES.find((d) => d.days === dateRange)!.label} <ChevronDown className="text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuLabel>Tanggal ditambahkan</DropdownMenuLabel>
              {DATE_RANGES.map((d) => (
                <DropdownMenuItem key={d.days} onClick={() => setDateRange(d.days)}>{d.label} {dateRange === d.days && <Check className="ml-auto" />}</DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" />}>
              <Sparkles /> {gcat === "all" ? "Kategori Google" : gcat === "set" ? "Google: diatur" : "Google: belum"} <ChevronDown className="text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>Kategori Google (feed)</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => setGcat("all")}>Semua {gcat === "all" && <Check className="ml-auto" />}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setGcat("set")}>Sudah diatur {gcat === "set" && <Check className="ml-auto" />}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setGcat("unset")}>Belum diatur ({num(counts.noGcat)}) {gcat === "unset" && <Check className="ml-auto" />}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

        </div>
      </div>

      {/* Active filter chips */}
      {hasFilters && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {tab !== "all" && (
            <Badge variant="secondary" className="gap-1 pr-1">{TABS.find((t) => t.key === tab)!.label}
              <button onClick={() => setTab("all")} className="rounded-full p-0.5 hover:bg-foreground/10" aria-label="Hapus filter status"><X className="size-3" /></button>
            </Badge>
          )}
          {category !== "all" && (
            <Badge variant="secondary" className="gap-1 pr-1">{category}
              <button onClick={() => setCategory("all")} className="rounded-full p-0.5 hover:bg-foreground/10" aria-label="Hapus filter kategori"><X className="size-3" /></button>
            </Badge>
          )}
          {dateRange !== 0 && (
            <Badge variant="secondary" className="gap-1 pr-1">{DATE_RANGES.find((d) => d.days === dateRange)!.label}
              <button onClick={() => setDateRange(0)} className="rounded-full p-0.5 hover:bg-foreground/10" aria-label="Hapus filter tanggal"><X className="size-3" /></button>
            </Badge>
          )}
          {gcat !== "all" && (
            <Badge variant="secondary" className="gap-1 pr-1">Kategori Google: {gcat === "set" ? "diatur" : "belum"}
              <button onClick={() => setGcat("all")} className="rounded-full p-0.5 hover:bg-foreground/10" aria-label="Hapus filter kategori Google"><X className="size-3" /></button>
            </Badge>
          )}
          {search && (
            <Badge variant="secondary" className="gap-1 pr-1">&quot;{search}&quot;
              <button onClick={() => setSearch("")} className="rounded-full p-0.5 hover:bg-foreground/10" aria-label="Hapus pencarian"><X className="size-3" /></button>
            </Badge>
          )}
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={resetFilters}><RotateCcw /> Bersihkan semua</Button>
        </div>
      )}

      {/* Selection bar OR result count */}
      {selected.size > 0 ? (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-primary/5 px-3 py-2">
          <Checkbox checked={allSelected} onCheckedChange={toggleAll} aria-label="Pilih semua" />
          <span className="text-sm font-medium">{num(selected.size)} dipilih</span>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {canWrite && <Button variant="outline" size="sm" disabled={bulkPending} onClick={() => runBulk((ids) => bulkSetProductStatus(ids, "active"), "diaktifkan")}><CircleCheck /> Jadikan Aktif</Button>}
            {canWrite && <Button variant="outline" size="sm" disabled={bulkPending} onClick={() => runBulk((ids) => bulkSetProductStatus(ids, "draft"), "dijadikan draft")}><FilePen /> Jadikan Draft</Button>}
            {canDelete && <Button variant="outline" size="sm" className="text-destructive" disabled={bulkPending} onClick={() => setBulkArchiveOpen(true)}><Archive /> Arsipkan</Button>}
            <Button variant="ghost" size="sm" disabled={bulkPending} onClick={clearSel}><X /> Batal</Button>
          </div>
          {/* `bulkDeleteProducts` ARCHIVES, same as the single action — the button used to read "Hapus"
              and the toast "dihapus" over an UPDATE that deleted nothing. */}
          <ConfirmDelete
            open={bulkArchiveOpen}
            onOpenChange={setBulkArchiveOpen}
            title={`Arsipkan ${num(selected.size)} produk?`}
            description="Produk-produk ini tidak dihapus — riwayat pesanannya tetap utuh — tetapi disembunyikan dari daftar produk dan dari toko. Belum ada tombol untuk mengembalikannya dari arsip."
            confirmLabel="Ya, arsipkan"
            onConfirm={bulkArchive}
            pending={bulkPending}
          />
        </div>
      ) : null}

      {/* ⚠️ HEADING ORDER: the page `<h1>` is PageHeader's, and the grid cards below title
          themselves with `<h3>` — h1 → h3, a skipped level, and the only `h3` in the whole admin.
          Demoting the cards to `<h2>` would put repeated same-level headings under the page title with
          nothing naming the region they belong to; naming the region is the fix that carries
          information. `sr-only` because the visible result count above already says it in numbers.
          It sits OUTSIDE the grid/table branch on purpose — both views list the same products. */}
      <h2 className="sr-only">Daftar produk</h2>

      {/* Content */}
      {filtered.length === 0 ? (
        <Card className="py-0">
          <CardContent className="flex flex-col items-center justify-center gap-2 py-16 text-center">
            <Package className="size-8 text-muted-foreground" />
            {/* ⚠️ "no rows" and "no rows MATCHING" are two different facts. A store on its first day
                has zero products and no filter set, and was told to "ubah kata kunci atau filter" it
                had never touched — advice that cannot work, on the one screen where the next step is
                obvious. Key on the unfiltered total, not on `filtered`. */}
            {products.length === 0 ? (
              <>
                <p className="text-sm font-medium">Belum ada produk</p>
                <p className="text-sm text-muted-foreground">Tambahkan produk pertama agar toko Anda punya sesuatu untuk dijual.</p>
                {canWrite && (
                  <Button size="sm" className="mt-2" nativeButton={false} render={<Link href="/produk/baru" />}>
                    <Plus /> Tambah Produk
                  </Button>
                )}
              </>
            ) : (
              <>
                <p className="text-sm font-medium">Tidak ada produk ditemukan</p>
                <p className="text-sm text-muted-foreground">Coba ubah kata kunci atau filter Anda.</p>
                {hasFilters && <Button variant="outline" size="sm" className="mt-2" onClick={resetFilters}><RotateCcw /> Bersihkan filter</Button>}
              </>
            )}
          </CardContent>
        </Card>
      ) : view === "grup" ? (
        <div className="flex flex-col gap-3" data-product-groups>
          {groups.map((g) => {
            const meta = PRODUCT_STATUS_META[g.status];
            return (
              <BoardGroup key={g.status} tone={meta.tone} title={meta.label} count={g.rows.length} summary={`${num(g.stock)} stok`}>
                {g.rows.length === 0 ? (
                  <p className="px-4 py-3 text-sm text-muted-foreground">Tidak ada produk {meta.label.toLowerCase()} pada filter ini.</p>
                ) : (
                  <ul className="flex flex-col gap-0.5 pr-1">
                    {g.rows.slice(0, GROUP_CAP).map((p) => (
                      <li key={p.id}>
                        <Link
                          href={`/produk/${p.number ?? p.id}`}
                          className="group/row flex min-h-14 items-center gap-3 rounded-md px-3 py-2 transition-colors hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                        >
                          <ProductThumb src={p.image} emoji={p.emoji} alt={p.name} className="size-10 shrink-0 rounded-md" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium" title={p.name}>{p.name}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {[p.number ? `#${p.number}` : null, p.category, `${num(p.unitsSold)} terjual`].filter(Boolean).join(" · ")}
                            </span>
                          </span>
                          <span className="w-36 shrink-0 max-sm:hidden"><StockBadge stock={p.stock} /></span>
                          <span className="w-40 shrink-0 text-right max-sm:w-auto">
                            <ProductPrice product={p} />
                            <span className="block text-xs text-muted-foreground tabular-nums sm:hidden">Stok {num(p.stock)}</span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                {g.rows.length > GROUP_CAP && (
                  <p className="px-3 py-2 text-sm text-muted-foreground tabular-nums">
                    {num(GROUP_CAP)} pertama dari {num(g.rows.length)}.{" "}
                    <Link href={viewHref("tabel")} className="rounded-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
                      Lihat semuanya di tampilan Tabel
                    </Link>
                  </p>
                )}
              </BoardGroup>
            );
          })}
          {/* Archived products: true count only. They are hidden from the shop and from this list and
              there is no restore yet, so a group with rows would offer a click that leads nowhere. */}
          <BoardGroup tone={PRODUCT_STATUS_META.archived.tone} title={PRODUCT_STATUS_META.archived.label} count={archivedCount} defaultOpen={false}>
            <p className="px-4 py-3 text-sm text-muted-foreground">
              {archivedCount === 0
                ? "Belum ada produk yang diarsipkan."
                : "Produk arsip disembunyikan dari toko dan dari daftar ini; riwayat pesanannya tetap utuh. Belum ada tombol untuk mengembalikannya dari arsip."}
            </p>
          </BoardGroup>
        </div>
      ) : view === "kisi" ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {pageProducts.map((p) => {
            const isSel = selected.has(p.id);
            return (
              <Card key={p.id} className={cn("group relative overflow-hidden py-0 transition-shadow hover:shadow-md", isSel && "ring-2 ring-primary")}>
                <Link href={`/produk/${p.number ?? p.id}`} aria-label={p.name} className="absolute inset-0 z-[1] rounded-lg focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none" />
                {/* image */}
                <div className={cn("relative aspect-square", p.status === "draft" && "opacity-70")}>
                  <ProductThumb src={p.image} emoji={p.emoji} alt={p.name} className="absolute inset-0 size-full rounded-none" emojiClassName="text-5xl" />
                  <div className={cn("absolute left-1.5 top-1.5 z-[2] transition-opacity", isSel ? "opacity-100" : "opacity-0 group-hover:opacity-100 max-md:opacity-100")} onClick={(e) => e.stopPropagation()}>
                    <Checkbox checked={isSel} onCheckedChange={() => toggle(p.id)} aria-label={`Pilih ${p.name}`} className="border-2 bg-background/90 shadow-sm" />
                  </div>
                  <div className="absolute right-1.5 top-1.5 z-[2]"><RowActions id={p.id} number={p.number} /></div>
                  {p.status === "draft" && <ProductStatusCell status="draft" className="absolute bottom-1.5 left-1.5 z-[2]" />}
                </div>
                {/* body */}
                <div className="space-y-1 p-2.5">
                  <h3 className="truncate text-sm font-medium" title={p.name}>{p.name}</h3>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold tabular-nums">{IDR(p.price)}</span>
                    <StockBadge stock={p.stock} />
                  </div>
                  <div className="flex"><GoogleCatBadge path={p.googleCategoryPath} /></div>
                  {p.weightMissing && <WeightWarning />}
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card className="overflow-hidden py-0">
        <ResponsiveTable
          table={
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-12 px-4"><Checkbox checked={allSelected} onCheckedChange={toggleAll} aria-label="Pilih semua" /></TableHead>
                  <TableHead className="px-4 xl:w-[44%]">Produk</TableHead>
                  <TableHead className="hidden w-[14%] px-4 xl:table-cell">Kategori</TableHead>
                  <TableHead className="px-4 text-right xl:w-[10rem]">Harga</TableHead>
                  <TableHead className="px-4">Stok</TableHead>
                  <TableHead className="hidden px-4 text-right xl:table-cell">Terjual</TableHead>
                  <TableHead className="px-4">Status</TableHead>
                  <TableHead className="hidden px-4 2xl:table-cell">Ditambahkan</TableHead>
                  <TableHead className="w-12 px-4" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageProducts.map((p) => {
                  const isSel = selected.has(p.id);
                  const hasMultipleVariants = (p.variants?.length ?? 0) > 1;
                  const variantsOpen = expandedVariants.has(p.id);
                  return (
                    <React.Fragment key={p.id}>
                      <TableRow data-state={isSel ? "selected" : undefined} className="cursor-pointer" onClick={() => router.push(`/produk/${p.number ?? p.id}`)}>
                        <TableCell className="px-4" onClick={(e) => e.stopPropagation()}>
                          <Checkbox checked={isSel} onCheckedChange={() => toggle(p.id)} aria-label={`Pilih ${p.name}`} />
                        </TableCell>
                        <TableCell className="px-4 py-3.5">
                          {/* One-line title (owner 2026-12-09). A table cell ignores max-width under
                              auto layout, so the width cap lives on this block: the title truncates
                              here instead of widening the column and pushing "Ditambahkan" off-screen. */}
                          <div className="flex max-w-[clamp(11rem,20vw,28rem)] items-start gap-3.5 xl:max-w-[clamp(14rem,32vw,28rem)]">
                            <ProductThumb src={p.image} emoji={p.emoji} alt={p.name} className="mt-0.5 size-10 shrink-0 rounded-md" />
                            <div className="min-w-0 flex-1">
                              <Link
                                href={`/produk/${p.number ?? p.id}`}
                                className="block truncate rounded-sm text-sm font-medium leading-5 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                title={p.name}
                                onClick={(e) => e.stopPropagation()}
                              >
                                {p.name}
                              </Link>
                              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                                {!!p.number && <span className="tabular-nums">#{p.number}</span>}
                                <span className="xl:hidden">{p.category}</span>
                                {hasMultipleVariants && (
                                  <button
                                    type="button"
                                    className="inline-flex items-center gap-0.5 rounded-sm font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    aria-expanded={variantsOpen}
                                    onClick={(event) => { event.stopPropagation(); toggleVariants(p.id); }}
                                  >
                                    {num(p.variants!.length)} varian <ChevronDown className={cn("size-3 transition-transform", variantsOpen && "rotate-180")} />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="hidden px-4 py-3.5 xl:table-cell">
                          <p className="max-w-[10rem] whitespace-normal break-words text-sm leading-5 text-muted-foreground">{p.category}</p>
                        </TableCell>
                        <TableCell className="px-4 py-3.5 text-right"><ProductPrice product={p} /></TableCell>
                        <TableCell className="px-4 py-3.5"><StockBadge stock={p.stock} /></TableCell>
                        <TableCell className="hidden px-4 py-3.5 text-right tabular-nums text-muted-foreground xl:table-cell">{num(p.unitsSold)}</TableCell>
                        <TableCell className="px-4 py-3.5"><StatusBadge status={p.status} /></TableCell>
                        <TableCell className="hidden px-4 py-3.5 text-sm text-muted-foreground 2xl:table-cell"><DateTimeCell value={p.addedTs} /></TableCell>
                        <TableCell className="px-4 text-right" onClick={(e) => e.stopPropagation()}><RowActions id={p.id} number={p.number} /></TableCell>
                      </TableRow>
                      {hasMultipleVariants && variantsOpen && (
                        <TableRow className="bg-muted/30 hover:bg-muted/30">
                          <TableCell colSpan={9} className="px-4 py-3">
                            <div className="ml-14 grid max-w-3xl grid-cols-[minmax(10rem,1fr)_auto_auto] gap-x-6 gap-y-2 text-sm">
                              {p.variants!.map((variant, index) => (
                                <React.Fragment key={`${variant.sku ?? "varian"}-${index}`}>
                                  <span className="truncate text-muted-foreground">{VariantLabel({ variant })}</span>
                                  <span className="text-right font-medium tabular-nums whitespace-nowrap">{IDR(variant.price)}</span>
                                  <span className="text-right tabular-nums text-muted-foreground whitespace-nowrap">Stok {num(variant.stock)}</span>
                                </React.Fragment>
                              ))}
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </React.Fragment>
                  );
                })}
              </TableBody>
            </Table>
          }
          cards={
              pageProducts.map((p) => (
                <DataCard
                  key={p.id}
                  href={`/produk/${p.number ?? p.id}`}
                  // Bulk-select on a phone: the box stays 16px, but its hit area was 38×30 (the
                  // primitive's own `after:-inset-x-3/-inset-y-2`). The wrapper RESERVES 44×44 so the
                  // widened `::after` cannot spill over the product-name link beside it, and the
                  // `::after` — not the wrapper — is what actually receives the tap.
                  lead={
                    <span className="flex size-11 items-center justify-center">
                      <Checkbox
                        checked={selected.has(p.id)}
                        onCheckedChange={() => toggle(p.id)}
                        aria-label={`Pilih ${p.name}`}
                        className="after:-inset-x-3.5 after:-inset-y-3.5"
                      />
                    </span>
                  }
                  title={
                    <div className="flex min-w-0 items-start gap-2.5">
                      <ProductThumb src={p.image} emoji={p.emoji} alt={p.name} className="mt-0.5 size-9 shrink-0 rounded-md" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium leading-5" title={p.name}>{p.name}</p>
                        <p className="mt-1 truncate text-xs leading-4 text-muted-foreground">{p.category}</p>
                      </div>
                    </div>
                  }
                  badge={<StatusBadge status={p.status} />}
                  // `size-11` only in the card branch (below `md`); the table keeps its 28px icon button.
                  actions={<RowActions id={p.id} number={p.number} className="size-11" />}
                >
                  <DataRow label="Harga" strong>{IDR(p.price)}</DataRow>
                  <DataRow label="Stok"><StockBadge stock={p.stock} /></DataRow>
                  <DataRow label="Terjual">{num(p.unitsSold)}</DataRow>
                  {p.weightMissing ? (
                    <DataRow label="Berat"><WeightWarning /></DataRow>
                  ) : null}
                </DataCard>
              ))
          }
        />
        </Card>
      )}
      {filtered.length > 0 && view !== "grup" && <ListPagination page={currentPage} total={filtered.length} unit="produk" onPageChange={setPage} />}
    </div>
  );
}
