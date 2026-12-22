import { describe, expect, it } from "vitest";
import { csvCell, financeCsv, FINANCE_CSV_HEADER, wibStamp } from "./finance-report-csv";
import { toReportRow, type RawReportRow } from "@/lib/data/finance-report-model";

// Laporan Transaksi CSV encoder: RFC 4180 quoting, formula-injection prefix, IDR as plain integers,
// WIB stamps, "—" as an empty cell (never 0).

const raw = (over: Partial<RawReportRow> = {}): RawReportRow => ({
  orderId: "00000000-0000-0000-0000-000000000001",
  number: "TP-0001",
  placedAt: new Date("2026-12-19T17:30:00Z"), // 00:30 WIB on the 20th
  day: "2026-12-20",
  status: "selesai",
  financialStatus: "dibayar",
  shippingProvider: "mengantar",
  hasFinancials: true,
  subtotal: 1_250_000,
  discount: 50_000,
  shippingList: 20_000,
  tax: 0,
  total: 1_220_000,
  goodsDiscount: 50_000,
  shippingDiscount: 0,
  includedTax: 0,
  codFee: 0,
  shippingCharged: 20_000,
  entitlement: 1_220_000,
  shippingDeductionEst: 18_000,
  codDeductionEst: 0,
  netEst: 1_202_000,
  method: "transfer",
  provider: "manual",
  adminFee: 0,
  paidAt: new Date("2026-12-20T02:05:00Z"),
  viaLedger: false,
  commission: null,
  commissionStatus: null,
  commissionBase: null,
  commissionRate: null,
  commissionEligible: false,
  commissionReady: false,
  affiliateId: null,
  affiliateName: null,
  affiliateCode: null,
  hppSum: 600_000,
  lines: 1,
  linesUnknownCost: 0,
  linesFallbackCost: 0,
  ...over,
});

describe("csvCell", () => {
  it("quotes commas, quotes and newlines (RFC 4180), doubling inner quotes", () => {
    expect(csvCell('Kaos "Polos", Hitam')).toBe('"Kaos ""Polos"", Hitam"');
    expect(csvCell("baris\nbaru")).toBe('"baris\nbaru"');
    expect(csvCell("biasa")).toBe("biasa");
  });
  it("prefixes an apostrophe to a cell a spreadsheet would run as a formula", () => {
    for (const v of ["=HYPERLINK(\"x\")", "+62812", "-1+1", "@SUM(A1)"]) expect(csvCell(v).replace(/^"/, "")).toMatch(/^'/);
  });
  it("writes numbers as plain integers and null as an empty cell", () => {
    expect(csvCell(1_220_000)).toBe("1220000");
    expect(csvCell(-5_000)).toBe("-5000"); // a NUMBER is never a formula; only text is prefixed
    expect(csvCell(null)).toBe("");
  });
});

describe("financeCsv", () => {
  it("BOM, a header row, CRLF line ends, one line per row", () => {
    const out = financeCsv([toReportRow(raw()), toReportRow(raw({ number: "TP-0002" }))]);
    expect(out.startsWith("\uFEFF")).toBe(true);
    const lines = out.slice(1).split("\r\n");
    expect(lines[0].split(",")).toHaveLength(FINANCE_CSV_HEADER.length);
    expect(lines).toHaveLength(4); // header + 2 rows + trailing empty after the final CRLF
    expect(lines[3]).toBe("");
  });
  it("IDR as integers, WIB dates, and an unknown HPP as an empty cell rather than 0", () => {
    const row = financeCsv([toReportRow(raw({ linesUnknownCost: 1, hppSum: 0 }))]).slice(1).split("\r\n")[1].split(",");
    const col = (name: string) => row[FINANCE_CSV_HEADER.indexOf(name)];
    expect(col("Tanggal pesanan (WIB)")).toBe("2026-12-20 00:30");
    expect(col("Tanggal dibayar (WIB)")).toBe("2026-12-20 09:05");
    expect(col("Barang (Rp)")).toBe("1250000");
    expect(col("Hak Seller (Rp)")).toBe("1220000");
    expect(col("HPP (Rp)")).toBe("");
    expect(col("Margin kotor perkiraan (Rp)")).toBe("");
    expect(col("Sumber HPP")).toBe("Modal belum diisi");
    expect(col("Dana masuk ke")).toBe("Rekening bank Seller");
  });
  it("a legacy row puts the combined discount in its own column and leaves the split empty", () => {
    const row = financeCsv([toReportRow(raw({ hasFinancials: false, goodsDiscount: null, shippingDiscount: null }))]).slice(1).split("\r\n")[1].split(",");
    expect(row[FINANCE_CSV_HEADER.indexOf("Diskon barang (Rp)")]).toBe("");
    expect(row[FINANCE_CSV_HEADER.indexOf("Diskon gabungan data lama (Rp)")]).toBe("50000");
    expect(row[FINANCE_CSV_HEADER.indexOf("Data")]).toBe("Data lama");
  });
  it("wibStamp of null is empty", () => {
    expect(wibStamp(null)).toBe("");
  });
});
