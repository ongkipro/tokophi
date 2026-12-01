import { platformRouteGate } from "@/lib/platform-auth";
import { RouteDenied } from "@/components/route-denied";
import { getPaymentGateways, getCouriers, getPlatformAdmins, getPaymentChannels, getPlatformFinance, getProviderStatus } from "@/lib/data";
import { PengaturanClient } from "./pengaturan-client";

export const dynamic = "force-dynamic";

export default async function PengaturanPage({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const gate = await platformRouteGate("/pengaturan");
  if (!gate.ok) return <RouteDenied need={gate.need} role={gate.role} reason={gate.reason} landing={gate.landing} />;

  const [gateways, couriers, channels, team, finance, providers] = await Promise.all([
    getPaymentGateways(),
    getCouriers(),
    getPaymentChannels(),
    getPlatformAdmins(),
    getPlatformFinance(),
    getProviderStatus(),
  ]);
  const me = gate.admin;
  const { section } = await searchParams;
  return (
    <PengaturanClient
      gateways={gateways}
      couriers={couriers}
      channels={channels}
      team={team}
      finance={finance}
      providers={providers}
      me={{ adminId: me?.adminId ?? "", role: me?.role ?? "" }}
      initialSection={section}
    />
  );
}
