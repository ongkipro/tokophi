/**
 * One CSV cell. CSV-INJECTION SAFE: a cell a spreadsheet would read as a formula (`=`, `+`, `-`, `@`, or a
 * leading tab / carriage return) gets a leading apostrophe, the OWASP recommendation. Affiliate names,
 * codes and the seller's payment note are typed by people outside this store, so they are untrusted.
 * Numbers are written as numbers (a negative amount cannot occur: CHECK `commission_idr >= 0`).
 */
export function csvCell(v: string | number | null | undefined): string {
  if (v == null) return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
