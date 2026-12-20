// Support tickets (SUPPORT-CENTER, migration 0142): the vocabulary BOTH sides read — the Seller's
// Bantuan and the Super Admin inbox — so a category or a priority means one thing on each screen.
// Pure data; the DB holds the same values as text + CHECK.

export const TICKET_CATEGORIES = [
  { key: "pesanan", label: "Pesanan" },
  { key: "pembayaran", label: "Pembayaran" },
  { key: "pengiriman", label: "Pengiriman" },
  { key: "produk", label: "Produk & katalog" },
  { key: "akun", label: "Akun & akses" },
  { key: "langganan", label: "Langganan & tagihan" },
  { key: "teknis", label: "Kendala teknis" },
  { key: "lainnya", label: "Lainnya" },
] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number]["key"];

export const TICKET_PRIORITIES = [
  { key: "rendah", label: "Rendah" },
  { key: "normal", label: "Normal" },
  { key: "tinggi", label: "Tinggi" },
  { key: "mendesak", label: "Mendesak" },
] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number]["key"];

export const isTicketCategory = (v: unknown): v is TicketCategory => TICKET_CATEGORIES.some((c) => c.key === v);
export const isTicketPriority = (v: unknown): v is TicketPriority => TICKET_PRIORITIES.some((p) => p.key === v);

export const categoryLabel = (k: string) => TICKET_CATEGORIES.find((c) => c.key === k)?.label ?? "Lainnya";
export const priorityLabel = (k: string) => TICKET_PRIORITIES.find((p) => p.key === k)?.label ?? "Normal";

/** The priority a new ticket starts at. Money and orders are where a Seller is losing sales today;
 *  only the platform changes it afterwards (the Seller never picks a priority). */
export const defaultPriority = (c: TicketCategory): TicketPriority =>
  c === "pembayaran" || c === "pesanan" ? "tinggi" : "normal";

/** Subject / message bounds, enforced by both write paths. */
export const SUBJECT_MAX = 160;
export const MESSAGE_MAX = 5000;
