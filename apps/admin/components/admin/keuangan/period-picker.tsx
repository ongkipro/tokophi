"use client";
import { usePathname, useRouter } from "next/navigation";
import { DateRangePicker, type PickedRange } from "@tokophi/ui/admin/date-range-picker";
import type { DaySpan, PresetKey } from "@tokophi/lib/date-range";

// The period of Penghasilan, Laporan and Invoice Komisi. It lives in the URL (`dari`/`sampai`, WIB days), so a
// shared link opens the same days, and the server re-queries. A new period drops `hal`: another range, another list.
export function PeriodPicker({ span, preset, today }: { span: DaySpan; preset: PresetKey | null; today: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const value: PickedRange = { preset, span };
  return (
    <DateRangePicker
      align="start"
      today={today}
      value={value}
      onApply={(v) => {
        if (!v.span) return;
        router.push(`${pathname}?dari=${v.span.from}&sampai=${v.span.to}`, { scroll: false });
      }}
    />
  );
}
