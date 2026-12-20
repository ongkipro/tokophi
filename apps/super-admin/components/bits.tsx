// Small, server-safe display helpers shared across platform pages.
import {
  UserPlus, ArrowUpRight, CreditCard, TrendingDown, LifeBuoy, ShieldCheck,
  CircleCheck, CircleX, CircleOff, Clock3, Hourglass, Ban, Loader, MessageSquareReply, MessageSquareWarning, Receipt, Repeat, Crown, HeartPulse, TriangleAlert, CircleAlert, Moon, PackageX, Flame, ArrowUp, ArrowDown, Minus,
  type LucideIcon,
} from "lucide-react";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import type { StatusTone } from "@tokophi/ui/admin/status-tones";
import { cn } from "@tokophi/ui/lib/utils";
import { IDR, initials } from "@tokophi/lib/format";
import type { StoreStatus, PActivity, InvoiceStatus } from "@/lib/types";
import type { RiskReason } from "@/lib/data";
import { type HealthVerdict, verdictMeta } from "@/lib/health-types";
import { SEGMENT_META, type StoreSegment } from "@tokophi/lib/billing";

export { initials };

/**
 * THE Super Admin's mapping from its own states to the shared status vocabulary (UI-BOARD P4).
 *
 * Every badge on this surface is a `StatusCell`: a tone, a glyph and the same Indonesian word it
 * always carried. The exports and their props are unchanged, so no caller moved.
 *
 * ⚠️ RESTYLE ONLY. Each map is keyed by the type the badge already received. Nothing here derives a
 * state: `StoreStatus` is the EFFECTIVE status handed in by the data layer, and an operator
 * suspension stays the separate fact it is (`Store.operatorSuspended`), read where it was read before.
 */
type Meta = { label: string; tone: StatusTone; icon: LucideIcon };

export const STORE_STATUS_META: Record<StoreStatus, Meta> = {
  aktif: { label: "Aktif", tone: "good", icon: CircleCheck },
  trial: { label: "Trial", tone: "info", icon: Hourglass },
  menunggak: { label: "Menunggak", tone: "warn", icon: Clock3 },
  ditangguhkan: { label: "Ditangguhkan", tone: "bad", icon: Ban },
};

export function StatusBadge({ status, className }: { status: StoreStatus; className?: string }) {
  const m = STORE_STATUS_META[status];
  return <StatusCell tone={m.tone} icon={m.icon} className={className}>{m.label}</StatusCell>;
}

// Billing lifecycle segment (the 4 sessions): trial → first_invoice → regular → vip.
// A segment is a stage, not a verdict, so it is drawn at `soft` weight beside the solid status cell.
export const SEGMENT_TONE: Record<StoreSegment, { tone: StatusTone; icon: LucideIcon }> = {
  trial: { tone: "info", icon: Hourglass },
  first_invoice: { tone: "warn", icon: Receipt },
  regular: { tone: "good", icon: Repeat },
  vip: { tone: "progress", icon: Crown },
};
export function SegmentBadge({ segment, className }: { segment: StoreSegment; className?: string }) {
  const ui = SEGMENT_TONE[segment];
  return <StatusCell tone={ui.tone} icon={ui.icon} weight="soft" className={className}>{SEGMENT_META[segment].short}</StatusCell>;
}

const INVOICE_META: Record<InvoiceStatus, Meta> = {
  dibayar: { label: "Dibayar", tone: "good", icon: CircleCheck },
  menunggu: { label: "Menunggu", tone: "warn", icon: Clock3 },
  gagal: { label: "Gagal", tone: "bad", icon: CircleX },
};

export function InvoiceBadge({ status, className }: { status: InvoiceStatus; className?: string }) {
  const m = INVOICE_META[status];
  return <StatusCell tone={m.tone} icon={m.icon} className={className}>{m.label}</StatusCell>;
}

// Money leaving the platform, whichever queue it sits in: a merchant payout and a buyer refund walk
// the same four steps with the same four words (`gagal` reads "Ditolak" on both, as it always did).
const TRANSFER_META: Record<"menunggu" | "diproses" | "selesai" | "gagal", Meta> = {
  menunggu: { label: "Menunggu", tone: "warn", icon: Clock3 },
  diproses: { label: "Diproses", tone: "progress", icon: Loader },
  selesai: { label: "Selesai", tone: "good", icon: CircleCheck },
  gagal: { label: "Ditolak", tone: "bad", icon: CircleX },
};
export function TransferStatusBadge({ status, className }: { status: keyof typeof TRANSFER_META; className?: string }) {
  const m = TRANSFER_META[status];
  return <StatusCell tone={m.tone} icon={m.icon} className={className}>{m.label}</StatusCell>;
}

// Platform-facing ticket words: "open" = a merchant is waiting on us. An unknown status is shown as
// its raw value at neutral tone, never silently filed under a known one.
export const TICKET_META: Record<string, Meta> = {
  open: { label: "Perlu dibalas", tone: "warn", icon: MessageSquareWarning },
  answered: { label: "Dibalas", tone: "good", icon: MessageSquareReply },
  closed: { label: "Selesai", tone: "neutral", icon: CircleCheck },
};
export function TicketStatusBadge({ status, className }: { status: string; className?: string }) {
  const m = TICKET_META[status];
  return m ? <StatusCell tone={m.tone} icon={m.icon} className={className}>{m.label}</StatusCell> : <StatusCell tone="neutral" className={className}>{status}</StatusCell>;
}

// Ticket priority (0142): glyph + word, so "Mendesak" never rests on red alone.
export const PRIORITY_META: Record<string, Meta> = {
  mendesak: { label: "Mendesak", tone: "bad", icon: Flame },
  tinggi: { label: "Tinggi", tone: "warn", icon: ArrowUp },
  normal: { label: "Normal", tone: "neutral", icon: Minus },
  rendah: { label: "Rendah", tone: "neutral", icon: ArrowDown },
};
export function TicketPriorityBadge({ priority, className }: { priority: string; className?: string }) {
  const m = PRIORITY_META[priority] ?? PRIORITY_META.normal;
  return <StatusCell tone={m.tone} icon={m.icon} className={className}>{m.label}</StatusCell>;
}

// A switch that is on or off (a signup code, a channel).
export function ActiveBadge({ active, className }: { active: boolean; className?: string }) {
  return active
    ? <StatusCell tone="good" icon={CircleCheck} className={className}>Aktif</StatusCell>
    : <StatusCell tone="neutral" icon={CircleOff} className={className}>Nonaktif</StatusCell>;
}

export const HEALTH_TONE: Record<HealthVerdict, { tone: StatusTone; icon: LucideIcon }> = {
  sehat: { tone: "good", icon: HeartPulse },
  perhatian: { tone: "warn", icon: TriangleAlert },
  bermasalah: { tone: "bad", icon: CircleAlert },
};

// Composite store-health verdict (Sehat / Perhatian / Bermasalah), soft weight: it sits next to the
// status cell and must not compete with it.
export function HealthBadge({ verdict, className }: { verdict: HealthVerdict; className?: string }) {
  const ui = HEALTH_TONE[verdict];
  return <StatusCell tone={ui.tone} icon={ui.icon} weight="soft" className={className}>{verdictMeta[verdict].label}</StatusCell>;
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
function riskLabel(r: RiskReason): { text: string; tone: StatusTone; icon: LucideIcon } {
  switch (r.kind) {
    case "suspended":
      return { text: "Ditangguhkan — toko read-only", tone: "bad", icon: Ban };
    case "grace":
      return { text: `Ditangguhkan ${r.daysLeft} hari lagi`, tone: "bad", icon: Hourglass };
    case "failed_invoice":
      return { text: `${r.count} tagihan GAGAL · ${IDR(r.amount)}`, tone: "bad", icon: CircleX };
    case "unpaid_invoice":
      return { text: `${r.count} tagihan belum dibayar · ${IDR(r.amount)}${r.oldestDays ? ` (${r.oldestDays}h)` : ""}`, tone: "warn", icon: Receipt };
    case "trial_ending":
      return { text: `Trial berakhir ${r.daysLeft} hari lagi`, tone: "warn", icon: Clock3 };
    case "never_ordered":
      return { text: "Belum pernah ada pesanan", tone: "warn", icon: PackageX };
    case "dormant":
      return { text: `Tidak ada pesanan ${r.days} hari`, tone: "neutral", icon: Moon };
  }
}

export function RiskReasonChip({ reason }: { reason: RiskReason }) {
  const { text, tone, icon } = riskLabel(reason);
  // A reason is a sentence, not a one-word state: it may wrap on a phone instead of being cut off,
  // so the cell's fixed height and nowrap are released there (and its inner truncate with them).
  return (
    <StatusCell tone={tone} icon={icon} weight="soft" className="max-w-full font-medium max-md:h-auto max-md:min-h-7 max-md:justify-start max-md:py-1 max-md:whitespace-normal max-md:[&>span]:whitespace-normal">
      {text}
    </StatusCell>
  );
}
