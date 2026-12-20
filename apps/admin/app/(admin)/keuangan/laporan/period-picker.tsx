"use client";
import { usePathname, useRouter } from "next/navigation";
import { DateRangePicker, type PickedRange } from "@tokophi/ui/admin/date-range-picker";
import type { DaySpan, PresetKey } from "@tokophi/lib/date-range";

// Same contract as Penghasilan's picker: the period lives in the URL (`dari`/`sampai`, WIB days) and the
// server re-queries. Changing the period drops `hal` — page 3 of another range is a different list.
export function ReportPeriodPicker({ span, preset, today }: { span: DaySpan; preset: PresetKey | null; today: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const value: PickedRange = { preset, span };
  return (
    <DateRangePicker
      align="start"
      today={today}
      value={value}
      note="menurut tanggal pesanan"
      onApply={(v) => {
        if (!v.span) return;
        router.push(`${pathname}?dari=${v.span.from}&sampai=${v.span.to}`, { scroll: false });
      }}
    />
  );
}
