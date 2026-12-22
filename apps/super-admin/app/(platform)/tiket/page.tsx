import { LifeBuoy } from "lucide-react";
import { platformRouteGate } from "@/lib/platform-auth";
import { RouteDenied } from "@/components/route-denied";
import { getPlatformAdmins, getTicketInbox, type TicketFilters, type TicketStatusKey } from "@/lib/data";
import { TiketClient } from "./tiket-client";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { isIsoDay, wibDay } from "@tokophi/lib/date-range";
import { isTicketCategory, isTicketPriority } from "@tokophi/lib/support";
import { isUuid } from "@tokophi/lib/uuid";

export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const STATUSES: TicketStatusKey[] = ["open", "answered", "closed"];

/** URL → filters. Anything unknown is dropped, never passed to the SQL (enum-ish values, uuid, days). */
function parse(sp: Record<string, string | string[] | undefined>): TicketFilters {
  const status = one(sp.status);
  const assignee = one(sp.petugas);
  const from = one(sp.dari), to = one(sp.sampai);
  const q = one(sp.q)?.trim().slice(0, 100);
  return {
    status: STATUSES.includes(status as TicketStatusKey) ? (status as TicketStatusKey) : undefined,
    q: q || undefined,
    category: isTicketCategory(one(sp.kategori)) ? one(sp.kategori) : undefined,
    priority: isTicketPriority(one(sp.prioritas)) ? one(sp.prioritas) : undefined,
    assignee: assignee === "saya" || assignee === "kosong" || isUuid(assignee ?? "") ? assignee : undefined,
    from: isIsoDay(from) ? from : undefined,
    to: isIsoDay(to) ? to : undefined,
  };
}

export default async function TiketPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // SEC-9: the rank floor for this route group, BEFORE a single privileged read.
  // `platformGate(min)` inside each action stays the mutation boundary; this is additive.
  const gate = await platformRouteGate("/tiket");
  if (!gate.ok) return <RouteDenied need={gate.need} role={gate.role} reason={gate.reason} landing={gate.landing} />;

  const filters = parse(await searchParams);
  // The default tab is the work: tickets waiting on us.
  const effective: TicketFilters = { ...filters, status: filters.status ?? ("open" as const) };
  const showAll = (await searchParams).status === "semua";
  const [inbox, admins] = await Promise.all([
    getTicketInbox(showAll ? { ...filters, status: undefined } : effective, gate.admin.adminId),
    getPlatformAdmins(),
  ]);
  return (
    <div className="space-y-5">
      <PageHeader icon={LifeBuoy} title="Tiket Support" desc="Satu antrean untuk tiket dari semua toko. Balas, beri catatan internal, dan tugaskan." />
      <TiketClient
        inbox={inbox}
        filters={{ ...filters, status: showAll ? undefined : effective.status }}
        statusTab={showAll ? "semua" : effective.status!}
        admins={admins.map((a) => ({ id: a.id, name: a.name }))}
        viewerId={gate.admin.adminId}
        today={wibDay(new Date())}
      />
    </div>
  );
}
