// The CSV of Laporan: one row per order. IDR as plain integers so a spreadsheet can sum them; text goes through
// `csvCell`, because store names, codes and UTM values are typed by other people.
import { csvCell } from "@tokophi/lib/csv";
import { wibDay } from "@tokophi/lib/date-range";
import type { ExportRow } from "../data/report";
import { STATE_LABEL } from "./view";

export const REPORT_CSV_HEADER = ["tanggal", "pesanan", "toko", "kode", "asal", "link_promosi", "utm_source", "utm_campaign", "nilai_barang", "tarif", "komisi", "status", "tanggal_dibayar"];

/** UTF-8 with a BOM (Excel), CRLF line ends. */
export function reportCsv(rows: readonly ExportRow[]): string {
  const lines = rows.map((r) => [
    r.day, r.orderNumber, r.storeName, r.code, r.source, r.linkName, r.utmSource, r.utmCampaign,
    r.baseIdr, r.rateNote, r.commissionIdr, STATE_LABEL[r.state].text, r.paidAt ? wibDay(r.paidAt) : null,
  ]);
  return "\ufeff" + [REPORT_CSV_HEADER, ...lines].map((l) => l.map(csvCell).join(",") + "\r\n").join("");
}
