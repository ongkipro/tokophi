"use client";

import { refusalOr } from "@/lib/gate-error";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateStock } from "@/lib/actions/inventory";
import { useCan } from "@/components/admin/permissions";
import {
  Boxes, Minus, Plus, Download, List, PackageX, Save, TriangleAlert, type LucideIcon,
} from "lucide-react";

import { PageHeader } from "@tokophi/ui/admin/page-header";
import { KpiTile, pillClass } from "@tokophi/ui/admin/kpi-tile";
import { ProductThumb } from "@/components/admin/product-thumb";
import { IDR, num } from "@tokophi/lib/format";
import { type Product } from "@/lib/types/domain";
import { type InventoryReceiptFact } from "@/lib/data/inventory";
import { exportCsv } from "@/lib/csv";
import { LOW_STOCK, StockCell } from "../product-states";

import { Card, CardContent } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@tokophi/ui/table";
import { SearchInput } from "@tokophi/ui/admin/search-input";
import { TabStrip } from "@tokophi/ui/admin/tab-strip";
import { Tabs, TabsList, TabsTrigger } from "@tokophi/ui/tabs";
import {
  ADMIN_LIST_PAGE_SIZE,
  ListPagination,
} from "@tokophi/ui/admin/list-pagination";

type TabKey = "all" | "low" | "out";

const TAB_ICON: Record<TabKey, LucideIcon> = { all: List, low: TriangleAlert, out: PackageX };

const StockStatusBadge = ({ qty }: { qty: number }) => <StockCell qty={qty} />;

function stockByVariant(products: Product[]): Record<string, number | ""> {
  const stock: Record<string, number | ""> = {};
  for (const product of products) {
    for (const variant of product.variants ?? [])
      stock[variant.id] = variant.stock;
  }
  return stock;
}

function stockNumber(value: number | "" | undefined): number {
  return typeof value === "number" ? value : 0;
}

export function InventoriClient({
  products,
  receipts,
}: {
  products: Product[];
  receipts: Record<string, InventoryReceiptFact>;
}) {
  const [search, setSearch] = React.useState("");
  const [tab, setTab] = React.useState<TabKey>("all");
  const [page, setPage] = React.useState(1);
  // Local edits survive ordinary client renders. A Server Component refresh replaces `products`
  // with a new payload, so reset every row—including unchanged/missing rows—to database truth.
  const [sourceProducts, setSourceProducts] = React.useState(products);
  const [qty, setQty] = React.useState<Record<string, number | "">>(() =>
    stockByVariant(products),
  );
  if (products !== sourceProducts) {
    setSourceProducts(products);
    setQty(stockByVariant(products));
  }

  const getProductQty = React.useCallback(
    (p: Product) => {
      return (p.variants ?? []).reduce<number>(
        (acc, v) => acc + stockNumber(qty[v.id]),
        0,
      );
    },
    [qty],
  );

  const setStock = (id: string, next: number | "") =>
    setQty((stock) => ({ ...stock, [id]: next }));
  const bump = (id: string, delta: number) => {
    const current = stockNumber(qty[id]);
    setStock(id, Math.max(0, current + delta));
  };

  // Persist only the rows whose stock the user changed.
  const router = useRouter();
  const canWrite = useCan("inventory:write");
  const [pending, startTransition] = useActionTransition();
  const changed = React.useMemo(() => {
    const list: NonNullable<Product["variants"]>[0][] = [];
    for (const p of products) {
      for (const v of p.variants ?? []) {
        if ((qty[v.id] ?? 0) !== v.stock && qty[v.id] !== "") list.push(v);
      }
    }
    return list;
  }, [products, qty]);

  const save = () => {
    if (!canWrite) {
      toast.error("Akses ditolak — peran Anda tidak bisa mengubah stok");
      return;
    }
    if (!changed.length) return;
    startTransition(async () => {
      try {
        const res = await updateStock(
          changed.map((v) => ({
            variantId: v.id,
            available: qty[v.id] as number,
            expected: v.stock,
          })),
        );

        if (res.stale.length > 0) {
          const names = res.stale.map((s) => {
            const p = products.find((p) =>
              p.variants?.some((v) => v.id === s.variantId),
            );
            const v = p?.variants?.find((v) => v.id === s.variantId);
            const vName = v
              ? [v.option1, v.option2, v.option3].filter(Boolean).join(" - ")
              : "";
            return p ? `${p.name}${vName ? ` (${vName})` : ""}` : s.variantId;
          });
          toast.error(
            `Gagal: stok kedaluwarsa untuk ${names.join(", ")}. Memuat ulang...`,
          );
        } else if (res.invalid.length > 0 || res.missing.length > 0) {
          toast.error("Gagal: beberapa varian tidak valid atau hilang.");
        } else {
          toast.success(`Stok ${res.updated.length} varian diperbarui`);
        }
        router.refresh();
      } catch (error) {
        toast.error(refusalOr(error, "Gagal memperbarui stok"));
      }
    });
  };

  // Stats recompute live from the edited quantities (Total SKU is constant).
  const stats = React.useMemo(() => {
    let low = 0,
      out = 0,
      value = 0;
    for (const p of products) {
      let q = 0;
      for (const v of p.variants ?? []) {
        const vq = typeof qty[v.id] === "number" ? (qty[v.id] as number) : 0;
        q += vq;
        value += vq * v.price;
      }
      if (q <= 0) out++;
      if (q < LOW_STOCK) low++;
    }
    return { total: products.length, low, out, value };
  }, [products, qty]);

  const counts = React.useMemo(
    () => ({
      all: products.length,
      low: products.filter((p) => getProductQty(p) < LOW_STOCK).length,
      out: products.filter((p) => getProductQty(p) <= 0).length,
    }),
    [products, getProductQty],
  );

  const filtered = React.useMemo(() => {
    const s = search.trim().toLowerCase();
    return products.filter((p) => {
      const q = getProductQty(p);
      if (tab === "low" && q >= LOW_STOCK) return false;
      if (tab === "out" && q > 0) return false;
      if (
        s &&
        !p.name.toLowerCase().includes(s) &&
        !p.id.toLowerCase().includes(s)
      )
        return false;
      return true;
    });
  }, [products, search, tab, getProductQty]);

  const TABS: { key: TabKey; label: string; count: number }[] = [
    { key: "all", label: "Semua", count: counts.all },
    { key: "low", label: "Menipis", count: counts.low },
    { key: "out", label: "Habis", count: counts.out },
  ];

  const pageCount = Math.max(
    1,
    Math.ceil(filtered.length / ADMIN_LIST_PAGE_SIZE),
  );
  const currentPage = Math.min(page, pageCount);
  const pageProducts = filtered.slice(
    (currentPage - 1) * ADMIN_LIST_PAGE_SIZE,
    currentPage * ADMIN_LIST_PAGE_SIZE,
  );

  // Reset ke halaman 1 saat filter berubah — DI RENDER, bukan di effect. Versi effect men-setState
  // sinkron setelah paint (react-hooks/set-state-in-effect): satu frame menampilkan halaman lama dari
  // filter baru, lalu render ulang. Pola resmi React "adjust state during render" (prev-tuple,
  // perbandingan Object.is yang sama dengan deps effect) memotong frame itu dan menghapus cascade.
  const [prevFilter, setPrevFilter] = React.useState([search, tab] as const);
  if (prevFilter.some((v, i) => !Object.is(v, ([search, tab] as const)[i]))) {
    setPrevFilter([search, tab] as const);
    setPage(1);
  }

  return (
    <div>
      <PageHeader icon={Boxes}
        title="Inventori"
        desc="Pantau dan sesuaikan stok produk Anda."
      >
        <Button
          variant="outline"
          onClick={() =>
            exportCsv(
              "inventori",
              products.map((p) => {
                const receipt = receipts[p.id];
                return {
                  Produk: p.name,
                  Kategori: p.category,
                  Stok: getProductQty(p),
                  Diterima: receipt?.received ?? "",
                  Masuk: receipt?.incoming ?? "",
                };
              }),
            )
          }
        >
          <Download /> Ekspor
        </Button>
        {canWrite && (
          <Button onClick={save} disabled={pending || changed.length === 0}>
            <Save aria-hidden />
            {pending
              ? "Menyimpan…"
              : changed.length
                ? `Simpan ${changed.length} perubahan`
                : "Simpan"}
          </Button>
        )}
      </PageHeader>

      {/* Stat cards */}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile label="Total SKU" value={num(stats.total)} />
        {/* The old tiles said "warning" and "danger" by colour alone; the pill says it in words. */}
        <KpiTile label="Stok menipis" value={num(stats.low)} badge={stats.low ? <span className={pillClass("warn")}>perlu restok</span> : undefined} />
        <KpiTile label="Stok habis" value={num(stats.out)} badge={stats.out ? <span className={pillClass("bad")}>tidak bisa dibeli</span> : undefined} />
        <KpiTile label="Nilai inventori" value={IDR(stats.value, { compact: true })} />
      </div>

      {/* Status tabs */}
      {/* The same tab strip as Produk (was a hand-drawn underline row: a rule under the whole strip
          plus a 2px rule under the active tab). */}
      <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)} className="mb-3">
        <TabStrip>
          <TabsList className="w-max">
            {TABS.map((t) => {
              const Icon = TAB_ICON[t.key];
              return (
                <TabsTrigger key={t.key} value={t.key} className="gap-1.5 px-2.5">
                  <Icon aria-hidden className="size-4" />
                  {t.label}
                  <span className="rounded-full bg-muted-foreground/15 px-1.5 py-px text-xs font-medium tabular-nums text-muted-foreground">
                    {num(t.count)}
                  </span>
                </TabsTrigger>
              );
            })}
          </TabsList>
        </TabStrip>
      </Tabs>

      {/* Toolbar */}
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          label="Cari produk atau SKU"
          value={search}
          onValueChange={setSearch}
          placeholder="Cari nama produk atau SKU…"
          className="w-full sm:max-w-xs"
        />
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <Card className="py-0">
          <CardContent className="flex flex-col items-center justify-center gap-2 py-16 text-center">
            <Boxes className="size-8 text-muted-foreground" />
            {/* Same split as /produk: an empty catalog is not a search that missed. */}
            {products.length === 0 ? (
              <>
                <p className="text-sm font-medium">
                  Belum ada produk untuk dipantau
                </p>
                <p className="text-sm text-muted-foreground">
                  Stok muncul di sini setelah Anda menambahkan produk di menu
                  Produk.
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-medium">
                  Tidak ada produk ditemukan
                </p>
                <p className="text-sm text-muted-foreground">
                  Coba ubah kata kunci atau filter Anda.
                </p>
              </>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-[40%] lg:w-[44%]">Produk</TableHead>
                <TableHead className="hidden sm:table-cell">SKU</TableHead>
                <TableHead className="text-center">Tersedia</TableHead>
                <TableHead className="hidden text-right md:table-cell">
                  Masuk
                </TableHead>
                <TableHead className="hidden sm:table-cell">Status stok</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageProducts.flatMap((p) => {
                const totalQ = getProductQty(p);
                const receipt = receipts[p.id];

                const productRow = (
                  <TableRow
                    key={p.id}
                    className={p.hasVariants ? "bg-muted/30" : undefined}
                  >
                    <TableCell className="max-w-[32rem] py-3.5">
                      <div className="flex items-start gap-3.5">
                        <ProductThumb
                          src={p.image}
                          emoji={p.emoji}
                          alt={p.name}
                          className="mt-0.5 size-10 shrink-0 rounded-md"
                        />
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/produk/${p.number ?? p.id}`}
                            className="block max-md:-my-3 max-md:py-3 rounded-sm whitespace-normal break-words text-sm font-medium leading-5 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            title={p.name}
                          >
                      {/* Clamp on the inner span: on the link itself the 44px tap padding showed the clipped third line over the caption (F7 part 2). */}
                      <span className="line-clamp-2">{p.name}</span>
                    </Link>
                          <p className="mt-1 line-clamp-2 whitespace-normal break-words text-xs leading-4 text-muted-foreground">
                            {p.category}
                          </p>
                          {/* Phones: the status column is hidden, so the status rides under the name. */}
                          <div className="mt-1.5 sm:hidden">
                            <StockStatusBadge qty={totalQ} />
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden py-3.5 sm:table-cell">
                      <span className="font-mono text-xs text-muted-foreground">
                        {!p.hasVariants ? p.variants?.[0]?.sku || "—" : "—"}
                      </span>
                    </TableCell>
                    <TableCell className="py-3.5">
                      {!p.hasVariants && p.variants?.[0] ? (
                        <div className="mx-auto flex w-fit items-center gap-0.5 sm:gap-1">
                          <Label
                            htmlFor={`qty-${p.variants[0].id}`}
                            className="sr-only"
                          >
                            Stok {p.name}
                          </Label>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Kurangi stok ${p.name}`}
                            disabled={!canWrite || stockNumber(qty[p.variants[0].id]) <= 0}
                            onClick={() => bump(p.variants![0].id, -1)}
                          >
                            <Minus />
                          </Button>
                          <Input
                            id={`qty-${p.variants[0].id}`}
                            type="number"
                            min={0}
                            step={1}
                            disabled={!canWrite}
                            value={qty[p.variants[0].id] ?? 0}
                            onChange={(e) => {
                              const next = e.currentTarget.valueAsNumber;
                              setStock(
                                p.variants![0].id,
                                e.currentTarget.value === "" ||
                                  !Number.isFinite(next)
                                  ? ""
                                  : next,
                              );
                            }}
                            className="h-8 w-12 px-1 text-center text-base tabular-nums sm:w-16 md:text-sm"
                            aria-label={`Stok tersedia ${p.name}`}
                          />
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Tambah stok ${p.name}`}
                            disabled={!canWrite}
                            onClick={() => bump(p.variants![0].id, 1)}
                          >
                            <Plus />
                          </Button>
                        </div>
                      ) : (
                        <div className="text-center font-medium tabular-nums">
                          {num(totalQ)}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="hidden py-3.5 text-right tabular-nums md:table-cell">
                      {receipt ? (
                        <div>
                          <div>
                            {receipt.incoming > 0
                              ? `+${num(receipt.incoming)}`
                              : "—"}
                          </div>
                          <div className="mt-0.5 text-xs text-muted-foreground">
                            {num(receipt.received)}/{num(receipt.ordered)}{" "}
                            diterima
                          </div>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden py-3.5 sm:table-cell">
                      <StockStatusBadge qty={totalQ} />
                    </TableCell>
                  </TableRow>
                );

                if (!p.hasVariants) return [productRow];

                const variantRows = (p.variants ?? []).map((v) => {
                  const editedQty = qty[v.id] ?? 0;
                  const vq = stockNumber(editedQty);
                  const vName = [v.option1, v.option2, v.option3]
                    .filter(Boolean)
                    .join(" - ");
                  return (
                    <TableRow
                      key={v.id}
                      className="bg-muted/10 transition-colors hover:bg-muted/30"
                    >
                      <TableCell className="py-2.5 pl-6 whitespace-normal sm:pl-12">
                        <div className="flex items-center gap-2">
                          <div className="size-1.5 shrink-0 rounded-full bg-border" />
                          <span className="text-sm font-medium">
                            {vName || "Default"}
                          </span>
                        </div>
                        <div className="mt-1 pl-3.5 sm:hidden">
                          <StockStatusBadge qty={vq} />
                        </div>
                      </TableCell>
                      <TableCell className="hidden py-2.5 sm:table-cell">
                        <span className="font-mono text-xs text-muted-foreground">
                          {v.sku || "—"}
                        </span>
                      </TableCell>
                      <TableCell className="py-2.5">
                        <div className="mx-auto flex w-fit items-center gap-0.5 sm:gap-1">
                          <Label htmlFor={`qty-${v.id}`} className="sr-only">
                            Stok {p.name} - {vName}
                          </Label>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Kurangi stok ${p.name} ${vName}`}
                            disabled={!canWrite || vq <= 0}
                            onClick={() => bump(v.id, -1)}
                          >
                            <Minus />
                          </Button>
                          <Input
                            id={`qty-${v.id}`}
                            type="number"
                            min={0}
                            step={1}
                            disabled={!canWrite}
                            value={editedQty}
                            onChange={(e) => {
                              const next = e.currentTarget.valueAsNumber;
                              setStock(
                                v.id,
                                e.currentTarget.value === "" ||
                                  !Number.isFinite(next)
                                  ? ""
                                  : next,
                              );
                            }}
                            className="h-8 w-12 px-1 text-center text-base tabular-nums sm:w-16 md:text-sm"
                            aria-label={`Stok tersedia ${p.name} ${vName}`}
                          />
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Tambah stok ${p.name} ${vName}`}
                            disabled={!canWrite}
                            onClick={() => bump(v.id, 1)}
                          >
                            <Plus />
                          </Button>
                        </div>
                      </TableCell>
                      <TableCell className="hidden py-2.5 text-right md:table-cell" />
                      <TableCell className="hidden py-2.5 sm:table-cell">
                        <StockStatusBadge qty={vq} />
                      </TableCell>
                    </TableRow>
                  );
                });

                return [productRow, ...variantRows];
              })}
            </TableBody>
          </Table>
          <ListPagination
            page={currentPage}
            total={filtered.length}
            unit="produk"
            onPageChange={setPage}
          />
        </Card>
      )}
    </div>
  );
}
