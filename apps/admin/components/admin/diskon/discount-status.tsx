import { StatusCell } from "@tokophi/ui/admin/status-cell";
import type { StatusTone } from "@tokophi/ui/admin/status-tones";
import { CalendarClock, CalendarX, CircleCheck, CirclePause, TicketX, Zap, type LucideIcon } from "lucide-react";
import type { Discount } from "@/lib/types/domain";
import type { FlashSaleRow } from "@/lib/data/flash";

type Meta = { label: string; tone: StatusTone; icon: LucideIcon };

/**
 * THE Seller's mapping from a voucher's and a flash sale's state to the shared status vocabulary
 * (UI-BOARD). The states themselves are decided on the SERVER, on the same clock as the price
 * (`lib/data/discounts.ts` derives `Discount.status`; `lib/data/flash.ts` derives `isLive` /
 * `isUpcoming`) — nothing here reads `Date.now()`. `nonaktif` is the merchant's explicit OFF and wins
 * over the dates; the dates are the schedule (AGENTS.md "Promo, voucher & flash sale").
 */
export const DISCOUNT_STATUS_META: Record<Discount["status"], Meta> = {
  aktif: { label: "Aktif", tone: "good", icon: CircleCheck },
  terjadwal: { label: "Terjadwal", tone: "info", icon: CalendarClock },
  habis: { label: "Kuota habis", tone: "warn", icon: TicketX },
  nonaktif: { label: "Nonaktif", tone: "neutral", icon: CirclePause },
  kadaluarsa: { label: "Kadaluarsa", tone: "done", icon: CalendarX },
};

/** The order the Grup view and the filter tabs list them: what is working now, then what needs a look. */
export const DISCOUNT_STATUS_ORDER: Discount["status"][] = ["aktif", "terjadwal", "habis", "nonaktif", "kadaluarsa"];

export function DiscountStatusCell({ status, className }: { status: Discount["status"]; className?: string }) {
  const m = DISCOUNT_STATUS_META[status];
  return <StatusCell tone={m.tone} icon={m.icon} className={className}>{m.label}</StatusCell>;
}

export type FlashState = "berlangsung" | "terjadwal" | "nonaktif" | "berakhir";

export const FLASH_STATE_META: Record<FlashState, Meta> = {
  berlangsung: { label: "Berlangsung", tone: "good", icon: Zap },
  terjadwal: { label: "Terjadwal", tone: "info", icon: CalendarClock },
  nonaktif: { label: "Nonaktif", tone: "neutral", icon: CirclePause },
  berakhir: { label: "Berakhir", tone: "done", icon: CalendarX },
};

export const FLASH_STATE_ORDER: FlashState[] = ["berlangsung", "terjadwal", "nonaktif", "berakhir"];

/** Same precedence the list badge always had: live, then OFF, then upcoming, else over. */
export function flashState(row: Pick<FlashSaleRow, "isLive" | "isUpcoming" | "status">): FlashState {
  if (row.isLive) return "berlangsung";
  if (row.status === "nonaktif") return "nonaktif";
  if (row.isUpcoming) return "terjadwal";
  return "berakhir";
}

export function FlashStatusCell({ row, className }: { row: Pick<FlashSaleRow, "isLive" | "isUpcoming" | "status">; className?: string }) {
  const m = FLASH_STATE_META[flashState(row)];
  return <StatusCell tone={m.tone} icon={m.icon} className={className}>{m.label}</StatusCell>;
}
