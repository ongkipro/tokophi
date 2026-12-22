// Laporan Transaksi CSV (FIN-REPORT-1220) — the PURE half. The read is `getFinanceReportAll`; this only
// turns report rows into a file, so it is tested without a database (`finance-report-csv.test.ts`).
//
// RFC 4180: CRLF line ends, a header row, `"` doubled inside quoted cells. UTF-8 BOM so Excel reads it as
// UTF-8. IDR as plain integers (no "Rp", no thousands dots — a spreadsheet must be able to sum it). Dates in
// WIB. Formula-injection safe through `csvCell` (shared with the affiliate export): buyer-typed text never
// reaches this file today, but order numbers and labels go through the same door anyway.
import { csvCell } from "@tokophi/lib/csv";
import {
  ARM_LABEL,
  DANA_LABEL,
  DESTINATION_LABEL,
  METHOD_LABEL,
  type ReportRow,
} from "@/lib/data/finance-report-model";

export { csvCell };

const STATUS_LABEL: Record<string, string> = {
  baru: "Baru",
  diproses: "Diproses",
  dikirim: "Dikirim",
  selesai: "Selesai",
  batal: "Batal",
  retur: "Retur",
};

export const FINANCE_CSV_HEADER = [
  "Nomor pesanan",
  "Tanggal pesanan (WIB)",
  "Tanggal dibayar (WIB)",
  "Status pesanan",
  "Status dana",
  "Dihitung di total terkumpul",
  "Data",
  "Metode pembayaran",
  "Dana masuk ke",
  "Barang (Rp)",
  "Diskon barang (Rp)",
  "Diskon ongkir (Rp)",
  "Diskon gabungan data lama (Rp)",
  "PPN total (Rp)",
  "PPN ditambahkan (Rp)",
  "Ongkir dibebankan (Rp)",
  "Biaya COD dibayar pembeli (Rp)",
  "Total dibayar pembeli (Rp)",
  "Biaya admin pembayaran (Rp)",
  "Hak Seller (Rp)",
  "Ongkir kurir perkiraan (Rp)",
  "Biaya COD Mengantar perkiraan (Rp)",
  "Hasil bersih perkiraan (Rp)",
  "Affiliate",
  "Kode affiliate",
  "Dasar komisi (Rp)",
  "Komisi affiliate (Rp)",
  "Status komisi",
  "HPP (Rp)",
  "Sumber HPP",
  "Margin kotor perkiraan (Rp)",
];

/** `2026-11-14 09:05` in WIB — sortable, and what the Seller's own calendar says. */
export const wibStamp = (v: Date | null) =>
  v
    ? new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      }).format(v)
    : "";

const HPP_SOURCE = { snapshot: "Modal saat pesanan", estimasi: "Estimasi (modal saat ini)", unknown: "Modal belum diisi" } as const;
const COMMISSION_LABEL: Record<string, string> = { pending: "Belum dibayar", dibayar: "Sudah dibayar", batal: "Batal" };

/** One row's cells, in header order. `null` → empty cell (the "—" of a file). */
export function financeCsvCells(r: ReportRow): (string | number | null)[] {
  const split = r.arm !== "lama";
  return [
    r.number,
    wibStamp(r.placedAt),
    wibStamp(r.paidAt),
    STATUS_LABEL[r.status] ?? r.status,
    DANA_LABEL[r.dana],
    r.collected ? "Ya" : "Tidak",
    ARM_LABEL[r.arm] ?? "Lengkap",
    r.method ? (METHOD_LABEL[r.method] ?? r.method) : null,
    r.destination === "tidak_diketahui" ? null : DESTINATION_LABEL[r.destination],
    r.subtotal,
    split ? r.goodsDiscount : null,
    split ? r.shippingDiscount : null,
    split ? null : r.discount,
    r.tax,
    r.taxAdded,
    r.shippingCharged,
    r.codFee,
    r.total,
    r.adminFee,
    r.entitlement,
    r.shippingDeductionEst,
    r.codDeductionEst,
    r.netEst,
    r.affiliateName,
    r.affiliateCode,
    r.commissionBase,
    r.commission,
    r.commissionStatus ? (COMMISSION_LABEL[r.commissionStatus] ?? r.commissionStatus) : null,
    r.hpp,
    HPP_SOURCE[r.hppState],
    r.margin,
  ];
}

export function financeCsv(rows: ReportRow[]): string {
  const lines = [FINANCE_CSV_HEADER.map(csvCell).join(",")];
  for (const r of rows) lines.push(financeCsvCells(r).map(csvCell).join(","));
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}
