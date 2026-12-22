import { DateRangePicker, type PickedRange } from "@tokophi/ui/admin/date-range-picker";
import { matchPreset, type DaySpan } from "@tokophi/lib/date-range";

/** The shared picker, kept in the URL: applying a range reloads the page with `?dari=&sampai=`, other filters stay. */
export default function RangeFilter({ span, today, allowAllTime = false }: { span: DaySpan | null; today: string; allowAllTime?: boolean }) {
  const preset = span && matchPreset(span, today);
  const value: PickedRange = !span ? { preset: "all", span: null } : preset ? { preset, span } : { preset: null, span };
  return (
    <DateRangePicker
      value={value}
      today={today}
      allowAllTime={allowAllTime}
      note="menurut tanggal pesanan"
      onApply={(v) => {
        const url = new URL(location.href);
        url.searchParams.delete("page");
        if (v.span) {
          url.searchParams.set("dari", v.span.from);
          url.searchParams.set("sampai", v.span.to);
        } else {
          url.searchParams.delete("dari");
          url.searchParams.delete("sampai");
        }
        location.assign(url);
      }}
    />
  );
}
