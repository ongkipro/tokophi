import { Ban, Check, CircleDashed, Clock, Info, Loader, TriangleAlert, type LucideIcon } from "lucide-react";

/**
 * THE ONE status vocabulary for every panel (UI-BOARD, 2026-12-19).
 *
 * Seven tones. An app maps its own states (order, payment, store, invoice, commission…) onto a tone in
 * ONE file of its own and passes the tone and the word in; nothing here knows what an order is.
 *
 * ⚠️ Every tone has a GLYPH. No verdict may be carried by colour alone (WCAG 1.4.1): a status cell
 * always renders glyph + word, and `ui-board.test.ts` fails a tone that has no glyph.
 */
export const STATUS_TONES = {
  neutral: { glyph: CircleDashed, solid: "bg-muted text-muted-foreground", soft: "bg-muted text-muted-foreground", edge: "bg-muted-foreground/40", text: "text-muted-foreground" },
  info: { glyph: Info, solid: "bg-info text-white dark:text-neutral-950", soft: "bg-info/10 text-info dark:bg-info/20", edge: "bg-info", text: "text-info" },
  progress: { glyph: Loader, solid: "bg-progress text-white dark:text-neutral-950", soft: "bg-progress/10 text-progress dark:bg-progress/20", edge: "bg-progress", text: "text-progress" },
  warn: { glyph: Clock, solid: "bg-warning text-white dark:text-neutral-950", soft: "bg-warning/10 text-warning dark:bg-warning/20", edge: "bg-warning", text: "text-warning" },
  good: { glyph: Check, solid: "bg-success text-white dark:text-neutral-950", soft: "bg-success/10 text-success dark:bg-success/20", edge: "bg-success", text: "text-success" },
  bad: { glyph: TriangleAlert, solid: "bg-destructive text-white dark:text-neutral-950", soft: "bg-destructive/10 text-destructive dark:bg-destructive/20", edge: "bg-destructive", text: "text-destructive" },
  done: { glyph: Ban, solid: "bg-done text-white dark:text-neutral-950", soft: "bg-done/10 text-done dark:bg-done/20", edge: "bg-done", text: "text-done" },
} as const satisfies Record<string, { glyph: LucideIcon; solid: string; soft: string; edge: string; text: string }>;

export type StatusTone = keyof typeof STATUS_TONES;
export const STATUS_TONE_NAMES = Object.keys(STATUS_TONES) as StatusTone[];
