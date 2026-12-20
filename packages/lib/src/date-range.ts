// Calendar-day arithmetic for the date-range picker (Dashboard, Analitik, Saldo, Bantuan).
//
// Every value is a `YYYY-MM-DD` MERCHANT day (WIB, the same day `lib/data/day-bucket.ts` buckets
// by). Days are parsed and printed in UTC on purpose: a `YYYY-MM-DD` read as UTC midnight and
// printed in UTC is the same calendar day in every browser, so the server and the client agree
// and a shopper west of UTC never sees "30 Nov" for 1 December. Pure: no `Date.now()` here; the
// caller passes `today` (from the server, so SSR and hydration match).

export type PresetKey = "today" | "yesterday" | "7d" | "14d" | "28d" | "30d" | "90d" | "week" | "lastweek" | "month" | "lastmonth";

export const RANGE_OPTIONS: { key: PresetKey; label: string }[] = [
  { key: "today", label: "Hari ini" },
  { key: "yesterday", label: "Kemarin" },
  { key: "7d", label: "7 Hari Terakhir" },
  { key: "14d", label: "14 Hari Terakhir" },
  { key: "28d", label: "28 Hari Terakhir" },
  { key: "30d", label: "30 Hari Terakhir" },
  { key: "90d", label: "90 Hari Terakhir" },
  { key: "week", label: "Minggu Ini" },
  { key: "lastweek", label: "Minggu Lalu" },
  { key: "month", label: "Bulan Ini" },
  { key: "lastmonth", label: "Bulan Lalu" },
];

export const presetLabel = (k: PresetKey) => RANGE_OPTIONS.find((r) => r.key === k)?.label ?? k;

export type DaySpan = { from: string; to: string };

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
export const isIsoDay = (d: unknown): d is string => typeof d === "string" && ISO_DAY.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));

const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const iso = (t: Date) => t.toISOString().slice(0, 10);

export function addDays(d: string, n: number): string {
  const t = asDate(d);
  t.setUTCDate(t.getUTCDate() + n);
  return iso(t);
}

/** Monday = 0 … Sunday = 6. Indonesian weeks start on Monday (Senin). */
export function weekdayMon(d: string): number {
  return isIsoDay(d) ? (asDate(d).getUTCDay() + 6) % 7 : 0;
}

/** Number of days `from..to`, both ends included. */
export function spanLength(s: DaySpan): number {
  return Math.round((asDate(s.to).getTime() - asDate(s.from).getTime()) / 86_400_000) + 1;
}

/** The merchant's (WIB) calendar day of an instant: the one place a wall clock becomes a day. */
const wibDayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" });
export const wibDay = (at: Date | string | number): string => wibDayFmt.format(new Date(at));

/** The days a preset covers, counted back from `today` (inclusive). */
export function presetSpan(key: PresetKey, today: string): DaySpan {
  const wd = weekdayMon(today);
  const monthStart = `${today.slice(0, 7)}-01`;
  switch (key) {
    case "today": return { from: today, to: today };
    case "yesterday": { const y = addDays(today, -1); return { from: y, to: y }; }
    case "7d": return { from: addDays(today, -6), to: today };
    case "14d": return { from: addDays(today, -13), to: today };
    case "28d": return { from: addDays(today, -27), to: today };
    case "30d": return { from: addDays(today, -29), to: today };
    case "90d": return { from: addDays(today, -89), to: today };
    case "week": return { from: addDays(today, -wd), to: today };
    case "lastweek": return { from: addDays(today, -wd - 7), to: addDays(today, -wd - 1) };
    case "month": return { from: monthStart, to: today };
    case "lastmonth": {
      const end = addDays(monthStart, -1);
      return { from: `${end.slice(0, 7)}-01`, to: end };
    }
  }
}

/** The first preset (in menu order) that covers exactly `span`, or null — so a URL that only
 *  carries two dates still reads "30 Hari Terakhir" in the picker, like Ads Manager does. */
export function matchPreset(span: DaySpan, today: string, keys: readonly PresetKey[] = RANGE_OPTIONS.map((r) => r.key)): PresetKey | null {
  for (const k of keys) {
    const p = presetSpan(k, today);
    if (p.from === span.from && p.to === span.to) return k;
  }
  return null;
}

const dayFmt = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const dayMonthFmt = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
const monthFmt = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" });
const longDayFmt = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** "5 Des 2026" · "1 Des – 20 Des 2026" · "28 Des 2026 – 3 Jan 2027". */
export function formatSpan(from: string, to: string): string {
  if (from === to) return dayFmt.format(asDate(from));
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return `${(sameYear ? dayMonthFmt : dayFmt).format(asDate(from))} – ${dayFmt.format(asDate(to))}`;
}

export const formatMonth = (ym: string) => monthFmt.format(asDate(`${ym}-01`));
export const formatLongDay = (d: string) => longDayFmt.format(asDate(d));

/** `"2026-08" + (-1)` → `"2026-07"`. Pure string/int arithmetic. */
export function shiftMonth(ym: string, by: number): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return "";
  const [y, m] = ym.split("-").map(Number);
  const t = y * 12 + (m - 1) + by;
  return `${String(Math.floor(t / 12)).padStart(4, "0")}-${String((t % 12) + 1).padStart(2, "0")}`;
}

/** A month as weeks of 7 cells (Monday first); `null` pads the days outside the month. */
export function monthGrid(ym: string): (string | null)[][] {
  const first = `${ym}-01`;
  const [y, m] = ym.split("-").map(Number);
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: weekdayMon(first) }, () => null);
  for (let i = 0; i < daysIn; i++) cells.push(addDays(first, i));
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}
