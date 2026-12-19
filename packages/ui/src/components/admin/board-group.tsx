import { ChevronDown } from "lucide-react";
import { cn } from "../../lib/utils";
import { STATUS_TONES, type StatusTone } from "./status-tones";

/**
 * One collapsible group of a board: a colour edge, a title, a count, an optional total, then its rows.
 *
 * Built on the native `<details>`, so it opens and closes with no JavaScript: it works the same in a
 * Next client screen and in an Astro page that ships no island. The rows are whatever the caller
 * renders (a `Table`, a list of links); this only owns the group's frame.
 */
export function BoardGroup({
  tone,
  title,
  count,
  summary,
  defaultOpen = true,
  children,
  className,
}: {
  tone: StatusTone;
  title: string;
  count: number;
  /** A total for the group, already formatted by the caller ("Rp 9.048.000"). */
  summary?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const t = STATUS_TONES[tone];
  return (
    <details data-slot="board-group" data-tone={tone} open={defaultOpen} className={cn("group/board relative overflow-hidden rounded-lg bg-card", className)}>
      <span aria-hidden className={cn("absolute inset-y-0 left-0 w-1", t.edge)} />
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2.5 py-2 pr-4 pl-5 select-none marker:hidden hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-not-open/board:-rotate-90" />
        <span className={cn("min-w-0 truncate text-sm font-semibold", t.text)}>{title}</span>
        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">{count}</span>
        {summary != null && <span className="ml-auto shrink-0 text-sm font-medium tabular-nums">{summary}</span>}
      </summary>
      <div className="pb-2 pl-1">{children}</div>
    </details>
  );
}
