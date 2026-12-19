import { cn } from "../../lib/utils";
import { STATUS_TONES, type StatusTone } from "./status-tones";

export type BoardColumn = { key: string; title: string; tone: StatusTone; count: number; summary?: React.ReactNode; children: React.ReactNode };

/**
 * The "Papan" view: one column per state, items stacked inside. On a phone the columns scroll sideways
 * and snap, one column per screen width, so nothing is squeezed.
 *
 * This is a LAYOUT. It moves nothing: an item changes state through whatever action the caller puts on
 * the item (a menu of the legal next states). Drag is deliberately absent; it must never be the only
 * way to move an item and needs a keyboard model of its own.
 */
export function BoardColumns({ columns, emptyLabel = "Kosong", className }: { columns: BoardColumn[]; emptyLabel?: string; className?: string }) {
  return (
    <div data-slot="board-columns" className={cn("-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0", className)}>
      {columns.map((c) => {
        const t = STATUS_TONES[c.tone];
        const Glyph = t.glyph;
        return (
          <section key={c.key} data-tone={c.tone} aria-label={`${c.title}, ${c.count}`} className="flex w-[85vw] max-w-80 shrink-0 snap-start flex-col gap-2 sm:w-72">
            <header className={cn("flex h-10 items-center gap-2 rounded-lg px-3 text-sm font-semibold", t.solid)}>
              <Glyph aria-hidden className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{c.title}</span>
              <span className="shrink-0 tabular-nums">{c.count}</span>
            </header>
            {c.summary != null && <p className="px-1 text-xs text-muted-foreground tabular-nums">{c.summary}</p>}
            <div className="flex min-h-16 flex-col gap-2">
              {c.count === 0 ? <p className="rounded-lg bg-muted/60 px-3 py-4 text-center text-sm text-muted-foreground">{emptyLabel}</p> : c.children}
            </div>
          </section>
        );
      })}
    </div>
  );
}
