import { Info } from "lucide-react";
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
      <div
        data-pencairan-readonly=""
        className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3.5 text-sm text-muted-foreground"
      >
        <Info className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <p>
          <span className="font-medium text-foreground">Mode riwayat (read-only):</span> pembayaran pesanan pembeli kini masuk langsung ke rekening atau akun penjual (tidak melalui buku besar TokoΦ). Halaman ini menyimpan catatan historis; antrean lama yang masih terbuka tetap dapat diselesaikan hingga status akhir.
        </p>
      </div>
      <PencairanClient payouts={payouts} summary={summary} policy={policy} />
      {/* Task 8.31 — historic buyer refund obligations only (no new rows written since SOM-6a). */}
      <RefundQueue refunds={refunds} summary={refundSummary} />
    </div>
  );
}
