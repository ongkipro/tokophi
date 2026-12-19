import type { OrderBoardRow, OrderStatusKey } from "@/components/admin/pesanan/order-list-types";

/**
 * The legal transitions of an order, MIRRORED from `ALLOWED` in `lib/order-status.ts`.
 *
 * That table is a local inside `applyOrderStatusChange` and its module imports the schema, so a
 * client component cannot read it. This copy decides only what the board OFFERS; the server action
 * `setOrderStatus` stays the boundary and refuses anything else. `order-moves.test.ts` reads the
 * source table and fails when the two differ.
 */
export const LEGAL_MOVES: Record<OrderStatusKey, OrderStatusKey[]> = {
  baru: ["diproses", "dikirim", "batal"],
  diproses: ["dikirim", "selesai", "batal", "retur"],
  dikirim: ["selesai", "batal", "retur", "diproses"],
  selesai: ["retur"],
  batal: [],
  retur: [],
};

export type BoardMove = "diproses" | "dikirim" | "selesai" | "batal";

/**
 * What a seller may assert BY HAND from the board: the same moves the list and the order page already
 * offer as buttons, and no more. Legal but left out on purpose:
 *   · `retur` needs a reason and has its own dialog on the order page;
 *   · `dikirim → diproses` is what voiding a shipment does, never a hand edit;
 *   · `baru → dikirim` and `diproses → selesai` exist for courier tracking that skips an event.
 */
const BOARD_MOVES: Record<OrderStatusKey, BoardMove[]> = {
  baru: ["diproses", "batal"],
  diproses: ["dikirim", "batal"],
  dikirim: ["selesai", "batal"],
  selesai: [],
  batal: [],
  retur: [],
};

/** The moves to offer for THIS order. An unpaid non-COD order cannot enter fulfilment (O-10). */
export function boardMovesFor(o: Pick<OrderBoardRow, "status" | "paid" | "paymentMethod">): BoardMove[] {
  const unpaid = !o.paid && o.paymentMethod !== "cod";
  return BOARD_MOVES[o.status].filter(
    (to) => LEGAL_MOVES[o.status].includes(to) && !(unpaid && o.status === "baru" && to === "diproses"),
  );
}
