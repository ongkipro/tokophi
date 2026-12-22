"use client";
// One date-range picker for every screen that filters by day (Seller: Dashboard, Analitik, Saldo,
// Penghasilan, Bantuan, Affiliate export; usable by Super Admin), shaped after the Ads Manager picker sellers already know: presets on the left,
// ONE month on the right, only the WIB clock in the footer (owner 2026-12-22: smaller, less text), and
// nothing applies until "Perbarui". Phones get a full-width bottom sheet with the presets as chips.
//
// Days are merchant (WIB) `YYYY-MM-DD` strings throughout; `today` comes from the server so the
// first render matches hydration (no `new Date()` in a render path).
import * as React from "react";
import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "../ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { cn } from "../../lib/utils";
import {
  RANGE_OPTIONS, formatLongDay, formatMonth, formatSpan, matchPreset, monthGrid, presetLabel, presetSpan,
  shiftMonth, type DaySpan, type PresetKey,
} from "@tokophi/lib/date-range";

/** What the picker hands back: a preset, an explicit span, or (when allowed) every day. */
export type PickedRange = { preset: PresetKey; span: DaySpan } | { preset: null; span: DaySpan } | { preset: "all"; span: null };

const WEEKDAYS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

export function pickedLabel(v: PickedRange): string {
  if (v.preset === "all") return "Semua waktu";
  if (v.preset) return presetLabel(v.preset);
  return formatSpan(v.span.from, v.span.to);
}

// en-GB for "17:55": id-ID writes a 24-hour time with a dot.
const wibTime = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Jakarta" });
const wibDate = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "Asia/Jakarta" });
const wibNow = () => {
  const now = new Date();
  return `${wibDate.format(now)} · ${wibTime.format(now)}`;
};
const everySecond = (tick: () => void) => {
  const t = setInterval(tick, 1000);
  return () => clearInterval(t);
};

/** The merchant's clock, so "Hari ini" is never in doubt. Empty on the server: the popup only exists in the browser. */
function WibClock() {
  const now = React.useSyncExternalStore(everySecond, wibNow, () => "");
  return (
    <div className="flex items-center gap-2 text-xs whitespace-nowrap text-muted-foreground max-sm:justify-center">
      <span aria-hidden className="relative flex size-2">
        <span className="absolute inset-0 rounded-full bg-success opacity-60 motion-safe:animate-ping" />
        <span className="relative size-2 rounded-full bg-success" />
      </span>
      <span><span className="font-medium text-foreground tabular-nums">{now}</span> WIB · GMT+7</span>
    </div>
  );
}

export function DateRangePicker({
  value,
  onApply,
  today,
  min,
  max,
  presets = RANGE_OPTIONS.map((r) => r.key),
  allowAllTime = false,
  size = "default",
  align = "end",
}: {
  value: PickedRange;
  onApply: (v: PickedRange) => void;
  /** The merchant's today (WIB), from the server. */
  today: string;
  /** First / last selectable day. `max` defaults to today. */
  min?: string;
  max?: string;
  presets?: readonly PresetKey[];
  allowAllTime?: boolean;
  size?: "default" | "sm";
  align?: "start" | "end";
}) {
  const last = max ?? today;
  const [open, setOpen] = React.useState(false);
  const [draft, setDraft] = React.useState<PickedRange>(value);
  // The first click of a custom pick: waiting for the second end.
  const [anchor, setAnchor] = React.useState<string | null>(null);
  const [hover, setHover] = React.useState<string | null>(null);
  // The month shown.
  const [month, setMonth] = React.useState(() => (value.span?.to ?? last).slice(0, 7));

  // Phones show the presets as a scrolling chip row: bring the chosen one into view when the
  // popup mounts (a callback ref, because the portal mounts after `open` flips).
  // Two frames: the positioner lays the popup out after it mounts.
  const chips = React.useCallback((box: HTMLDivElement | null) => {
    if (!box) return;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const el = box.querySelector<HTMLElement>('[aria-checked="true"]');
      if (!el || box.scrollWidth <= box.clientWidth) return;
      box.scrollLeft += el.getBoundingClientRect().left - box.getBoundingClientRect().left - (box.clientWidth - el.clientWidth) / 2;
    }));
  }, []);

  const onOpenChange = (next: boolean) => {
    if (next) {
      setDraft(value);
      setAnchor(null);
      setHover(null);
      setMonth((value.span?.to ?? last).slice(0, 7));
    }
    setOpen(next);
  };

  const choosePreset = (k: PresetKey) => {
    const span = presetSpan(k, today);
    setDraft({ preset: k, span });
    setAnchor(null);
    setMonth(span.to.slice(0, 7));
  };

  const pickDay = (d: string) => {
    if (!anchor) {
      setAnchor(d);
      setDraft({ preset: null, span: { from: d, to: d } });
      return;
    }
    const span = anchor <= d ? { from: anchor, to: d } : { from: d, to: anchor };
    setAnchor(null);
    // A span that happens to equal a preset is shown as that preset, as Ads Manager does.
    const p = matchPreset(span, today, presets);
    setDraft(p ? { preset: p, span } : { preset: null, span });
  };

  // The span the calendar paints: while the second end is being chosen, follow the pointer.
  const painted: DaySpan | null =
    anchor && hover ? (anchor <= hover ? { from: anchor, to: hover } : { from: hover, to: anchor }) : draft.span;

  const disabled = (d: string) => d > last || (!!min && d < min);
  const canPrev = !min || month > min.slice(0, 7);
  const canNext = month < last.slice(0, 7);

  const apply = () => {
    onApply(draft);
    setOpen(false);
  };

  const presetItem = (key: PresetKey | "all" | "custom", label: string, active: boolean, onClick?: () => void) => (
    <button
      key={key}
      type="button"
      role="radio"
      aria-checked={active}
      disabled={!onClick}
      onClick={onClick}
      className={cn(
        "flex h-9 shrink-0 items-center rounded-md px-3 text-left text-sm whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        "max-sm:rounded-full max-sm:border max-sm:h-8 sm:h-7 sm:px-2 sm:text-[13px]",
        active ? "bg-primary/10 font-medium text-primary max-sm:border-primary/40" : "hover:bg-muted max-sm:border-border",
        !onClick && "cursor-default",
      )}
    >
      {label}
    </button>
  );

  const renderMonth = (ym: string) => (
    <div className="w-full max-w-[19.25rem] sm:w-56">
      <div className="mb-2 text-center text-sm font-semibold capitalize leading-9 sm:leading-7">{formatMonth(ym)}</div>
      <div role="grid" aria-label={formatMonth(ym)} className="grid grid-cols-7 gap-y-0.5 text-center">
        <div role="row" className="contents">
          {WEEKDAYS.map((w) => (
            <div key={w} role="columnheader" className="pb-1 text-xs font-medium text-muted-foreground">{w}</div>
          ))}
        </div>
        {monthGrid(ym).map((week, wi) => (
          <div key={wi} role="row" className="contents">
            {week.map((d, di) => {
              if (!d) return <div key={di} role="gridcell" />;
              const off = disabled(d);
              const inSpan = !!painted && d >= painted.from && d <= painted.to;
              const isStart = painted?.from === d;
              const isEnd = painted?.to === d;
              const edge = isStart || isEnd;
              return (
                <div
                  key={di}
                  role="gridcell"
                  className={cn(
                    "relative h-11 sm:h-8",
                    inSpan && !(isStart && isEnd) && "bg-primary/10",
                    inSpan && isStart && "rounded-l-full",
                    inSpan && isEnd && "rounded-r-full",
                    inSpan && di === 0 && "rounded-l-md",
                    inSpan && di === 6 && "rounded-r-md",
                  )}
                >
                  <button
                    type="button"
                    disabled={off}
                    aria-label={formatLongDay(d)}
                    aria-pressed={edge}
                    aria-current={d === today ? "date" : undefined}
                    onClick={() => pickDay(d)}
                    onMouseEnter={() => setHover(d)}
                    onFocus={() => setHover(d)}
                    className={cn(
                      "mx-auto block h-11 w-full max-w-11 rounded-full text-center text-sm leading-11 tabular-nums sm:size-8 sm:text-[13px] sm:leading-8 transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                      off ? "cursor-not-allowed text-muted-foreground/40" : !edge && "hover:bg-muted",
                      edge && "bg-primary font-semibold text-primary-foreground",
                      d === today && !edge && "font-semibold text-primary",
                    )}
                  >
                    {Number(d.slice(8))}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        render={
          <Button variant="outline" size={size} className="gap-2" data-date-range-trigger>
            <Calendar aria-hidden className="size-4 text-muted-foreground" />
            <span className="font-medium">{pickedLabel(value)}</span>
            {value.preset !== "all" && value.preset && (
              <span className="hidden text-muted-foreground tabular-nums md:inline">{formatSpan(value.span.from, value.span.to)}</span>
            )}
            <ChevronDown aria-hidden className="size-4 text-muted-foreground" />
          </Button>
        }
      />
      <PopoverContent mobileSheet align={align} className="w-[min(24.5rem,calc(100vw-1rem))]" data-date-range-picker>
        <div className="flex flex-col sm:flex-row">
          {/* presets — a column on desktop, a scrolling chip row on phones */}
          <div
            ref={chips}
            role="radiogroup"
            aria-label="Rentang cepat"
            className="flex gap-1.5 overflow-x-auto border-b p-2 sm:w-36 sm:flex-col sm:gap-0.5 sm:overflow-visible sm:border-r sm:border-b-0"
          >
            {allowAllTime && presetItem("all", "Semua waktu", draft.preset === "all", () => { setDraft({ preset: "all", span: null }); setAnchor(null); })}
            {presets.map((k) => presetItem(k, presetLabel(k), draft.preset === k, () => choosePreset(k)))}
            {presetItem("custom", "Khusus", draft.preset === null)}
          </div>

          <div className="min-w-0 flex-1 p-3">
            <div className="relative flex justify-center" onMouseLeave={() => setHover(null)}>
              <Button
                variant="ghost" size="icon-sm" aria-label="Bulan sebelumnya" disabled={!canPrev}
                onClick={() => setMonth(shiftMonth(month, -1))} className="absolute top-0 left-0"
              >
                <ChevronLeft aria-hidden />
              </Button>
              {renderMonth(month)}
              <Button
                variant="ghost" size="icon-sm" aria-label="Bulan berikutnya" disabled={!canNext}
                onClick={() => setMonth(shiftMonth(month, 1))} className="absolute top-0 right-0"
              >
                <ChevronRight aria-hidden />
              </Button>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2 border-t p-3 sm:flex-row sm:items-center sm:justify-between sm:py-2">
          <WibClock />
          {/* The calendar shows the span; a screen reader hears it. */}
          <div className="sr-only" aria-live="polite">
            {draft.span ? formatSpan(draft.span.from, draft.span.to) : "Semua waktu"}
            {anchor && ", pilih tanggal akhir"}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <Button variant="outline" size="sm" onClick={() => setOpen(false)}>Batal</Button>
            <Button size="sm" onClick={apply}>Perbarui</Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
