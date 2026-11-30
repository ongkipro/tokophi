import { platformRouteGate } from "@/lib/platform-auth";
import { RouteDenied } from "@/components/route-denied";
import { getAllTickets } from "@/lib/data";
import { TiketClient } from "./tiket-client";
import { PageHeader } from "@tokophi/ui/admin/page-header";

export const dynamic = "force-dynamic";

export default async function TiketPage() {
  // SEC-9: the rank floor for this route group, BEFORE a single privileged read.
  // `platformGate(min)` inside each action stays the mutation boundary; this is additive.
  const gate = await platformRouteGate("/tiket");
  if (!gate.ok) return <RouteDenied need={gate.need} role={gate.role} reason={gate.reason} landing={gate.landing} />;

  const tickets = await getAllTickets();
  return (
    <div className="mx-auto max-w-[1100px] space-y-5">
      <PageHeader title="Tiket Support" desc="Semua tiket bantuan dari merchant. Balas & tutup di sini." />
      <TiketClient tickets={tickets} />
    </div>
  );
}
