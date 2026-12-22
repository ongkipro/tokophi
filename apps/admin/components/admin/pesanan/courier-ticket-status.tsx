import { CircleCheck, Clock3, Loader, MessageCircleReply, type LucideIcon } from "lucide-react";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import type { StatusTone } from "@tokophi/ui/admin/status-tones";
import type { CourierTicketStatus } from "@tokophi/lib/courier-ticket";

/** Mengantar's four ticket states, in the words its own dashboard shows the seller. "Perlu dibalas" is the only one that asks for work. */
export const COURIER_TICKET_UI: Record<CourierTicketStatus, { label: string; tone: StatusTone; icon: LucideIcon }> = {
  Replied: { label: "Perlu dibalas", tone: "bad", icon: MessageCircleReply },
  Open: { label: "Menunggu balasan", tone: "warn", icon: Clock3 },
  Pending: { label: "Sedang diproses", tone: "progress", icon: Loader },
  Closed: { label: "Ditutup", tone: "neutral", icon: CircleCheck },
};

export function CourierTicketStatusCell({ status }: { status: CourierTicketStatus }) {
  const ui = COURIER_TICKET_UI[status];
  return <StatusCell tone={ui.tone} icon={ui.icon} weight="soft">{ui.label}</StatusCell>;
}
