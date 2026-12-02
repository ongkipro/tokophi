import { Badge } from "@tokophi/ui/badge";
import { cn } from "@tokophi/ui/lib/utils";
import type { Segment } from "@/lib/types/domain";

export const SEGMENTS: Record<Segment, { label: string; cls: string; dot: string }> = {
  baru: {
    label: "Baru",
    cls: "bg-muted text-muted-foreground",
    dot: "bg-muted-foreground",
  },
  reguler: {
    label: "Reguler",
    cls: "bg-info/12 text-info",
    dot: "bg-info",
  },
  loyal: {
    label: "Loyal",
    cls: "bg-primary/12 text-primary",
    dot: "bg-primary",
  },
  vip: {
    label: "VIP",
    cls: "bg-warning/15 text-warning",
    dot: "bg-warning",
  },
};

export function SegmentBadge({ segment, className }: { segment: Segment; className?: string }) {
  const s = SEGMENTS[segment];
  return (
    <Badge variant="secondary" className={cn("border-0 font-medium", s.cls, className)}>
      {s.label}
    </Badge>
  );
}
