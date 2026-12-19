// Client-safe half of the Pesanan list contract: types + label tables the UI needs.
//
// It lives HERE and not in `lib/data/orders.ts` for one hard reason: that module is `server-only`,
// so importing a constant from it into a `"use client"` file drags the whole DB/auth chain into the
// browser bundle and the build fails. Same split as `lib/rbac-policy.ts` (client-safe) vs
// `lib/rbac.ts` (server). `lib/data/orders.ts` re-exports these so server code has one import.

import type { CommissionState } from "@/lib/commission-state";

export type OrderTab = "semua" | "belum_bayar" | "perlu_dikirim" | "dikirim" | "selesai" | "pengembalian";
export type OrderSearchField = "no" | "pembeli" | "produk" | "resi";

export const ORDER_TABS: { value: OrderTab; label: string }[] = [
  { value: "semua", label: "Semua" },
  { value: "belum_bayar", label: "Belum Bayar" },
  { value: "perlu_dikirim", label: "Perlu Dikirim" },
  { value: "dikirim", label: "Dikirim" },
  { value: "selesai", label: "Selesai" },
  { value: "pengembalian", label: "Pengembalian/Pembatalan" },
];

export const ORDER_SEARCH_FIELDS: { value: OrderSearchField; label: string; placeholder: string }[] = [
  { value: "no", label: "No. Pesanan", placeholder: "Cari no. pesanan…" },
  { value: "pembeli", label: "Nama Pembeli", placeholder: "Cari nama pembeli…" },
  { value: "produk", label: "Produk", placeholder: "Cari nama produk…" },
  { value: "resi", label: "No. Resi", placeholder: "Cari no. resi…" },
];

export const PAYMENT_METHOD_LABEL: Record<string, string> = {
  transfer: "Transfer Bank", qris: "QRIS", ovo: "OVO", gopay: "GoPay",
  dana: "DANA", va: "Virtual Account", cod: "COD (Bayar di Tempat)",
};

/**
 * The `payment_method` enum's values, derived from the labels above so the two cannot drift.
 *
 * Exists because `/pesanan?bayar=<anything>` used to reach `p.method = $1::payment_method` unvalidated
 * and answer **500** — while `tab` and `field`, the two parameters beside it, were both checked.
 */
export const PAYMENT_METHODS = Object.keys(PAYMENT_METHOD_LABEL);

export type OrderListLine = {
  title: string;
  variant: string | null;
  qty: number;
  image: string | null;
  emoji: string | null;
};

export type OrderListRow = {
  id: string;            // "#INV-4819"
  number: string;        // "INV-4819"
  buyer: string;         // ship_recipient snapshot (migration 0042), customer name as fallback
  city: string;
  address: string | null;
  total: number;
  sellerEntitlement: number;
  goodsDiscount: number;
  shippingDiscount: number;
  allocationLegacy: boolean;
  paymentMethod: string | null;  // payments.method, null when the order has no payment row
  paid: boolean;                 // financial_status = 'dibayar'
  status: "baru" | "diproses" | "dikirim" | "selesai" | "batal" | "retur";
  courier: string | null;
  awb: string | null;
  // The courier flagged this parcel (orders.problem_at, 0062). NULL = nothing known to be wrong.
  // Set by the tracking poller and cleared again as soon as the parcel moves, so a badge built on it
  // means "stuck NOW", not "was ever stuck". Not a status: the order is still `dikirim`.
  problem: boolean;
  problemNote: string | null;
  // The affiliate whose code/link brought this order, with the commission frozen at order time (0116).
  // NULL = no affiliate. This is a SELLER-side obligation: it is not deducted from the order or the balance.
  affiliate: { code: string; name: string; commissionIdr: number; state: CommissionState } | null;
  minutesAgo: number;            // computed on the server — no clock in the render path
  lines: OrderListLine[];        // first 2, for the product-led row
  lineCount: number;
  totalQty: number;
};

export type OrderTabCounts = Record<OrderTab, number>;

export type OrderListResult = {
  rows: OrderListRow[];
  counts: OrderTabCounts;   // respect search + courier + method, so each count === rows on that tab
  total: number;            // rows on the ACTIVE tab, after filters
  page: number;
  pageCount: number;
  pageSize: number;
  couriers: string[];                                  // distinct orders.courier — near-empty today
  methods: { value: string; label: string; count: number }[];
};

// ── UI-BOARD: the Grup and Papan views ───────────────────────────────────────────────────────────

export type OrderStatusKey = OrderListRow["status"];

/** Board order of the statuses: the flow first, then the two ways out of it. */
export const ORDER_STATUS_KEYS: OrderStatusKey[] = ["baru", "diproses", "dikirim", "selesai", "batal", "retur"];

/**
 * The statuses a tab CAN contain (the tab predicates in `lib/data/orders.ts` `TAB_WHERE`). A board
 * under "Dikirim" draws one column, not five that can never hold a card.
 */
export const TAB_STATUSES: Record<OrderTab, OrderStatusKey[]> = {
  semua: ORDER_STATUS_KEYS,
  belum_bayar: ["baru", "diproses"],
  perlu_dikirim: ["baru", "diproses"],
  dikirim: ["dikirim"],
  selesai: ["selesai"],
  pengembalian: ["batal", "retur"],
};

export type OrderView = "tabel" | "grup" | "papan";
export const ORDER_VIEWS: OrderView[] = ["tabel", "grup", "papan"];

/** What a board row or card needs. Every table row (`OrderListRow`) is one, so the row helpers take this. */
export type OrderBoardRow = Pick<
  OrderListRow,
  | "id" | "number" | "buyer" | "city" | "total" | "paymentMethod" | "paid" | "status"
  | "courier" | "awb" | "problem" | "problemNote" | "minutesAgo" | "lines" | "lineCount" | "totalQty"
>;

export type OrderBoardGroup = {
  status: OrderStatusKey;
  /** Every order of this status under the active tab and filters, not only the rows below. */
  count: number;
  /** Sum of `orders.total_idr` over those same orders: the amount the table's Total column shows. */
  total: number;
  /** The newest `perStatus` of them. */
  rows: OrderBoardRow[];
};

export type OrderBoardResult = { groups: OrderBoardGroup[]; perStatus: number };

/**
 * The payment word beside an order. A cancelled order that was never paid has nothing left to
 * collect, so it carries no payment state at all (a "Belum dibayar" beside "Batal" read as a task).
 */
export function paymentState(o: Pick<OrderListRow, "status" | "paid">): { paid: boolean; label: string } | null {
  if (o.status === "batal" && !o.paid) return null;
  return { paid: o.paid, label: o.paid ? "Dibayar" : "Belum dibayar" };
}

export const paymentMethodLabel = (o: Pick<OrderListRow, "paymentMethod">) =>
  o.paymentMethod ? (PAYMENT_METHOD_LABEL[o.paymentMethod] ?? o.paymentMethod) : "Tanpa pembayaran";
