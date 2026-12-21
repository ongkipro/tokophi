import { StatusCell } from "@tokophi/ui/admin/status-cell";
import type { StatusTone } from "@tokophi/ui/admin/status-tones";
import { Archive, CircleCheck, FilePen, PackageCheck, PackageX, TriangleAlert, type LucideIcon } from "lucide-react";
import { num } from "@tokophi/lib/format";
import { LOW_STOCK } from "@/lib/low-stock";

/**
 * THE Seller's mapping from a product's lifecycle and stock to the shared status vocabulary
 * (UI-BOARD). Produk and Inventori read this one file, so "Menipis" is the same threshold, colour and
 * glyph on both screens. Glyph + word always: no state is carried by colour alone.
 */

/** Below this many units a product reads as "Menipis" (Produk tab "Stok Menipis", Inventori tab). */
export { LOW_STOCK };

export type ProductLifecycle = "active" | "draft" | "archived";

export const PRODUCT_STATUS_META: Record<ProductLifecycle, { label: string; tone: StatusTone; icon: LucideIcon }> = {
  active: { label: "Aktif", tone: "good", icon: CircleCheck },
  draft: { label: "Draft", tone: "neutral", icon: FilePen },
  archived: { label: "Arsip", tone: "done", icon: Archive },
};

export function ProductStatusCell({ status, className }: { status: ProductLifecycle; className?: string }) {
  const m = PRODUCT_STATUS_META[status];
  return <StatusCell tone={m.tone} icon={m.icon} className={className}>{m.label}</StatusCell>;
}

export type StockState = "habis" | "menipis" | "tersedia";

export const STOCK_META: Record<StockState, { label: string; tone: StatusTone; icon: LucideIcon }> = {
  habis: { label: "Habis", tone: "bad", icon: PackageX },
  menipis: { label: "Menipis", tone: "warn", icon: TriangleAlert },
  tersedia: { label: "Tersedia", tone: "good", icon: PackageCheck },
};

export const stockState = (qty: number): StockState => (qty <= 0 ? "habis" : qty < LOW_STOCK ? "menipis" : "tersedia");

/** The stock as a soft cell. `showQty` prints the count beside the word ("Menipis · 12"). */
export function StockCell({ qty, showQty = false, className }: { qty: number; showQty?: boolean; className?: string }) {
  const m = STOCK_META[stockState(qty)];
  return (
    <StatusCell tone={m.tone} icon={m.icon} weight="soft" className={className}>
      <span className="tabular-nums">{showQty && qty > 0 ? `${m.label} · ${num(qty)}` : m.label}</span>
    </StatusCell>
  );
}
