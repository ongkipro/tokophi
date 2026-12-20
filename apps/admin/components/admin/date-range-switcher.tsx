"use client";
import { DateRangePicker, type PickedRange } from "@tokophi/ui/admin/date-range-picker";
import { customRange, parseCustom, rangeSpan, seriesWindow, type RangeKey } from "@/lib/data/dashboard";
import { RANGE_OPTIONS, formatSpan, presetSpan, type PresetKey } from "@tokophi/lib/date-range";

// 90 days is left out here: its comparison period lies outside the 120 loaded days, so every
// delta would read "—". Saldo and Bantuan offer it.
const PRESETS = RANGE_OPTIONS.map((r) => r.key).filter((k) => k !== "90d");
import type { DayPoint } from "@/lib/types/domain";

/**
 * Dashboard / Analitik range control. The series (`getDailyStats`, dense, ending TODAY) is the
 * selectable window: its last day is today and its first is as far back as a figure exists, so
 * the calendar cannot offer a day the numbers do not cover.
 */
export function DateRangeSwitcher({ value, onChange, days }: { value: RangeKey; onChange: (k: RangeKey) => void; days: DayPoint[] }) {
  const win = seriesWindow(days);
  if (!win) return null;
  const today = win.max;
  const custom = parseCustom(value);
  const picked: PickedRange = custom
    ? { preset: null, span: custom }
    : { preset: value as PresetKey, span: rangeSpan(days, value) ?? presetSpan(value as PresetKey, today) };
  return (
    <DateRangePicker
      value={picked}
      today={today}
      presets={PRESETS}
      min={win.min}
      max={win.max}
      note={`data sejak ${formatSpan(win.min, win.min)}`}
      onApply={(v) => {
        if (v.preset === "all") return;
        onChange(v.preset ?? customRange(v.span.from, v.span.to));
      }}
    />
  );
}
