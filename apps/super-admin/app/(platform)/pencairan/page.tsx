import { platformRouteGate } from "@/lib/platform-auth";
import { RouteDenied } from "@/components/route-denied";
import { getPayouts, getPayoutSummary, getPayoutPolicy, getRefunds, getRefundSummary } from "@/lib/data";
import { PencairanClient } from "./pencairan-client";
import { RefundQueue } from "./refund-queue";
import { PageHeader } from "@tokophi/ui/admin/page-header";

export const dynamic = "force-dynamic";

export default async function PencairanPage() {
  // SEC-9: the rank floor for this route group, BEFORE a single privileged read.
  // `platformGate(min)` inside each action stays the mutation boundary; this is additive.
  const gate = await platformRouteGate("/pencairan");
  if (!gate.ok) return <RouteDenied need={gate.need} role={gate.role} reason={gate.reason} landing={gate.landing} />;

  const [payouts, summary, policy, refunds, refundSummary] = await Promise.all([
    getPayouts(),
    getPayoutSummary(),
    getPayoutPolicy(),
    getRefunds(),
    getRefundSummary(),
  ]);
  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <PageHeader title="Pencairan" desc={<>Permintaan tarik saldo dari semua toko. Saldo merchant sudah dipotong sejak permintaan dibuat —{" "}
          <span className="font-medium text-foreground">menolak akan mengembalikannya</span>.</>} />
      <PencairanClient payouts={payouts} summary={summary} policy={policy} />
      {/* Task 8.31 — the other direction of money: what we owe BUYERS on cancelled prepaid orders. */}
      <RefundQueue refunds={refunds} summary={refundSummary} />
    </div>
  );
}
