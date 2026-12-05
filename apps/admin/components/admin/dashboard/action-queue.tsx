import Link from "next/link";
import { ArrowRight, Check, ChevronRight, Truck, ShoppingBag, PackageX, Star, LifeBuoy, Wallet, Landmark, type LucideIcon } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@tokophi/ui/card";
import { cn } from "@tokophi/ui/lib/utils";
import { IDR, num } from "@tokophi/lib/format";
import type { QueueItem, QueueTone, StuckMoney } from "@/lib/data/dashboard";

const ICON: Record<string, LucideIcon> = {
  dikirim: Truck,
  transfer: Landmark,
  baru: Wallet,
  stok: PackageX,
  ulasan: Star,
  tiket: LifeBuoy,
};

// The tone colours the ICON only; the count stays foreground. The word in the row ("Perlu dikirim")
// carries the meaning, so the colour is never the only signal.
const TONE: Record<QueueTone, string> = {
  urgent: "text-destructive",
  warn: "text-warning",
  info: "text-primary",
};

/**
 * One queue row: icon · label + hint · count · chevron. Rows, not tiles (UI-1204): the old 2×-tall
 * tiles with an icon square, a 24px "Beres" and an arrow made six facts fill half the screen, and six
 * tiles in a 5-column grid left one orphan on its own row. Rows in a 1/2/3-column grid divide 6 evenly.
 */
function Row({ item }: { item: QueueItem }) {
  const Icon = ICON[item.key] ?? ShoppingBag;
  const clear = item.count === 0;
  return (
    <Link
      href={item.href}
      className="group flex min-h-14 items-center gap-3 rounded-lg border px-3 py-2.5 transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring"
    >
      <Icon aria-hidden className={cn("size-4 shrink-0", clear ? "text-muted-foreground/60" : TONE[item.tone])} />
      <div className="min-w-0 flex-1">
        <div className={cn("truncate text-sm font-medium", clear && "text-muted-foreground")}>{item.label}</div>
        {/* The hint carries figures ("sisa < 20 unit"), so it is tabular like the count beside it. */}
        <div className="truncate text-xs text-muted-foreground tabular-nums">{clear ? item.done : item.hint}</div>
      </div>
      {clear ? (
        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-success">
          <Check aria-hidden className="size-3.5" /> Beres
        </span>
      ) : (
        <span className="shrink-0 text-xl font-semibold tabular-nums">{num(item.count)}</span>
      )}
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

export function ActionQueue({ items, stuck }: { items: QueueItem[]; stuck: StuckMoney }) {
  const total = items.reduce((a, i) => a + (i.waiting ? 0 : i.count), 0);
  // What needs a hand first; finished rows sink. Stable within each half, so the order is predictable.
  const sorted = [...items.filter((i) => i.count > 0), ...items.filter((i) => i.count === 0)];
  return (
    <Card>
      <CardHeader>
        <CardTitle>Antrian Kerja</CardTitle>
        {/* tabular-nums: the total drops as the seller works through the queue. */}
        <CardDescription className="tabular-nums">
          {total === 0
            ? "Semua beres — tidak ada yang perlu dikerjakan sekarang."
            : `${num(total)} hal perlu ditindaklanjuti sekarang.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {sorted.map((i) => <Row key={i.key} item={i} />)}
        </div>

        {stuck.orders > 0 && (
          <Link
            href="/pesanan?tab=perlu_dikirim"
            className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-warning/30 bg-warning/[0.06] px-3 py-2.5 text-sm tabular-nums transition-colors hover:bg-warning/[0.12] focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span className="font-semibold text-warning">{IDR(stuck.value)}</span>
            <span className="text-muted-foreground">
              tertahan di {num(stuck.orders)} pesanan yang belum dikirim — kirim untuk mencairkannya.
            </span>
            <ArrowRight aria-hidden className="ml-auto size-4 shrink-0 text-muted-foreground" />
          </Link>
        )}
      </CardContent>
    </Card>
  );
}
