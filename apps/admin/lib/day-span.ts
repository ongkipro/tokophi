import { addDays, isIsoDay, presetSpan, spanLength, type DaySpan } from "@tokophi/lib/date-range";

// The `?dari=&sampai=` period parser shared by Keuangan → Penghasilan and Laporan Transaksi, so two
// pages that a Seller reconciles against each other can never read the same URL as different days.
// Pure (no `server-only`): `today` is passed in by the server page (`wibDay(new Date())`), never derived here.

/** Longest span one request may draw (one row per day): a year and a day covers any "this year". */
export const MAX_SPAN_DAYS = 366;

/** `?dari=&sampai=` (WIB days) → the span; the older `?hari=7|30|90` links keep working; else 30 hari. */
export function pickSpan(sp: { dari?: string; sampai?: string; hari?: string }, today: string): DaySpan {
  if (isIsoDay(sp.dari) && isIsoDay(sp.sampai) && sp.dari <= sp.sampai && sp.sampai <= today) {
    // Longer than the cap → the LAST `MAX_SPAN_DAYS` of it, never a silent fall back to 30 hari.
    return spanLength({ from: sp.dari, to: sp.sampai }) <= MAX_SPAN_DAYS
      ? { from: sp.dari, to: sp.sampai }
      : { from: addDays(sp.sampai, -(MAX_SPAN_DAYS - 1)), to: sp.sampai };
  }
  const legacy = ({ "7": "7d", "30": "30d", "90": "90d" } as const)[sp.hari as "7" | "30" | "90"];
  return presetSpan(legacy ?? "30d", today);
}
