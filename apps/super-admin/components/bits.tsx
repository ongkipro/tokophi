// Small, server-safe display helpers shared across platform pages.
import { UserPlus, ArrowUpRight, CreditCard, TrendingDown, LifeBuoy, ShieldCheck, type LucideIcon } from "lucide-react";
import { Badge } from "@tokophi/ui/badge";
import { cn } from "@tokophi/ui/lib/utils";
import { IDR, initials } from "@tokophi/lib/format";
import type { StoreStatus, PActivity, InvoiceStatus } from "@/lib/types";
import type { RiskReason } from "@/lib/data";
import { type HealthVerdict, verdictMeta } from "@/lib/health-types";
import { SEGMENT_META, type StoreSegment } from "@tokophi/lib/billing";

export { initials };

type BadgeTone = "success" | "warning" | "info" | "destructive" | "secondary" | "default";

const STATUS_META: Record<StoreStatus, { label: string; variant: BadgeTone }> = {
  aktif: { label: "Aktif", variant: "success" },
  trial: { label: "Trial", variant: "warning" },
  menunggak: { label: "Menunggak", variant: "warning" },
  ditangguhkan: { label: "Ditangguhkan", variant: "destructive" },
};

export function StatusBadge({ status, className }: { status: StoreStatus; className?: string }) {
  const m = STATUS_META[status];
  return (
    <Badge variant={m.variant} className={className}>
      {m.label}
    </Badge>
  );
}

// Billing lifecycle segment (the 4 sessions): trial → first_invoice → regular → vip.
const SEGMENT_META_UI: Record<StoreSegment, { variant: BadgeTone; cls?: string }> = {
  trial: { variant: "warning" },
  first_invoice: { variant: "info" },
  regular: { variant: "secondary", cls: "bg-primary/10 text-primary" },
  vip: { variant: "default" },
};
export function SegmentBadge({ segment, className }: { segment: StoreSegment; className?: string }) {
  const ui = SEGMENT_META_UI[segment];
  return (
    <Badge variant={ui.variant} className={cn(ui.cls, className)}>
      {SEGMENT_META[segment].short}
    </Badge>
  );
}

const INVOICE_META: Record<InvoiceStatus, { label: string; variant: BadgeTone }> = {
  dibayar: { label: "Dibayar", variant: "success" },
  menunggu: { label: "Menunggu", variant: "warning" },
  gagal: { label: "Gagal", variant: "destructive" },
};

export function InvoiceBadge({ status, className }: { status: InvoiceStatus; className?: string }) {
  const m = INVOICE_META[status];
  return (
    <Badge variant={m.variant} className={className}>
      {m.label}
    </Badge>
  );
}

const VERDICT_VARIANT: Record<HealthVerdict, BadgeTone> = {
  sehat: "success",
  perhatian: "warning",
  bermasalah: "destructive",
};

// Composite store-health badge (Sehat / Perhatian / Bermasalah) — a colored dot + label.
export function HealthBadge({ verdict, className }: { verdict: HealthVerdict; className?: string }) {
  return (
    <Badge variant={VERDICT_VARIANT[verdict]} className={cn("gap-1.5", className)}>
      <span className="size-1.5 rounded-full bg-current" />
      {verdictMeta[verdict].label}
    </Badge>
  );
}

const ACTIVITY_META: Record<PActivity["kind"], { icon: LucideIcon; tint: string }> = {
  signup: { icon: UserPlus, tint: "text-primary" },
  upgrade: { icon: ArrowUpRight, tint: "text-info" },
  payment: { icon: CreditCard, tint: "text-success" },
  churn: { icon: TrendingDown, tint: "text-destructive" },
  support: { icon: LifeBuoy, tint: "text-warning" },
  admin: { icon: ShieldCheck, tint: "text-info" },
};

export function ActivityIcon({ kind }: { kind: PActivity["kind"] }) {
  const { icon: Icon, tint } = ACTIVITY_META[kind];
  return (
    // A coloured glyph, not a tinted disc (volum contract: no icon tiles). The colour still separates
    // kinds in a dense log; the row's own words say what happened.
    <Icon aria-hidden className={cn("size-4 shrink-0", tint)} />
  );
}

// One reason a store is on the operator's worklist. Each chip states the FACT, not a verdict —
// "ditangguhkan 2 hari lagi", not "berisiko". An operator can act on the first and not the second.
function riskLabel(r: RiskReason): { text: string; variant: BadgeTone } {
  switch (r.kind) {
    case "suspended":
      return { text: "Ditangguhkan — toko read-only", variant: "destructive" };
    case "grace":
      return { text: `Ditangguhkan ${r.daysLeft} hari lagi`, variant: "destructive" };
    case "failed_invoice":
      return { text: `${r.count} tagihan GAGAL · ${IDR(r.amount)}`, variant: "destructive" };
    case "unpaid_invoice":
      return { text: `${r.count} tagihan belum dibayar · ${IDR(r.amount)}${r.oldestDays ? ` (${r.oldestDays}h)` : ""}`, variant: "warning" };
    case "trial_ending":
      return { text: `Trial berakhir ${r.daysLeft} hari lagi`, variant: "warning" };
    case "never_ordered":
      return { text: "Belum pernah ada pesanan", variant: "warning" };
    case "dormant":
      return { text: `Tidak ada pesanan ${r.days} hari`, variant: "secondary" };
  }
}

export function RiskReasonChip({ reason }: { reason: RiskReason }) {
  const { text, variant } = riskLabel(reason);
  return (
    <Badge variant={variant} className="text-xs font-medium">
      {text}
    </Badge>
  );
}
