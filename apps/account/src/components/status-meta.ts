// THE buyer app's mapping from an order's first-read state to the shared status vocabulary (UI-BOARD).
// The words are the ones `lib/order-view.ts` already owns (`statusOf`), so a board group and a status
// cell can never disagree. The group key is the same rule as `statusOf`: an owed prepaid payment
// outranks the fulfilment state, so every order lands in exactly one group.
// Seven states, seven tones, so neighbouring groups never share a colour edge; each tone has its glyph.
import type { StatusTone } from "@tokophi/ui/admin/status-tones";
import { isUnpaid } from "../data/orders";
import { ORDER_STATUS, PAYMENT_STATUS, statusOf } from "../lib/order-view";

export type OrderGroup = "belum-bayar" | "baru" | "diproses" | "dikirim" | "selesai" | "retur" | "batal";

/** Key order is the board's order: what needs the buyer first, then the lifecycle, then the closed ends. */
export const ORDER_GROUP_META: Record<OrderGroup, { label: string; tone: StatusTone }> = {
  "belum-bayar": { label: PAYMENT_STATUS.menunggu, tone: "warn" },
  baru: { label: ORDER_STATUS.baru.label, tone: "neutral" },
  diproses: { label: ORDER_STATUS.diproses.label, tone: "info" },
  dikirim: { label: ORDER_STATUS.dikirim.label, tone: "progress" },
  selesai: { label: ORDER_STATUS.selesai.label, tone: "good" },
  retur: { label: ORDER_STATUS.retur.label, tone: "bad" },
  batal: { label: ORDER_STATUS.batal.label, tone: "done" },
};
export const ORDER_GROUP_ORDER = Object.keys(ORDER_GROUP_META) as OrderGroup[];

type Orderish = { status: string; payment: { method: string; status: string } | null };

/** The one group an order belongs to; an unknown status falls in with "baru" rather than vanishing. */
export function groupOf(o: Orderish): OrderGroup {
  if (isUnpaid(o)) return "belum-bayar";
  return o.status in ORDER_GROUP_META ? (o.status as OrderGroup) : "baru";
}

/** The cell for one order: its group's tone with `statusOf`'s word (identical for every known status). */
export const orderStatusCell = (o: Orderish) => ({ label: statusOf(o).label, tone: ORDER_GROUP_META[groupOf(o)].tone });
