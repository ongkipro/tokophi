import { MessageSquareWarning } from "lucide-react";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { readGate } from "@/lib/read-gate";
import { getSession } from "@/lib/auth";
import { listCourierTickets } from "@/lib/courier-care";
import { TicketList } from "./ticket-list";
import { NewTicketPicker } from "./new-ticket-picker";

export const dynamic = "force-dynamic";

export default async function CourierTicketsPage() {
  const denied = await readGate("orders:read");
  if (denied) return denied;
  const { storeId } = (await getSession())!;
  const list = await listCourierTickets(storeId);
  return (
    <div className="space-y-6">
      <PageHeader icon={MessageSquareWarning} title="Tiket Kurir" desc="Kendala dan klaim paket, dijawab Mengantar dan kurir. Data 6 bulan terakhir.">
        {list.connected && <NewTicketPicker />}
      </PageHeader>
      <TicketList {...list} />
    </div>
  );
}
