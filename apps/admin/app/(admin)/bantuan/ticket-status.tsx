import { CircleCheck, Clock3, MessageCircleReply, type LucideIcon } from "lucide-react";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import type { StatusTone } from "@tokophi/ui/admin/status-tones";

// Merchant-facing labels for a ticket's state, on the shared status vocabulary: glyph + word, never
// colour alone. "Dibalas" uses the same glyph as a replied CRM follow-up (keuangan/board-status.tsx).
export const TICKET_UI: Record<string, { label: string; tone: StatusTone; icon: LucideIcon }> = {
  open: { label: "Menunggu balasan", tone: "warn", icon: Clock3 },
  answered: { label: "Dibalas", tone: "good", icon: MessageCircleReply },
  closed: { label: "Selesai", tone: "neutral", icon: CircleCheck },
};

export function TicketStatus({ status }: { status: string }) {
  const ui = TICKET_UI[status] ?? TICKET_UI.open;
  return <StatusCell tone={ui.tone} icon={ui.icon} weight="soft">{ui.label}</StatusCell>;
}
