"use client";
// One bar per day for a dashboard: a switch between a few figures of the same days, and a table for screen readers.
// Bars, not a line: a day's total is a discrete quantity, and a line would draw values between days that never existed.
import * as React from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { IDR, num } from "@tokophi/lib/format";
import { formatSpan } from "@tokophi/lib/date-range";
import { ChartContainer, ChartTooltip } from "../ui/chart";
import { cn } from "../../lib/utils";

export type DailySeries = { key: string; label: string; unit: "idr" | "count" };

const dayMonth = (iso: string) => formatSpan(iso, iso).replace(/ \d{4}$/, "");
const print = (s: DailySeries, v: number) => (s.unit === "idr" ? IDR(v) : num(v));
const axis = new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 });

export function DailyBars({ days, series, caption }: {
  /** Every day of the period in order, days without a value included. */
  days: ({ day: string } & Record<string, number | string>)[];
  /** The figures the reader can switch between; the first is shown first. */
  series: DailySeries[];
  caption: string;
}) {
  const [key, setKey] = React.useState(series[0]!.key);
  const s = series.find((x) => x.key === key) ?? series[0]!;
  return (
    <figure className="flex min-w-0 flex-col gap-3">
      <div role="group" aria-label="Angka pada grafik" className="flex flex-wrap gap-1">
        {series.map((x) => (
          <button
            key={x.key}
            type="button"
            aria-pressed={x.key === s.key}
            onClick={() => setKey(x.key)}
            className={cn(
              "h-8 rounded-md px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:h-11",
              x.key === s.key ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted",
            )}
          >
            {x.label}
          </button>
        ))}
      </div>
      <ChartContainer config={{ [s.key]: { label: s.label, color: "var(--primary)" } }} className="aspect-auto h-56 w-full" aria-hidden>
        <BarChart data={days} margin={{ left: 0, right: 4, top: 8 }}>
          <CartesianGrid vertical={false} strokeDasharray="3 3" opacity={0.5} />
          <XAxis dataKey="day" tickFormatter={dayMonth} tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} />
          <YAxis width={44} allowDecimals={false} tickLine={false} axisLine={false} tickFormatter={(v) => axis.format(Number(v))} />
          <ChartTooltip
            content={({ active, payload }) => {
              const d = payload?.[0]?.payload as (typeof days)[number] | undefined;
              if (!active || !d) return null;
              return (
                <div className="flex min-w-36 flex-col gap-1 rounded-lg bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg">
                  <span className="font-medium">{formatSpan(d.day, d.day)}</span>
                  {series.map((x) => (
                    <span key={x.key} className="flex justify-between gap-4">
                      <span className="text-muted-foreground">{x.label}</span>
                      <span className="font-medium tabular-nums">{print(x, Number(d[x.key] ?? 0))}</span>
                    </span>
                  ))}
                </div>
              );
            }}
          />
          <Bar dataKey={s.key} fill="var(--primary)" radius={[3, 3, 0, 0]} maxBarSize={40} isAnimationActive={false} />
        </BarChart>
      </ChartContainer>
      <figcaption className="sr-only">
        {caption}
        <table>
          <thead><tr><th scope="col">Tanggal</th>{series.map((x) => <th key={x.key} scope="col">{x.label}</th>)}</tr></thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.day}><th scope="row">{formatSpan(d.day, d.day)}</th>{series.map((x) => <td key={x.key}>{print(x, Number(d[x.key] ?? 0))}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </figcaption>
    </figure>
  );
}
