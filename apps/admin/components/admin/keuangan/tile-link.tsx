import Link from "next/link";
import { cn } from "@tokophi/ui/lib/utils";

// A KPI tile that is a way in (UI-BOARD B5): the whole tile is the link to the list behind its figure.
// `KpiTile` takes no className, so the hover tone is put on its card from here; the focus ring sits on
// the link itself. Only wrap a tile whose figure HAS a list that shows exactly those rows.
const TILE = "group block min-w-0 rounded-lg text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&>[data-slot=card]]:h-full [&>[data-slot=card]]:transition-colors hover:[&>[data-slot=card]]:bg-muted/60";

export function TileLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Link href={href} className={cn(TILE, className)}>
      {children}
    </Link>
  );
}

/** Same tile behaviour for an in-page target (a tab), where there is no URL to go to. */
export function TileButton({ onClick, children, className }: { onClick: () => void; children: React.ReactNode; className?: string }) {
  return (
    <button type="button" onClick={onClick} className={cn(TILE, "w-full cursor-pointer", className)}>
      {children}
    </button>
  );
}
