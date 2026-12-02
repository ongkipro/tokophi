import { Badge } from "@tokophi/ui/badge";
import { Ban, CircleCheck, CircleDot, Clock3, RotateCcw, Truck, type LucideIcon } from "lucide-react";
import type { OrderStatus } from "@/lib/types/domain";

type StatusTone = "info" | "warning" | "success" | "destructive";
type StatusMeta = { label: string; tone: StatusTone; icon: LucideIcon };

const MAP: Record<OrderStatus, StatusMeta> = {
  baru: { label: "Baru", tone: "info", icon: CircleDot },
  diproses: { label: "Diproses", tone: "warning", icon: Clock3 },
  dikirim: { label: "Dikirim", tone: "info", icon: Truck },
  selesai: { label: "Selesai", tone: "success", icon: CircleCheck },
  batal: { label: "Batal", tone: "destructive", icon: Ban },
  retur: { label: "Retur", tone: "warning", icon: RotateCcw },
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const { label, tone, icon: Icon } = MAP[status];
  return (
    <Badge variant={tone}>
      <Icon aria-hidden="true" />
      {label}
    </Badge>
  );
}
