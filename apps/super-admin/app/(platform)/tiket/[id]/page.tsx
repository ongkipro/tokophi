import { platformRouteGate } from "@/lib/platform-auth";
import { RouteDenied } from "@/components/route-denied";
import { notFound } from "next/navigation";
import { isUuid } from "@tokophi/lib/uuid";
import { getPlatformAdmins, getTicketAdmin } from "@/lib/data";
import { clearsRank } from "@/lib/platform-rank";
import { ThreadClient } from "./thread-client";

export const dynamic = "force-dynamic";

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  // SEC-9: the rank floor for this route group, BEFORE a single privileged read.
  // `platformGate(min)` inside each action stays the mutation boundary; this is additive.
  const gate = await platformRouteGate("/tiket");
  if (!gate.ok) return <RouteDenied need={gate.need} role={gate.role} reason={gate.reason} landing={gate.landing} />;

  const { id } = await params;
  // A non-UUID segment reaches `eq(x.id, id)` and Postgres THROWS 22P02 — a 500 where a 404 belongs.
  // `/produk/…` takes the catalog NUMBER, so merchants do try `/<this route>/1042`. See @tokophi/lib/uuid.
  if (!isUuid(id)) notFound();
  const [ticket, admins] = await Promise.all([getTicketAdmin(id), getPlatformAdmins()]);
  if (!ticket) notFound();
  return (
    <ThreadClient
      ticket={ticket}
      admins={admins.map((a) => ({ id: a.id, name: a.name }))}
      viewerId={gate.admin.adminId}
      // Handing a ticket to SOMEONE ELSE is admin+ (`assignTicket` enforces it; this only hides the choice).
      canAssignOthers={clearsRank(gate.admin.role, "admin")}
    />
  );
}
