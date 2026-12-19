import { cn } from "../../lib/utils";
import { STATUS_TONES, type StatusTone } from "./status-tones";

export type Segment = {
  key: string;
  label: string;
  value: number;
  tone: StatusTone;
  href?: string;
  /** The segment's own icon (a lucide component). Defaults to its tone's glyph. */
  icon?: React.ElementType;
};

/**
 * How a set of items splits by state: one segmented bar and a legend. Each segment and each legend
 * row is a LINK to the list filtered to that state, so the widget is a way in, not a decoration.
 *
 * The bar carries no numbers; the legend does (glyph + word + count), so nothing is read from colour
 * alone. Zero-value segments are left out of the bar and kept in the legend. With no items at all the
 * bar is an empty track and the caller's `emptyLabel` says so.
 *
 * Legend rows are 44 px tall on a phone (touch target) and 36 px from `sm` up.
 */
export function DistributionBar({
  segments,
  format = (n) => String(n),
  emptyLabel = "Belum ada data",
  LinkComponent = "a",
  columns = 2,
  className,
}: {
  segments: Segment[];
  format?: (n: number) => string;
  emptyLabel?: string;
  LinkComponent?: React.ElementType;
  /** Legend columns from `sm` up; a narrow widget passes 1. Phones always get one. */
  columns?: 1 | 2;
  className?: string;
}) {
  const total = segments.reduce((s, x) => s + Math.max(0, x.value), 0);
  return (
    <div data-slot="distribution-bar" className={cn("flex min-w-0 flex-col gap-3", className)}>
      <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-muted" aria-hidden>
        {total > 0 &&
          segments.filter((x) => x.value > 0).map((x) => (
            <span key={x.key} className={cn("h-full min-w-1.5", STATUS_TONES[x.tone].edge)} style={{ flexGrow: x.value, flexBasis: 0 }} />
          ))}
      </div>
      {total === 0 ? (
        <p className="text-sm text-muted-foreground">{emptyLabel}</p>
      ) : (
        <ul className={cn("grid grid-cols-1 gap-x-4 gap-y-1", columns === 2 && "sm:grid-cols-2")}>
          {segments.map((x) => {
            const t = STATUS_TONES[x.tone];
            const Glyph = x.icon ?? t.glyph;
            const Row = x.href ? LinkComponent : "div";
            return (
              <li key={x.key} className="min-w-0">
                <Row
                  {...(x.href ? { href: x.href } : {})}
                  className={cn(
                    "flex min-h-11 items-center sm:min-h-9 gap-2 rounded-md px-1.5 text-sm",
                    x.href && "hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                  )}
                >
                  <Glyph aria-hidden className={cn("size-4 shrink-0", t.text)} />
                  <span className="min-w-0 flex-1 truncate">{x.label}</span>
                  <span className="shrink-0 font-semibold tabular-nums">{format(x.value)}</span>
                </Row>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
