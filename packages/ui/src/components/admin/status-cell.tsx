import type { LucideIcon } from "lucide-react";
import { cn } from "../../lib/utils";
import { STATUS_TONES, type StatusTone } from "./status-tones";

/**
 * A state shown as a filled colour cell: glyph + word, never colour alone.
 *
 * `solid` is the board cell (a column of these is readable from across the room); `soft` is the same
 * vocabulary at lower weight, for a state mentioned inside running content. `fill` stretches the cell
 * to its table column so a status column reads as one coloured band.
 */
export function StatusCell({
  tone,
  children,
  weight = "solid",
  fill = false,
  icon,
  className,
}: {
  tone: StatusTone;
  children: React.ReactNode;
  weight?: "solid" | "soft";
  fill?: boolean;
  /** Replaces the tone's glyph when the state has a more specific one (a truck for "dikirim"). */
  icon?: LucideIcon;
  className?: string;
}) {
  const t = STATUS_TONES[tone];
  const Glyph = icon ?? t.glyph;
  return (
    <span
      data-slot="status-cell"
      data-tone={tone}
      className={cn(
        "inline-flex h-7 min-w-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-xs font-semibold whitespace-nowrap",
        fill ? "flex w-full" : "w-fit",
        weight === "solid" ? t.solid : t.soft,
        className,
      )}
    >
      <Glyph aria-hidden className="size-3.5 shrink-0" />
      <span className="truncate">{children}</span>
    </span>
  );
}
