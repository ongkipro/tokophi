import { getMyTickets } from "@/lib/data/support";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { BantuanClient } from "./bantuan-client";
import { wibDay } from "@tokophi/lib/date-range";
import { LifeBuoy } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function BantuanPage() {
  const tickets = await getMyTickets();
  return (
    <div className="space-y-6">
      <PageHeader icon={LifeBuoy} title="Bantuan" desc="Hubungi tim TokoΦ — buat tiket dan pantau balasannya." />
      <BantuanClient tickets={tickets} today={wibDay(new Date())} />
    </div>
  );
}
