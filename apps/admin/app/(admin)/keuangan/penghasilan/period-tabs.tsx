"use client";
import { usePathname, useRouter } from "next/navigation";
import { DateRangePicker, type PickedRange } from "@tokophi/ui/admin/date-range-picker";
import type { DaySpan, PresetKey } from "@tokophi/lib/date-range";

// The period picker. In the URL, not in state: a seller who bookmarks or shares a period must get
// the same days back, and the server re-queries rather than the browser re-filtering — the same
// rule the Pesanan list follows. Both ends go into the URL (`dari`/`sampai`, WIB days).
export function PeriodTabs({ span, preset, today }: { span: DaySpan; preset: PresetKey | null; today: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const value: PickedRange = { preset, span };
  return (
    <DateRangePicker
      align="start"
      today={today}
      value={value}
      note="pesanan yang sudah dibayar"
      onApply={(v) => {
        if (!v.span) return;
        router.push(`${pathname}?dari=${v.span.from}&sampai=${v.span.to}`, { scroll: false });
      }}
    />
  );
}
