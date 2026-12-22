import { platformRouteGate } from "@/lib/platform-auth";
import { clearsRank } from "@/lib/platform-rank";
import { RouteDenied } from "@/components/route-denied";
import { getStores } from "@/lib/data";
import { getHealthMap } from "@/lib/health";
import type { HealthVerdict } from "@/lib/health-types";
import { TokoClient } from "./toko-client";
import { parseTokoView } from "./toko-view";

export const dynamic = "force-dynamic";

export default async function TokoPage({ searchParams }: { searchParams: Promise<{ q?: string | string[]; tampilan?: string | string[] }> }) {
  // SEC-9: the rank floor for this route group, BEFORE a single privileged read.
  // `platformGate(min)` inside each action stays the mutation boundary; this is additive.
  const gate = await platformRouteGate("/toko");
  if (!gate.ok) return <RouteDenied need={gate.need} role={gate.role} reason={gate.reason} landing={gate.landing} />;

  const [stores, healthMap] = await Promise.all([getStores(), getHealthMap()]);
  const healthById: Record<string, HealthVerdict> = {};
  for (const s of stores) healthById[s.id] = healthMap.get(s.id)?.verdict ?? "sehat";
  const sp = await searchParams;
  // A filter string only — matched client-side against rows already read; it never reaches SQL.
  const q = (Array.isArray(sp.q) ? sp.q[0] : sp.q)?.slice(0, 100) ?? "";
  // `?tampilan=` picks the VIEW of the same rows (tabel, tahap, status). Anything else is the table.
  const view = parseTokoView(Array.isArray(sp.tampilan) ? sp.tampilan[0] : sp.tampilan);
  return <TokoClient key={q} stores={stores} healthById={healthById} initialQuery={q} view={view}
    canManage={clearsRank(gate.admin.role, "admin")} canOwn={clearsRank(gate.admin.role, "owner")} />;
}
