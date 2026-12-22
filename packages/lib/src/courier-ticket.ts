// Courier tickets (Mengantar Ticket API, public docs 2.4.0): the vocabulary and the rules the Seller's screens and
// the server both read. Pure data — the client half never imports `./mengantar`.

export const COURIER_TICKET_TYPES = ["order", "damaged", "rts"] as const;
export type CourierTicketType = (typeof COURIER_TICKET_TYPES)[number];

export const TICKET_TYPE_LABEL: Record<CourierTicketType, string> = {
  order: "Kendala pengiriman",
  damaged: "Klaim rusak atau hilang",
  rts: "Klaim retur",
};

/** What a new `order` ticket may ask for (`Others` is readable but the API refuses it on create). */
export const COURIER_TICKET_CATEGORIES = [
  { key: "StuckProgress", label: "Paket tidak bergerak" },
  { key: "RequestRedelivery", label: "Kirim ulang" },
  { key: "RequestUpdateStatus", label: "Status tidak sesuai" },
  { key: "RequestTakeself", label: "Diambil sendiri" },
  { key: "RequestHold", label: "Tahan paket" },
  { key: "CancelShipment", label: "Kembalikan paket" },
] as const;
export type CourierTicketCategory = (typeof COURIER_TICKET_CATEGORIES)[number]["key"];

export type CourierTicketStatus = "Open" | "Replied" | "Pending" | "Closed";
export type ClaimResult = "Pending" | "Checking" | "Waiting" | "Appeal" | "Approved" | "Disapproved";
export const CLAIM_LABEL: Record<ClaimResult, string> = {
  Pending: "Klaim belum dicek",
  Checking: "Klaim sedang dicek",
  Waiting: "Klaim menunggu info",
  Appeal: "Banding dicek ulang",
  Approved: "Klaim disetujui",
  Disapproved: "Klaim ditolak",
};

export type CourierTicket = {
  id: string;
  type: CourierTicketType;
  awb: string;
  category: string | null;
  status: CourierTicketStatus;
  claim: ClaimResult | null;
  claimAmount: number | null;
  /** Closed for good: the claim was approved in full. */
  locked: boolean;
  createdAt: string | null;
  updatedAt: string | null;
};
export type CourierTicketMessage = { from: "SELLER" | "MENGANTAR" | "EXPEDITION" | "SYSTEM"; text: string; attachments: string[]; at: string | null };
export type CourierTicketDetail = CourierTicket & { messages: CourierTicketMessage[]; pastDeadline: boolean };

export const TICKET_MESSAGE = { createMin: 30, replyMin: 5, max: 2000 } as const;
export const TICKET_PHOTOS_MAX = 9;
export const TICKET_PHOTO_MAX_BYTES = 2 * 1024 * 1024;

export const courierTicketTitle = (t: Pick<CourierTicket, "type" | "category">): string =>
  (t.type === "order" && COURIER_TICKET_CATEGORIES.find((c) => c.key === t.category)?.label) || TICKET_TYPE_LABEL[t.type];

/**
 * Which ticket types this order can plausibly have. Mengantar decides for real; this only hides the ones it would
 * certainly refuse: a return claim needs a returned parcel and never works for SPX, a damage/loss claim needs a
 * delivered, returned or troubled one.
 */
export function ticketTypesFor(o: { status: string; courier: string | null; problem: boolean }): CourierTicketType[] {
  if (o.status === "batal") return [];
  const returned = o.status === "retur";
  return COURIER_TICKET_TYPES.filter((t) => {
    if (t === "damaged") return returned || o.status === "selesai" || o.problem;
    if (t === "rts") return returned && (o.courier ?? "").trim().toLowerCase() !== "spx";
    return true;
  });
}

/** Mengantar's fixed refusal codes in the seller's words. An unknown code keeps the provider's own sentence. */
const REFUSAL: Record<string, string> = {
  ORDER_NOT_FOUND: "Resi ini tidak ditemukan di akun Mengantar toko.",
  TICKET_NOT_FOUND: "Tiket ini tidak ditemukan di akun Mengantar toko.",
  ORDER_NOT_PAID: "Ongkir pesanan ini belum dibayar, jadi tiket belum bisa dibuat.",
  NO_TRACKING_NUMBER: "Kurir belum menerbitkan resi, jadi tiket belum bisa dibuat.",
  TICKET_ALREADY_EXISTS: "Pesanan ini sudah punya tiket jenis ini. Lanjutkan di tiket yang ada.",
  STATUS_NOT_ELIGIBLE: "Status paket di Mengantar belum memenuhi syarat untuk klaim ini.",
  NOT_AVAILABLE_FOR_COURIER: "Kurir ini tidak menerima jenis klaim tersebut.",
  PACKAGE_DECLARED_NOT_RECEIVED: "Paket ini sudah dilaporkan tidak diterima. Pakai klaim rusak atau hilang.",
  OTHER_PLATFORM_ORDER: "Klaim pesanan ini diurus di platform asalnya.",
  UNSUPPORTED_FILE_TYPE: "Foto harus JPG atau PNG.",
  FILE_TOO_LARGE: "Foto maksimal 2 MB.",
  INVALID_ATTACHMENT: "Ada foto yang tidak dikenali. Hapus lalu unggah ulang.",
  TOO_MANY_ATTACHMENTS: `Maksimal ${TICKET_PHOTOS_MAX} foto.`,
  TICKET_LOCKED: "Klaim ini sudah disetujui penuh, tiketnya terkunci.",
  REQUEST_IN_PROGRESS: "Permintaan sebelumnya masih diproses. Coba lagi beberapa detik.",
  TOO_MANY_REQUESTS: "Terlalu banyak unggahan. Tunggu sebentar lalu coba lagi.",
};
export const ticketRefusal = (r: { code?: string; error: string }): string => (r.code && REFUSAL[r.code]) || r.error;
