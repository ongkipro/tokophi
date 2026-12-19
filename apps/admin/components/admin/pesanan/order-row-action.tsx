import Link from "next/link";
import { CheckCircle2, Eye, PackageCheck, Truck } from "lucide-react";
import { Button } from "@tokophi/ui/button";
import { cn } from "@tokophi/ui/lib/utils";
import type { OrderBoardRow } from "@/components/admin/pesanan/order-list-types";
import type { BoardMove } from "@/components/admin/pesanan/order-moves";

export type AdvanceFn = (o: OrderBoardRow, to: BoardMove, label: string) => void;

// The primary action follows the order's next real step. `dikirim` has no button here on purpose:
// booking a shipment (courier + resi) happens on the order detail page, where the address is.
// Shared by the table row, the phone card and the item panel, so one order offers one next step
// wherever it is shown.
export function RowAction({
  o,
  canWrite,
  pending,
  onAdvance,
  className,
}: {
  o: OrderBoardRow;
  canWrite: boolean;
  pending: boolean;
  onAdvance: AdvanceFn;
  /** The card branch passes `h-11` to reach the 44px touch floor; the table leaves it unset. */
  className?: string;
}) {
  const view = (
    <Button variant="secondary" size="sm" className={cn("gap-1.5", className)} nativeButton={false} render={<Link href={`/pesanan/${o.number}`} />}>
      <Eye className="size-4" aria-hidden /> Lihat
    </Button>
  );
  if (!canWrite || o.status === "selesai" || o.status === "batal" || o.status === "retur") return view;
  if (o.status === "baru") {
    // O-10: an unpaid non-COD order cannot be advanced to `diproses` (mirrors setOrderStatus).
    if (!o.paid && o.paymentMethod !== "cod") return view;
    return (
      <Button size="sm" className={cn("gap-1.5", className)} disabled={pending} onClick={() => onAdvance(o, "diproses", "diproses")}>
        <PackageCheck className="size-4" aria-hidden /> Proses
      </Button>
    );
  }
  if (o.status === "diproses") {
    return (
      <Button size="sm" className={cn("gap-1.5", className)} nativeButton={false} render={<Link href={`/pesanan/${o.number}`} />}>
        <Truck className="size-4" aria-hidden />
        {/* Shorter below xl: the full label alone made the action column 209px and pushed the
            table past the 700px content width of 768–1279 (F7 part 2). */}
        <span className="xl:hidden">Atur kirim</span>
        <span className="hidden xl:inline">Atur Pengiriman</span>
      </Button>
    );
  }
  // dikirim → the parcel is out; the only thing left the merchant can assert is that it landed.
  return (
    <Button variant="secondary" size="sm" className={cn("gap-1.5", className)} disabled={pending} onClick={() => onAdvance(o, "selesai", "diselesaikan")}>
      <CheckCircle2 className="size-4" aria-hidden /> Selesaikan
    </Button>
  );
}
