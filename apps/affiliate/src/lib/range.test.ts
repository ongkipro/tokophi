import { describe, expect, it } from "vitest";
import { hrefWith, previousSpan, spanFromUrl, spanInUrl, RANGE_MAX_DAYS } from "./range";
import { REPORT_CSV_HEADER, reportCsv } from "./report-csv";
import { clicksText } from "./view";

const T = "2026-12-22";
const q = (s: string) => new URLSearchParams(s);

describe("the date range in the URL", () => {
  it("takes two real days and refuses everything else", () => {
    expect(spanInUrl(q("dari=2026-12-01&sampai=2026-12-05"), T)).toEqual({ from: "2026-12-01", to: "2026-12-05" });
    for (const bad of ["", "dari=2026-12-01", "dari=2026-12-05&sampai=2026-12-01", "dari=2026-12-01&sampai=2026-12-23", "dari=x&sampai=y"]) expect(spanInUrl(q(bad), T), bad).toBeNull();
  });
  it("defaults to the last 30 days, caps the length, and compares with the same number of days before", () => {
    expect(spanFromUrl(q(""), T)).toEqual({ from: "2026-11-23", to: T });
    const long = spanFromUrl(q("dari=2020-01-01&sampai=2026-12-22"), T);
    expect(long).toEqual({ from: "2025-12-22", to: T });
    expect(RANGE_MAX_DAYS).toBe(366);
    expect(previousSpan({ from: "2026-12-01", to: "2026-12-05" })).toEqual({ from: "2026-11-26", to: "2026-11-30" });
  });
  it("leaves empty parts out of a link", () => {
    expect(hrefWith("/komisi", { toko: null, state: "siap", dari: undefined })).toBe("/komisi?state=siap");
    expect(hrefWith("/komisi", {})).toBe("/komisi");
  });
});

describe("a click figure", () => {
  const span = { from: "2026-12-01", to: "2026-12-05" };
  it("is unknown before counting began, and a real zero after", () => {
    expect(clicksText(0, span, null)).toBe("—");
    expect(clicksText(0, span, "2026-12-06")).toBe("—");
    expect(clicksText(0, span, "2026-12-05")).toBe("0");
  });
});

describe("reportCsv", () => {
  it("writes plain integers and disarms typed text", () => {
    const csv = reportCsv([{ orderNumber: "PHI-1", day: "2026-12-01", storeName: "=HYPERLINK(1)", code: "SARI", source: "link", linkName: "A, B", utmSource: "instagram", utmCampaign: null, baseIdr: 100_000, rateNote: "10%", commissionIdr: 10_000, state: "siap", paidAt: null }]);
    const [head, row, end] = csv.split("\r\n");
    expect(head).toBe("\ufeff" + REPORT_CSV_HEADER.join(","));
    expect(row).toBe(`2026-12-01,PHI-1,'=HYPERLINK(1),SARI,link,"A, B",instagram,,100000,10%,10000,Siap dibayar,`);
    expect(end).toBe("");
  });
});
