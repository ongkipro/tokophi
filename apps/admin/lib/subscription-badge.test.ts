import { describe, expect, it } from "vitest";
import { subscriptionBadge } from "./subscription-badge";

const bill = (o: Partial<Parameters<typeof subscriptionBadge>[0] & object>) => ({ status: "active", daysLeft: 12, ...o });

describe("subscription chip in the Seller header", () => {
  it("shows the billing status and the days left", () => {
    expect(subscriptionBadge(bill({}))).toEqual({ label: "Aktif", days: 12, tone: "success" });
    expect(subscriptionBadge(bill({ status: "trial", daysLeft: 3 }))).toEqual({ label: "Uji coba", days: 3, tone: "warning" });
    expect(subscriptionBadge(bill({ status: "past_due", daysLeft: 2 }))?.label).toBe("Menunggu bayar");
  });
  it("a suspended store has no countdown", () => {
    expect(subscriptionBadge(bill({ status: "suspended" }))).toEqual({ label: "Ditangguhkan", days: null, tone: "destructive" });
  });
  it("review and operator suspension outrank VIP and the billing status", () => {
    expect(subscriptionBadge(bill({ comped: true, pendingApproval: true }))?.label).toBe("Menunggu review");
    expect(subscriptionBadge(bill({ comped: true, operatorSuspended: true }))?.label).toBe("Ditangguhkan");
    expect(subscriptionBadge(bill({ comped: true }))).toEqual({ label: "VIP · gratis", days: null, tone: "primary" });
  });
  it("no bill, no chip; an unknown status falls back to Aktif", () => {
    expect(subscriptionBadge(null)).toBeNull();
    expect(subscriptionBadge(bill({ status: "apa-ini" }))?.label).toBe("Aktif");
  });
});
