// The date range of a page, read from `?dari=YYYY-MM-DD&sampai=YYYY-MM-DD` (WIB days, both included). The URL is the
// state: every list, chart and CSV link of a page carries the same two values. Junk falls back, it never errors.
import { addDays, isIsoDay, presetSpan, spanLength, wibDay, type DaySpan } from "@tokophi/lib/date-range";

/** Longest range one report may cover: a year plus a day. */
export const RANGE_MAX_DAYS = 366;

export const todayWib = (): string => wibDay(new Date());

/** The valid span in the URL, or null when there is none. */
export function spanInUrl(q: URLSearchParams, today: string): DaySpan | null {
  const from = q.get("dari");
  const to = q.get("sampai");
  if (!isIsoDay(from) || !isIsoDay(to) || from > to || to > today) return null;
  const span = { from, to };
  return spanLength(span) > RANGE_MAX_DAYS ? { from: addDays(to, 1 - RANGE_MAX_DAYS), to } : span;
}

/** Same, with the last 30 days as the default. */
export const spanFromUrl = (q: URLSearchParams, today: string): DaySpan => spanInUrl(q, today) ?? presetSpan("30d", today);

/** The equally long period right before `span`. */
export function previousSpan(span: DaySpan): DaySpan {
  const n = spanLength(span);
  return { from: addDays(span.from, -n), to: addDays(span.from, -1) };
}

/** `path?…` from the parts that are set. */
export function hrefWith(path: string, parts: Record<string, string | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(parts)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}
