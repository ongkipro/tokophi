import { DEFAULT_PROMO_SOURCE, promoSourceLabel } from "@tokophi/lib/affiliate";
import type { DaySpan } from "@tokophi/lib/date-range";
import { NO_FIGURE, num } from "@tokophi/lib/format";
import type { CommissionState, MyStore } from "../data/affiliate";

export const STATUS_LABEL = {
  menunggu: { text: "Menunggu persetujuan", tone: "warning" },
  aktif: { text: "Aktif", tone: "success" },
  ditolak: { text: "Ditolak", tone: "destructive" },
  nonaktif: { text: "Nonaktif", tone: "secondary" },
} as const;

/** What each programme status means for the affiliate, in one sentence — and what to do next. */
export const STATUS_NOTE: Record<MyStore["status"], string> = {
  aktif: "",
  menunggu: "Seller sedang meninjau pendaftaran Anda. Link dan kode akan aktif setelah disetujui.",
  ditolak: "Seller tidak menyetujui pendaftaran ini. Hubungi toko jika ada pertanyaan.",
  nonaktif: "Seller menonaktifkan kode ini. Pesanan baru tidak menghasilkan komisi; komisi yang sudah tercatat tetap tampil.",
};

/** Programme list order: what can earn money now first, closed ones last; name order within a group. */
const STATUS_ORDER: Record<MyStore["status"], number> = { aktif: 0, menunggu: 1, nonaktif: 2, ditolak: 3 };
export const byStatus = <T extends { status: MyStore["status"] }>(a: T, b: T) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status];

/** The plain-language meaning of each commission state (Komisi filter). */
export const STATE_MEANING: Record<CommissionState, string> = {
  belum_selesai: "Pesanan masih diproses atau dikirim. Komisi dihitung, tapi masa tahan belum mulai.",
  ditahan: "Pesanan sudah selesai dan sedang dalam masa tahan untuk retur.",
  siap: "Masa tahan sudah lewat. Tinggal ditransfer oleh toko ke rekening Anda.",
  dibayar: "Toko sudah mentransfer komisi ini dan menandainya dibayar.",
  batal: "Pesanan dibatalkan atau diretur, jadi tidak ada komisi.",
};

/** Where an affiliate asks for a password reset ("Lupa kata sandi?"). Owner decision 2026-11-14: this address,
 *  not the landing page's public `IDENTITY.email` — an operator reads it and resets in Super Admin → Affiliate. */
export const SUPPORT_EMAIL = "ongkiardiansyah@gmail.com";

/** `https://wa.me/?text=…` — WhatsApp's own share link: the affiliate picks the chat; no API, no number. */
export function waShareUrl(storeName: string, link: string): string {
  const text = `Lihat koleksi ${storeName} di sini:\n${link}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export const STATE_LABEL = {
  belum_selesai: { text: "Pesanan belum selesai", tone: "secondary" },
  ditahan: { text: "Ditahan", tone: "warning" },
  siap: { text: "Siap dibayar", tone: "success" },
  dibayar: { text: "Sudah dibayar", tone: "info" },
  batal: { text: "Batal", tone: "destructive" },
} as const satisfies Record<CommissionState, { text: string; tone: string }>;

export const dateId = (d: Date) => d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" });

/** The badge text with the one date that matters for that state: until when it is held, or when it was paid. */
export function stateText(c: { state: CommissionState; eligibleAt: Date | null; paidAt: Date | null }): string {
  if (c.state === "ditahan" && c.eligibleAt) return `Ditahan s.d. ${dateId(c.eligibleAt)}`;
  if (c.state === "dibayar" && c.paidAt) return `Dibayar ${dateId(c.paidAt)}`;
  return STATE_LABEL[c.state].text;
}

/** 1000 bps → "10%", 750 → "7,5%" (id-ID decimal comma). */
export const ratePct = (bps: number) => `${(bps / 100).toLocaleString("id-ID", { maximumFractionDigits: 2 })}%`;

/** Link opens in `span`. "—" when the whole period lies before counting began: unknown is not zero. */
export const clicksText = (clicks: number, span: DaySpan, since: string | null): string =>
  since === null || span.to < since ? NO_FIGURE : num(clicks);

/** A saved link's second line: where it is shared, and the page it opens unless that is the front page. */
export function linkNote(l: { source: string | null; path: string }): string {
  const place = !l.source || l.source === DEFAULT_PROMO_SOURCE ? "Lainnya" : promoSourceLabel(l.source);
  return l.path === "/" ? place : `${place} · ${l.path}`;
}
/** The row for orders and clicks that did not come through a saved link. */
export const MAIN_LINK = "Link utama";
export const mainLinkNote = (code: string) => `Kode ${code}, termasuk kode yang diketik pembeli`;
