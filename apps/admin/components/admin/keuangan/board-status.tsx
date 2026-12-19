import type { StatusTone } from "@tokophi/ui/admin/status-tones";
import {
  ArrowDownToLine,
  Ban,
  BadgeCheck,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CirclePause,
  Clock3,
  Handshake,
  Hourglass,
  Loader,
  MessageCircleReply,
  PhoneOutgoing,
  Send,
  Target,
  Trophy,
  TriangleAlert,
  Truck,
  UserRoundSearch,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { CommissionState } from "@/lib/commission-state";
import type { BillingStatus } from "@tokophi/lib/billing";
import type { FollowupStatus, LeadStage } from "@/lib/types/domain";

/**
 * The Seller's money, affiliate and CRM states mapped onto the shared status vocabulary (UI-BOARD P3).
 * Same shape as `components/admin/order-status.tsx`: one tone + one glyph + the merchant's word per
 * state, so a column of `StatusCell`s reads as distinct bands and the word is always there.
 *
 * Tone rule used throughout: `good` = finished well, `warn` = waiting on YOU (or on time), `progress`
 * = moving without you, `info` = new / informational, `bad` = failed, `done` = closed without a result,
 * `neutral` = parked. Labels are copied from the screens they replace; none were reworded.
 */
export type StatusMeta = { label: string; tone: StatusTone; icon: LucideIcon };

/** A Saldo (riwayat) ledger movement, in the merchant's words — `payout` rows are stored `available`. */
export type MovementState = "proses" | "belum" | "ditarik";
export const MOVEMENT_STATUS: Record<MovementState, StatusMeta> = {
  proses: { label: "Dalam proses", tone: "warn", icon: Hourglass },
  belum: { label: "Belum ditarik", tone: "good", icon: Wallet },
  ditarik: { label: "Sudah ditarik", tone: "info", icon: ArrowDownToLine },
};
export function movementState(m: { kind: string; status: string }): MovementState {
  if (m.kind === "payout") return "ditarik";
  return m.status === "pending" ? "proses" : "belum";
}

/** `payouts.status` (frozen history, SOM-6a). Unknown values fall back to a neutral cell with the raw word. */
export const PAYOUT_STATUS: Record<string, StatusMeta> = {
  menunggu: { label: "Menunggu", tone: "warn", icon: Clock3 },
  diproses: { label: "Diproses", tone: "progress", icon: Loader },
  selesai: { label: "Selesai", tone: "good", icon: CircleCheck },
  gagal: { label: "Gagal", tone: "bad", icon: TriangleAlert },
};
export const payoutStatus = (s: string): StatusMeta => PAYOUT_STATUS[s] ?? { label: s, tone: "neutral", icon: CircleDashed };

/** Affiliate commission lifecycle (`lib/commission-state.ts` owns the labels; this adds tone + glyph). */
export const COMMISSION_STATUS: Record<CommissionState, StatusMeta> = {
  belum_selesai: { label: "Pesanan berjalan", tone: "progress", icon: Truck },
  ditahan: { label: "Masa retur", tone: "neutral", icon: Hourglass },
  siap: { label: "Siap dibayar", tone: "warn", icon: Wallet },
  dibayar: { label: "Dibayar", tone: "good", icon: BadgeCheck },
  batal: { label: "Batal", tone: "done", icon: Ban },
};
/** Board order: the job first (pay), then what is coming, then the closed ones. */
export const COMMISSION_ORDER: CommissionState[] = ["siap", "ditahan", "belum_selesai", "dibayar", "batal"];

/** An affiliate's application / membership. */
export type AffiliateStatus = "menunggu" | "aktif" | "nonaktif" | "ditolak";
export const AFFILIATE_STATUS: Record<AffiliateStatus, StatusMeta> = {
  menunggu: { label: "Menunggu persetujuan", tone: "warn", icon: UserRoundSearch },
  aktif: { label: "Aktif", tone: "good", icon: CircleCheck },
  nonaktif: { label: "Nonaktif", tone: "neutral", icon: CirclePause },
  ditolak: { label: "Ditolak", tone: "done", icon: Ban },
};
/** Applicants first (they need a decision), then the ones earning, then the closed ones. */
export const AFFILIATE_ORDER: AffiliateStatus[] = ["menunggu", "aktif", "nonaktif", "ditolak"];

/** The TokoΦ subscription, effective status. The WORD is `BillingState.label` (it carries the detail). */
export const BILLING_TONE: Record<BillingStatus, { tone: StatusTone; icon: LucideIcon }> = {
  trial: { tone: "info", icon: CircleDot },
  active: { tone: "good", icon: CircleCheck },
  past_due: { tone: "warn", icon: Clock3 },
  suspended: { tone: "bad", icon: TriangleAlert },
};

/** CRM lead stages, in board order; `kalah` is off the board (still counted for the closing rate). */
export const LEAD_STAGE: Record<LeadStage, StatusMeta> = {
  baru: { label: "Baru", tone: "neutral", icon: CircleDashed },
  dihubungi: { label: "Dihubungi", tone: "info", icon: PhoneOutgoing },
  nego: { label: "Negosiasi", tone: "warn", icon: Handshake },
  closing: { label: "Closing", tone: "progress", icon: Target },
  menang: { label: "Menang", tone: "good", icon: Trophy },
  kalah: { label: "Kalah", tone: "done", icon: Ban },
};
export const LEAD_BOARD: LeadStage[] = ["baru", "dihubungi", "nego", "closing", "menang"];

/** A WhatsApp follow-up. */
export const FOLLOWUP_STATUS: Record<FollowupStatus, StatusMeta> = {
  menunggu: { label: "Menunggu", tone: "warn", icon: Clock3 },
  terkirim: { label: "Terkirim", tone: "info", icon: Send },
  dibalas: { label: "Dibalas", tone: "good", icon: MessageCircleReply },
  selesai: { label: "Selesai", tone: "neutral", icon: CircleCheck },
};
