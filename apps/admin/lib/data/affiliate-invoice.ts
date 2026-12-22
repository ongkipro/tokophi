import "server-only";
import { and, eq } from "drizzle-orm";
import { schema } from "@tokophi/db";
import type { DaySpan } from "@tokophi/lib/date-range";
import { withCurrentTenant, type Tx } from "@/lib/tenant";
import { commissionState, type CommissionState } from "@/lib/commission-state";
import { financeReportRows } from "@/lib/data/finance-report";
import { isUuid } from "@/lib/uuid";

export type AffiliateInvoiceLine = { number: string; day: string; base: number; rate: string | null; commission: number; state: CommissionState };

/** Σ over the lines; a `batal` commission counts nowhere. `commission = dibayar + ditahan + siap`. */
export function invoiceTotals(lines: AffiliateInvoiceLine[]) {
  const t = { orders: 0, base: 0, commission: 0, dibayar: 0, ditahan: 0, siap: 0 };
  for (const l of lines) {
    if (l.state === "batal") continue;
    t.orders++;
    t.base += l.base;
    t.commission += l.commission;
    t[l.state === "dibayar" || l.state === "siap" ? l.state : "ditahan"] += l.commission;
  }
  return t;
}

/** One affiliate's orders in the period, from the same rows as Laporan Transaksi. Null = not this store's affiliate. */
export async function affiliateInvoice(db: Tx, storeId: string, id: string, span: DaySpan) {
  if (!isUuid(id)) return null;
  const a = schema.affiliates;
  const [aff] = await db
    .select({ name: a.name, code: a.code, bankName: a.bankName, bankAccount: a.bankAccount, bankHolder: a.bankHolder })
    .from(a)
    .where(and(eq(a.id, id), eq(a.storeId, storeId)))
    .limit(1);
  if (!aff) return null;
  const [store] = await db.select({ name: schema.stores.name }).from(schema.stores).where(eq(schema.stores.id, storeId)).limit(1);
  const lines: AffiliateInvoiceLine[] = (await financeReportRows(db, storeId, span))
    .filter((r) => r.affiliateId === id)
    .map((r) => ({
      number: r.number,
      day: r.day,
      base: r.commissionBase ?? 0,
      rate: r.commissionRate,
      commission: r.commission ?? 0,
      state: commissionState({ status: r.commissionStatus as "pending" | "dibayar" | "batal", isReady: r.commissionReady, hasEligibleAt: r.commissionEligible }),
    }));
  return {
    storeName: store?.name ?? "",
    name: aff.name,
    code: aff.code,
    bank: [aff.bankName, aff.bankAccount, aff.bankHolder && `a.n. ${aff.bankHolder}`].filter(Boolean).join(" ") || null,
    lines,
    totals: invoiceTotals(lines),
  };
}

export const getAffiliateInvoice = (id: string, span: DaySpan) => withCurrentTenant((db, storeId) => affiliateInvoice(db, storeId, id, span));
