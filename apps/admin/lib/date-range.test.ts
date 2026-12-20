import { describe, expect, it } from "vitest";
import { formatSpan, matchPreset, monthGrid, presetSpan, spanLength, weekdayMon, wibDay } from "@tokophi/lib/date-range";
import { customRange, getSummary, parseCustom, rangeLabel, rangeSpan } from "./data/dashboard";
import type { DayPoint } from "@/lib/types/domain";

// 2026-12-20 is a Sunday; Indonesian weeks start on Monday (Senin).
const TODAY = "2026-12-20";

describe("preset spans count back from the merchant's today", () => {
  it("rolling windows include today", () => {
    expect(presetSpan("today", TODAY)).toEqual({ from: TODAY, to: TODAY });
    expect(presetSpan("yesterday", TODAY)).toEqual({ from: "2026-12-19", to: "2026-12-19" });
    expect(presetSpan("7d", TODAY)).toEqual({ from: "2026-12-14", to: TODAY });
    expect(spanLength(presetSpan("30d", TODAY))).toBe(30);
    expect(spanLength(presetSpan("90d", TODAY))).toBe(90);
  });

  it("weeks run Monday to Sunday", () => {
    expect(weekdayMon("2026-12-14")).toBe(0);
    expect(weekdayMon(TODAY)).toBe(6);
    expect(presetSpan("week", TODAY)).toEqual({ from: "2026-12-14", to: TODAY });
    expect(presetSpan("lastweek", TODAY)).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    // On a Monday "this week" is one day, and last week is the full previous Mon–Sun.
    expect(presetSpan("week", "2026-12-14")).toEqual({ from: "2026-12-14", to: "2026-12-14" });
    expect(presetSpan("lastweek", "2026-12-14")).toEqual({ from: "2026-12-07", to: "2026-12-13" });
  });

  it("months cross the year boundary", () => {
    expect(presetSpan("month", "2027-01-05")).toEqual({ from: "2027-01-01", to: "2027-01-05" });
    expect(presetSpan("lastmonth", "2027-01-05")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(presetSpan("lastmonth", "2026-03-10")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });

  it("a picked span equal to a preset reads as that preset", () => {
    expect(matchPreset({ from: "2026-11-21", to: TODAY }, TODAY)).toBe("30d");
    expect(matchPreset({ from: "2026-12-02", to: "2026-12-05" }, TODAY)).toBeNull();
  });
});

describe("calendar days are timezone-proof", () => {
  it("WIB day of an instant: 17:00 UTC is already tomorrow in Jakarta", () => {
    expect(wibDay("2026-12-19T16:59:59Z")).toBe("2026-12-19");
    expect(wibDay("2026-12-19T17:00:00Z")).toBe("2026-12-20");
  });

  it("formats spans without sliding a day", () => {
    expect(formatSpan("2026-12-01", "2026-12-01")).toBe("1 Des 2026");
    expect(formatSpan("2026-12-01", "2026-12-20")).toBe("1 Des – 20 Des 2026");
    expect(formatSpan("2026-12-28", "2027-01-03")).toBe("28 Des 2026 – 3 Jan 2027");
  });

  it("month grid starts on Monday and pads with nulls", () => {
    const g = monthGrid("2026-12"); // 1 Dec 2026 is a Tuesday
    expect(g[0]).toEqual([null, "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
    expect(g.flat().filter(Boolean)).toHaveLength(31);
    expect(g.every((w) => w.length === 7)).toBe(true);
  });
});

/** Dense series ending TODAY, `len` days long, every day selling 1 order of Rp100. */
const series = (len: number): DayPoint[] =>
  Array.from({ length: len }, (_, i) => {
    const t = Date.UTC(2026, 11, 20) - (len - 1 - i) * 86_400_000;
    return { date: new Date(t).toISOString().slice(0, 10), ts: t, sales: 100, orders: 1, uncollected: 0, visitors: 0 };
  });

describe("dashboard custom ranges", () => {
  it("a custom key round-trips and orders its ends", () => {
    const k = customRange("2026-12-10", "2026-12-01");
    expect(parseCustom(k)).toEqual({ from: "2026-12-01", to: "2026-12-10" });
    expect(rangeLabel(k)).toBe("1 Des – 10 Des 2026");
    expect(parseCustom("custom:garbage" as never)).toBeNull();
  });

  it("sums exactly the picked days and compares with as many days before them", () => {
    const s = getSummary(series(121), customRange("2026-12-01", "2026-12-10"));
    expect(s.orders.value).toBe(10);
    expect(s.sales.value).toBe(1000);
    expect(s.orders.delta).toBe(0); // 10 vs the 10 days before: a real, measured "no change"
    expect(s.compareLabel).toBe("10 hari sebelumnya");
  });

  it("a comparison that would start before the loaded data is '—', not a fake drop", () => {
    // 30 loaded days; 30 days picked → the previous 30 are not loaded.
    const s = getSummary(series(30), "30d");
    expect(s.orders.value).toBe(30);
    expect(s.orders.delta).toBeNull();
  });

  it("clamps a span to the loaded window and a span outside it covers nothing", () => {
    const all = series(10); // 2026-12-11 … 2026-12-20
    expect(rangeSpan(all, customRange("2026-11-01", "2026-12-12"))).toEqual({ from: "2026-12-11", to: "2026-12-12" });
    expect(rangeSpan(all, customRange("2025-01-01", "2025-01-31"))).toBeNull();
    expect(getSummary(all, customRange("2025-01-01", "2025-01-31")).orders.value).toBe(0);
  });

  it("week presets on the series match the calendar presets", () => {
    const all = series(121);
    expect(rangeSpan(all, "week")).toEqual(presetSpan("week", TODAY));
    expect(rangeSpan(all, "lastweek")).toEqual(presetSpan("lastweek", TODAY));
    expect(rangeSpan(all, "14d")).toEqual(presetSpan("14d", TODAY));
  });
});
