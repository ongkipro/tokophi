import Link from "next/link";
import { ProductThumb } from "@/components/admin/product-thumb";
import type { OrderListLine } from "@/components/admin/pesanan/order-list-types";

/**
 * The first product of an order, one thumbnail high (UI-1204). It used to stack every returned line
 * (two) with its own thumb, variant line and qty line plus a "+N produk lainnya" row, so one order
 * was ~170px tall and ten orders needed four screens. The rest of the order is a count here and the
 * full list on the detail page, one click away.
 */
export function OrderProductCell({ lines, lineCount, href }: { lines: OrderListLine[]; lineCount: number; href?: string }) {
  const first = lines[0];
  if (!first) {
    return <span className="text-sm text-muted-foreground">Tidak ada item</span>;
  }
  const more = lineCount - 1;
  const meta = [first.variant, `x${first.qty}`, more > 0 ? `+${more} produk lain` : null].filter(Boolean).join(" · ");
  return (
    <div className="flex items-center gap-2.5">
      <ProductThumb src={first.image ?? undefined} emoji={first.emoji ?? undefined} alt={first.title} className="size-10" emojiClassName="text-lg" />
      <div className="min-w-0 flex-1 leading-tight">
        {href ? (
          <Link href={href} className="line-clamp-1 whitespace-normal break-words text-sm font-medium hover:underline" title={first.title}>
            {first.title}
          </Link>
        ) : (
          <div className="line-clamp-1 whitespace-normal break-words text-sm font-medium" title={first.title}>{first.title}</div>
        )}
        <div className="line-clamp-1 text-xs whitespace-normal tabular-nums text-muted-foreground">{meta}</div>
      </div>
    </div>
  );
}
