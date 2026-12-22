import Link from "next/link";
import { Ticket, Truck } from "lucide-react";
import { Button } from "@tokophi/ui/button";
import { platformRouteGate } from "@/lib/platform-auth";
import { RouteDenied } from "@/components/route-denied";
import { listMengantarAccounts, listMengantarShareRules, listStrandedMengantar, listUnknownMengantar, mengantarSellerFacts, mengantarShareSummary } from "@/lib/mengantar-ops";
import { getCouriers, getPlatformCod, getProviderStatus } from "@/lib/data";
import { readinessSteps } from "@/lib/mengantar-overview";
import { clearsRank } from "@/lib/platform-rank";
import { SHIPPING_PROVIDER_MIN_RANK } from "@/lib/store-shipping-provider";
import { PengirimanClient } from "./pengiriman-client";
import { PageHeader } from "@tokophi/ui/admin/page-header";

export const dynamic = "force-dynamic";

// Mengantar multi-seller — the operator's ONE screen for it (ADR 0018/0019):
//  · "Kesiapan" — can TokoΦ register another store's Mengantar account right now (env, origin O2,
//    partner credential, encryption key) and is the platform switch on;
//  · every store's OWN Mengantar seller account, with WHY it waits and what to do;
//  · bookings whose outcome is unknown (each blocks its order) and Mengantar orders without a usable account.
// There is no platform wallet: each store pays from its own Mengantar wallet ("Bayar ongkir" is a Seller
// action). Floor `admin` to LOOK; rotating, releasing and the configuration links stay owner-gated at
// their own gates.
export default async function PengirimanPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const gate = await platformRouteGate("/pengiriman");
  if (!gate.ok) return <RouteDenied need={gate.need} role={gate.role} reason={gate.reason} landing={gate.landing} />;
  const providers = await getProviderStatus();
  const env = providers.mengantar.env;
  const [accounts, unknown, stranded, shareRules, shareSummary, couriers, cod, { tab }, sellerFacts] = await Promise.all([
    listMengantarAccounts(env),
    listUnknownMengantar(),
    listStrandedMengantar(env),
    listMengantarShareRules(),
    mengantarShareSummary(),
    getCouriers(),
    getPlatformCod(),
    searchParams,
    mengantarSellerFacts(),
  ]);
  const role = gate.admin.role;
  const canCodes = clearsRank(role, SHIPPING_PROVIDER_MIN_RANK);
  return (
    <div className="space-y-5">
      <PageHeader
        icon={Truck}
        title="Pengiriman"
        desc={`Semua toko mengirim lewat akun Mengantar miliknya sendiri (${env}).`}
      >
          {canCodes && (
            <Button variant="outline" size="sm" className="gap-1.5" nativeButton={false} render={<Link href="/kode-daftar" />}>
              <Ticket className="size-3.5" /> Kode daftar
            </Button>
          )}
      </PageHeader>
      <PengirimanClient
        accounts={accounts}
        sellerFacts={sellerFacts}
        unknown={unknown}
        stranded={stranded}
        shareRules={shareRules}
        shareSummary={shareSummary}
        steps={readinessSteps(providers)}
        env={env}
        isOwner={role === "owner"}
        couriers={couriers}
        cod={cod}
        providers={providers}
        initialTab={tab}
      />
    </div>
  );
}
