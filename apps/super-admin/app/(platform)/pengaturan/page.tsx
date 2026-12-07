import { redirect } from "next/navigation";
import { platformRouteGate } from "@/lib/platform-auth";
import { RouteDenied } from "@/components/route-denied";
import { getPaymentGateways, getPlatformAdmins, getPaymentChannels, getPlatformFinance, getProviderStatus } from "@/lib/data";
import { PengaturanClient } from "./pengaturan-client";

export const dynamic = "force-dynamic";

export default async function PengaturanPage({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const gate = await platformRouteGate("/pengaturan");
  if (!gate.ok) return <RouteDenied need={gate.need} role={gate.role} reason={gate.reason} landing={gate.landing} />;

  const [gateways, channels, team, finance, providers] = await Promise.all([
    getPaymentGateways(),
    getPaymentChannels(),
    getPlatformAdmins(),
    getPlatformFinance(),
    getProviderStatus(),
  ]);
  const me = gate.admin;
  const { section } = await searchParams;
  // Kurir moved to Pengiriman (SHIP-CONFIG-1204); old bookmarks land there.
  if (section === "kurir") redirect("/pengiriman?tab=kurir");
  return (
    <PengaturanClient
      gateways={gateways}
      channels={channels}
      team={team}
      finance={finance}
      providers={providers}
      me={{ adminId: me?.adminId ?? "", role: me?.role ?? "" }}
      initialSection={section}
    />
  );
}
