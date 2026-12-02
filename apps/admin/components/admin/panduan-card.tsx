import { BookOpen, ArrowUpRight } from "lucide-react";

/** Seller help center (apps/docs) — its own site since 2026-10-12, same URL the landing links. */
export const PANDUAN_URL = "https://panduan.tokophi.com";

/** The help link stays outside the scrollable menu on desktop and mobile. */
export function PanduanCard({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="shrink-0 border-t px-3 py-2">
      <a
        href={PANDUAN_URL}
        target="_blank"
        rel="noopener"
        onClick={onNavigate}
        className="flex min-h-9 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring max-sm:min-h-11 pointer-coarse:min-h-11"
      >
        <BookOpen className="size-[18px] shrink-0" aria-hidden />
        <span className="flex-1">Panduan Seller</span>
        <ArrowUpRight className="size-4 shrink-0" aria-hidden />
        <span className="sr-only">(buka di tab baru)</span>
      </a>
    </div>
  );
}
