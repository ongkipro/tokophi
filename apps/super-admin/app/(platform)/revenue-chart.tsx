"use client";

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@tokophi/ui/chart";
import { IDR } from "@tokophi/lib/format";
import type { RevenuePoint } from "@/lib/data";

const config = {
  collected: { label: "Diterima", color: "var(--chart-1)" },
} satisfies ChartConfig;

// Subscription revenue actually COLLECTED per month (paid invoices, PPN-inclusive).
//
// Bars, not an area: this is a set of discrete monthly totals, several of which are legitimately
// zero. An area chart interpolates a smooth line through a month in which nobody paid us — which is
// precisely the flattering fiction the old synthetic MRR curve was drawing.
export function RevenueChart({ data }: { data: RevenuePoint[] }) {
  return (
    <ChartContainer config={config} className="aspect-auto h-full w-full">
      <BarChart data={data} margin={{ left: 4, right: 8, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" opacity={0.6} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={8} fontSize={12} />
        <YAxis hide domain={[0, "dataMax"]} />
        <ChartTooltip
          cursor={{ fill: "var(--muted)", opacity: 0.5 }}
          content={
            <ChartTooltipContent
              formatter={(value, _name, item) => (
                <span className="flex w-full justify-between gap-3">
                  <span className="text-muted-foreground">{config.collected.label}</span>
                  <span className="font-mono font-medium tabular-nums">
                    {IDR(Number(value))} · {(item?.payload as RevenuePoint | undefined)?.invoices ?? 0} tagihan
                  </span>
                </span>
              )}
            />
          }
        />
        <Bar dataKey="collected" fill="var(--color-collected)" radius={[6, 6, 0, 0]} maxBarSize={44} />
      </BarChart>
    </ChartContainer>
  );
}
