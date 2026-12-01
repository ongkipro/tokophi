"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";
import { IDR, num } from "@tokophi/lib/format";
import type { Product } from "@/lib/types/domain";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@tokophi/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@tokophi/ui/dropdown-menu";

type SavedVariant = NonNullable<Product["variants"]>[number];

const digitsOnly = (s: string) => s.replace(/[^\d]/g, "");

function purchaseVariantLabel(variant: SavedVariant): string {
  return (
    [variant.option1, variant.option2, variant.option3].filter(Boolean).join(" / ") ||
    variant.sku ||
    "Varian default"
  );
}

export function ProductEditorDialogs({
  catOpen,
  onCatOpenChange,
  category,
  onCategoryChange,
  onCatKeep,
  stockOpen,
  onStockOpenChange,
  useVariantRows,
  comboKeys,
  activeStockKey,
  onStockComboChange,
  curStock,
  stockMode,
  onStockModeChange,
  stockAmount,
  onStockAmountChange,
  newStock,
  onApplyStock,
  poOpen,
  onPoOpenChange,
  poSupplier,
  onPoSupplierChange,
  poVariant,
  savedVariants,
  onPoVariantChange,
  poQty,
  onPoQtyChange,
  poCost,
  onPoCostChange,
  seedCost,
  poEta,
  onPoEtaChange,
  poTotal,
  poError,
  poPending,
  onSubmitPurchaseOrder,
}: {
  catOpen: boolean;
  onCatOpenChange: (open: boolean) => void;
  category: string;
  onCategoryChange: (value: string) => void;
  onCatKeep: () => void;
  stockOpen: boolean;
  onStockOpenChange: (open: boolean) => void;
  useVariantRows: boolean;
  comboKeys: string[];
  activeStockKey: string;
  onStockComboChange: (key: string) => void;
  curStock: number;
  stockMode: "set" | "add" | "sub";
  onStockModeChange: (mode: "set" | "add" | "sub") => void;
  stockAmount: string;
  onStockAmountChange: (value: string) => void;
  newStock: number;
  onApplyStock: () => void;
  poOpen: boolean;
  onPoOpenChange: (open: boolean) => void;
  poSupplier: string;
  onPoSupplierChange: (value: string) => void;
  poVariant: SavedVariant | undefined;
  savedVariants: SavedVariant[] | undefined;
  onPoVariantChange: (id: string) => void;
  poQty: string;
  onPoQtyChange: (value: string) => void;
  poCost: string;
  onPoCostChange: (value: string) => void;
  seedCost: number;
  poEta: string;
  onPoEtaChange: (value: string) => void;
  poTotal: number;
  poError: string;
  poPending: boolean;
  onSubmitPurchaseOrder: () => void;
}) {
  return (
    <>
      {/* Ubah kategori.
          ⚠️ "Batal" USED TO BE A SECOND "Simpan". Both footer buttons were bare `DialogClose`, while
          picking from the dropdown had ALREADY called `setCategory(c)` — so a merchant who chose the
          wrong category, pressed Batal, then pressed the page's Simpan persisted the wrong one.
          The value on open is remembered and restored on cancel by the parent. */}
      <Dialog open={catOpen} onOpenChange={onCatOpenChange}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Ubah kategori</DialogTitle>
            <DialogDescription>Pilih kategori untuk produk ini.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="product-category-dialog">Kategori</Label>
            <Input
              id="product-category-dialog"
              list="product-category-options"
              value={category}
              maxLength={100}
              placeholder="mis. Pupuk Organik"
              onChange={(e) => onCategoryChange(e.target.value)}
            />
          </div>
          <DialogFooter>
            <DialogClose render={<Button variant="outline">Batal</Button>} />
            <Button onClick={onCatKeep}>Pakai</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Perbarui stok / inventori — O-12: supports per-variant stock updates when useVariantRows is true */}
      <Dialog open={stockOpen} onOpenChange={onStockOpenChange}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Perbarui stok</DialogTitle>
            <DialogDescription>
              {useVariantRows
                ? "Pilih varian lalu sesuaikan jumlah stoknya. Tekan Simpan di halaman produk untuk menyimpan ke database."
                : "Sesuaikan jumlah inventori produk ini. Tekan Simpan di halaman produk untuk menyimpan ke database."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            {useVariantRows && comboKeys.length > 0 && (
              <div className="grid gap-2">
                <Label>Varian</Label>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="outline"
                        className="w-full justify-between font-normal"
                        aria-label="Pilih varian untuk perbarui stok"
                      />
                    }
                  >
                    <span className="truncate">{activeStockKey}</span>
                    <ChevronDown className="size-4 text-muted-foreground" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent className="w-(--anchor-width)">
                    {comboKeys.map((key) => (
                      <DropdownMenuItem key={key} onClick={() => onStockComboChange(key)}>
                        {key}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}
            <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2 text-sm">
              <span className="text-muted-foreground">Stok saat ini</span>
              <span className="font-semibold tabular-nums">{num(curStock)}</span>
            </div>
            <div className="grid gap-2">
              <Label>Tindakan</Label>
              <div className="grid grid-cols-3 gap-1 rounded-lg border bg-background p-0.5">
                {([["set", "Tetapkan"], ["add", "Tambah"], ["sub", "Kurangi"]] as const).map(([m, lbl]) => (
                  <Button key={m} type="button" size="sm" variant={stockMode === m ? "secondary" : "ghost"} onClick={() => onStockModeChange(m)}>
                    {lbl}
                  </Button>
                ))}
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="stok-jumlah">Jumlah</Label>
              <Input
                id="stok-jumlah"
                inputMode="numeric"
                value={stockAmount}
                onChange={(e) => onStockAmountChange(digitsOnly(e.target.value))}
                placeholder="0"
              />
            </div>
            {stockAmount !== "" && (
              <p className="text-sm text-muted-foreground">
                Stok menjadi <span className="font-semibold text-foreground tabular-nums">{num(newStock)}</span>
              </p>
            )}
          </div>
          <DialogFooter>
            <DialogClose render={<Button variant="outline">Batal</Button>} />
            <Button onClick={onApplyStock}>Perbarui stok</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Buat pesanan pembelian (Purchase Order) */}
      <Dialog open={poOpen} onOpenChange={onPoOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Buat pesanan pembelian</DialogTitle>
            <DialogDescription>
              Pesan stok dari pemasok untuk produk ini.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="po-pemasok">Pemasok</Label>
              <Input
                id="po-pemasok"
                value={poSupplier}
                onChange={(event) => onPoSupplierChange(event.target.value)}
                placeholder="mis. CV Sumber Rejeki"
                disabled={poPending}
              />
            </div>
            <div className="grid gap-2">
              <Label>Varian</Label>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="outline"
                      className="w-full justify-between font-normal"
                      aria-label="Pilih varian untuk pesanan pembelian"
                      disabled={poPending}
                    />
                  }
                >
                  <span className="truncate">
                    {poVariant ? (
                      purchaseVariantLabel(poVariant)
                    ) : (
                      <span className="text-muted-foreground">Pilih varian</span>
                    )}
                  </span>
                  <ChevronDown className="size-4 text-muted-foreground" />
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-(--anchor-width)">
                  {savedVariants?.map((variant) => (
                    <DropdownMenuItem
                      key={variant.id}
                      onClick={() => onPoVariantChange(variant.id)}
                    >
                      {purchaseVariantLabel(variant)}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-2">
                <Label htmlFor="po-jumlah">Jumlah</Label>
                <Input
                  id="po-jumlah"
                  type="number"
                  min={1}
                  step={1}
                  value={poQty}
                  onChange={(event) => onPoQtyChange(event.target.value)}
                  placeholder="0"
                  disabled={poPending}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="po-biaya">Biaya / unit</Label>
                <Input
                  id="po-biaya"
                  type="number"
                  min={1}
                  step={1}
                  value={poCost}
                  onChange={(event) => onPoCostChange(event.target.value)}
                  placeholder={seedCost ? `Rp ${num(seedCost)}` : "Rp 0"}
                  disabled={poPending}
                />
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="po-eta">Estimasi tiba</Label>
              <Input
                id="po-eta"
                type="date"
                value={poEta}
                onChange={(event) => onPoEtaChange(event.target.value)}
                disabled={poPending}
              />
            </div>
            <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2 text-sm">
              <span className="text-muted-foreground">Total pembelian</span>
              <span className="font-semibold tabular-nums">{IDR(poTotal)}</span>
            </div>
            {poError && (
              <p role="alert" className="text-sm text-destructive">
                {poError}
              </p>
            )}
          </div>
          <DialogFooter>
            <DialogClose
              render={
                <Button variant="outline" disabled={poPending}>
                  Batal
                </Button>
              }
            />
            <Button onClick={onSubmitPurchaseOrder} disabled={poPending}>
              {poPending ? "Membuat…" : "Buat PO"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
