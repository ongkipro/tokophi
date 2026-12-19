import { StatusCell } from "@tokophi/ui/admin/status-cell";
import type { StatusTone } from "@tokophi/ui/admin/status-tones";
import { Crown, Heart, Repeat, UserPlus, type LucideIcon } from "lucide-react";
import type { Segment } from "@/lib/types/domain";

/**
 * THE Seller's mapping from a customer's automatic segment (`segmentFor()` in `lib/data/customers.ts`)
 * to the shared status vocabulary (UI-BOARD). The list, the Grup view and the customer page all read
 * it, so "Baru" is one colour everywhere (the detail page used to paint it green, the list grey).
 * The order is the ladder a customer climbs: baru → reguler → loyal → vip.
 */
export const SEGMENTS: Record<Segment, { label: string; tone: StatusTone; icon: LucideIcon }> = {
  baru: { label: "Baru", tone: "neutral", icon: UserPlus },
  reguler: { label: "Reguler", tone: "info", icon: Repeat },
  loyal: { label: "Loyal", tone: "progress", icon: Heart },
  vip: { label: "VIP", tone: "warn", icon: Crown },
};

export const SEGMENT_ORDER: Segment[] = ["vip", "loyal", "reguler", "baru"];

export function SegmentBadge({ segment, className }: { segment: Segment; className?: string }) {
  const s = SEGMENTS[segment];
  return (
    <StatusCell tone={s.tone} icon={s.icon} weight="soft" className={className}>
      {s.label}
    </StatusCell>
  );
}
