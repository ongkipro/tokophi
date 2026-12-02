import { Badge } from "@tokophi/ui/badge";

// Merchant-facing labels for a ticket's state.
export const TICKET_UI: Record<string, { label: string; variant: React.ComponentProps<typeof Badge>["variant"] }> = {
  open: { label: "Menunggu balasan", variant: "warning" },
  answered: { label: "Dibalas", variant: "success" },
  closed: { label: "Selesai", variant: "secondary" },
};

export function TicketStatus({ status }: { status: string }) {
  const ui = TICKET_UI[status] ?? TICKET_UI.open;
  return <Badge variant={ui.variant}>{ui.label}</Badge>;
}
