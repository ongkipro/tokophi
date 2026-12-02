import { Info } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@tokophi/ui/alert";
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
      <PageHeader title="Pencairan (Riwayat)" desc="Mode riwayat — tidak ada saldo, pencairan, atau refund platform baru yang dibuat." />
      <Alert variant="warning" data-pencairan-readonly="">
        <Info />
        <AlertTitle>Mode riwayat (read-only)</AlertTitle>
        <AlertDescription>
          Pembayaran pesanan pembeli kini masuk langsung ke rekening atau akun penjual (tidak melalui buku besar TokoΦ). Halaman ini menyimpan catatan historis; antrean lama yang masih terbuka tetap dapat diselesaikan hingga status akhir.
        </AlertDescription>
      </Alert>
      <PencairanClient payouts={payouts} summary={summary} policy={policy} />
      {/* Task 8.31 — historic buyer refund obligations only (no new rows written since SOM-6a). */}
      <RefundQueue refunds={refunds} summary={refundSummary} />
    </div>
  );
}
