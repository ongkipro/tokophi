import { StatusCell } from "@tokophi/ui/admin/status-cell";
import type { StatusTone } from "@tokophi/ui/admin/status-tones";
import { Ban, CircleCheck, CircleDot, Clock3, RotateCcw, Truck, type LucideIcon } from "lucide-react";
import type { OrderStatus } from "@/lib/types/domain";

type StatusMeta = { label: string; tone: StatusTone; icon: LucideIcon };

/**
 * THE Seller's mapping from an order's status to the shared status vocabulary (UI-BOARD).
 * One tone per status, so a column of these reads as six distinct bands; the glyph and the word are
 * always there, so the colour is never the only signal.
 */
export const ORDER_STATUS_META: Record<OrderStatus, StatusMeta> = {
  baru: { label: "Baru", tone: "info", icon: CircleDot },
  diproses: { label: "Diproses", tone: "warn", icon: Clock3 },
  dikirim: { label: "Dikirim", tone: "progress", icon: Truck },
  selesai: { label: "Selesai", tone: "good", icon: CircleCheck },
  batal: { label: "Batal", tone: "done", icon: Ban },
  retur: { label: "Retur", tone: "bad", icon: RotateCcw },
};

export function OrderStatusBadge({ status, weight = "solid" }: { status: OrderStatus; weight?: "solid" | "soft" }) {
  const { label, tone, icon } = ORDER_STATUS_META[status];
  return <StatusCell tone={tone} icon={icon} weight={weight}>{label}</StatusCell>;
}
