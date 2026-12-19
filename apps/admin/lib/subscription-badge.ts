/**
 * The subscription chip in the Seller header (it sat in the sidebar until 2026-12-19).
 * Pure, so the order of the checks is testable: a store under review or suspended by an operator
 * must never read "VIP" or "Aktif", whatever its billing status says.
 */
export type SubscriptionTone = "success" | "warning" | "destructive" | "primary";
export type SubscriptionBadge = { label: string; days: number | null; tone: SubscriptionTone };

type BillLike = {
  status: string;
  comped?: boolean | null;
  operatorSuspended?: boolean | null;
  pendingApproval?: boolean | null;
  daysLeft: number;
};

const BY_STATUS: Record<string, { label: string; tone: SubscriptionTone }> = {
  trial: { label: "Uji coba", tone: "warning" },
  active: { label: "Aktif", tone: "success" },
  past_due: { label: "Menunggu bayar", tone: "warning" },
  suspended: { label: "Ditangguhkan", tone: "destructive" },
};

export function subscriptionBadge(bill: BillLike | null | undefined): SubscriptionBadge | null {
  if (!bill) return null;
  const base = BY_STATUS[bill.status] ?? BY_STATUS.active;
  if (bill.pendingApproval) return { label: "Menunggu review", days: null, tone: "warning" };
  if (bill.operatorSuspended) return { label: "Ditangguhkan", days: null, tone: "destructive" };
  if (bill.comped) return { label: "VIP · gratis", days: null, tone: "primary" };
  return { ...base, days: bill.status === "suspended" ? null : bill.daysLeft };
}
