// The rule of a customer segment (G-20), stored in `customer_segments.rule`. Pure: the form, the server action and the
// query all read it through `parseSegmentRule`, so a stored value nobody checked never reaches SQL.
import { IDR, num } from "@tokophi/lib/format";

export type SegmentRule = {
  /** Orders that are not cancelled, inclusive bounds. */
  minOrders?: number;
  maxOrders?: number;
  /** Total paid for those orders, in rupiah. */
  minSpent?: number;
  /** Last order at most / at least this many days ago. */
  activeDays?: number;
  idleDays?: number;
  /** Part of the city name on the customer. */
  city?: string;
};

const MAX = { minOrders: 1_000_000, maxOrders: 1_000_000, minSpent: 1_000_000_000_000, activeDays: 3650, idleDays: 3650 } as const;

/** Keep the known, valid fields; null when none is left (a note without a rule). */
export function parseSegmentRule(v: unknown): SegmentRule | null {
  if (!v || typeof v !== "object") return null;
  const src = v as Record<string, unknown>;
  const out: SegmentRule = {};
  for (const k of Object.keys(MAX) as (keyof typeof MAX)[]) {
    const n = src[k];
    if (typeof n === "number" && Number.isInteger(n) && n >= (k === "maxOrders" ? 0 : 1) && n <= MAX[k]) out[k] = n;
  }
  if (typeof src.city === "string" && src.city.trim()) out.city = src.city.trim().slice(0, 80);
  return Object.keys(out).length ? out : null;
}

/** Why a rule can never match anyone, or null. */
export function segmentRuleError(r: SegmentRule | null): string | null {
  if (!r) return null;
  if (r.minOrders != null && r.maxOrders != null && r.minOrders > r.maxOrders) return "Jumlah pesanan minimal lebih besar dari maksimal.";
  if (r.activeDays != null && r.idleDays != null && r.idleDays >= r.activeDays) return "Batas hari tidak belanja harus lebih kecil dari batas hari terakhir belanja.";
  if (r.maxOrders === 0 && (r.minSpent != null || r.activeDays != null || r.idleDays != null)) return "Pelanggan tanpa pesanan tidak punya total atau tanggal belanja.";
  return null;
}

/** The rule in words, one condition per item; a customer must meet all of them. */
export function describeRule(r: SegmentRule): string[] {
  const out: string[] = [];
  if (r.maxOrders === 0) out.push("Belum pernah pesan");
  else if (r.minOrders != null && r.maxOrders != null) out.push(r.minOrders === r.maxOrders ? `${num(r.minOrders)} pesanan` : `${num(r.minOrders)}–${num(r.maxOrders)} pesanan`);
  else if (r.minOrders != null) out.push(`Minimal ${num(r.minOrders)} pesanan`);
  else if (r.maxOrders != null) out.push(`Maksimal ${num(r.maxOrders)} pesanan`);
  if (r.minSpent != null) out.push(`Belanja minimal ${IDR(r.minSpent)}`);
  if (r.activeDays != null) out.push(`Belanja dalam ${num(r.activeDays)} hari terakhir`);
  if (r.idleDays != null) out.push(`Tidak belanja ${num(r.idleDays)} hari atau lebih`);
  if (r.city) out.push(`Kota: ${r.city}`);
  return out;
}
