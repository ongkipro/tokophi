// Does THIS store's checkout actually quote through Mengantar right now — and if not, why?
//
// SOM-9 (ADR 0023): TokoΦ ships exclusively through each store's own Mengantar account.
// This mirrors the order of checks in `quoteShipping` / `quoteMengantar`, so the sentence names
// the FIRST thing blocking checkout shipping. Pure, so it is tested without a database.

export type MengantarReadinessInput = {
  /** Kept for caller compatibility; since SOM-9 every store ships via Mengantar. */
  storeOnMengantar: boolean;
  /** Kept for caller compatibility (`getProviderConfig().shipping === "mengantar"`). */
  switchOn: boolean;
  /** `MENGANTAR_ENV` explicitly named in this process (`envSource === "env"`). */
  envNamed: boolean;
  /** `store_mengantar_accounts.state` for the active env (`none` when there is no row). */
  state: string;
  /** The platform can register a store's account RIGHT NOW (Partner origin + partner id/secret). */
  canRegister: boolean;
  /** `store_mengantar_accounts.last_error_code` — splits `pending` into "waiting on the owner" vs "waiting on us". */
  lastErrorCode?: string | null;
  /** `store_settings.sender_mengantar_area_id` is set. */
  hasPickupArea: boolean;
  /** `store_settings.sender_kecamatan_id` is set (the pickup address was saved at all). */
  hasPickupAddress: boolean;
  /** SOM-7c: store is suspended/closed on TokoΦ — new Mengantar calls are paused while in-transit parcels continue tracking. */
  suspended?: boolean;
};

export type MengantarReadiness =
  | { active: true; reason: null; fix: null }
  | { active: false; reason: string; fix: "alamat" | "akun" | null };

const WAITING = "ongkir checkout belum aktif sampai akun Mengantar terhubung";

export function mengantarReadiness(i: MengantarReadinessInput): MengantarReadiness {
  if (i.suspended) {
    return {
      active: false,
      reason: "Toko sedang ditangguhkan oleh TokoΦ — cek ongkir dan pembuatan pengiriman Mengantar dijeda sementara; paket yang sedang dikirim tetap dilacak.",
      fix: null,
    };
  }
  if (!i.storeOnMengantar) return { active: false, reason: `Toko ini belum diaktifkan untuk Mengantar — ${WAITING}.`, fix: null };
  if (!i.switchOn || !i.envNamed) {
    return { active: false, reason: "TokoΦ belum mengaktifkan lingkungan Mengantar untuk checkout.", fix: null };
  }
  if (i.state !== "connected") {
    const r = accountNotReady(i.state, i.lastErrorCode ?? null);
    if (r.fix === "akun" && !i.canRegister) {
      return { active: false, reason: `Pendaftaran akun Mengantar untuk toko belum dibuka TokoΦ. Sementara itu ${WAITING}.`, fix: null };
    }
    return r;
  }
  if (!i.hasPickupAddress) {
    return { active: false, reason: "Alamat pengambilan toko belum diisi — Mengantar tidak bisa menghitung ongkir tanpa itu.", fix: "alamat" };
  }
  if (!i.hasPickupArea) {
    return {
      active: false,
      reason: "Kecamatan/kelurahan alamat pengambilan belum dikenali Mengantar. Pilih ulang kelurahannya di Pengaturan → Pengiriman agar ongkir checkout aktif.",
      fix: "alamat",
    };
  }
  return { active: true, reason: null, fix: null };
}

function accountNotReady(state: string, code: string | null): MengantarReadiness {
  switch (state) {
    case "pending":
      if (code === "awaiting_consent") {
        return { active: false, reason: `Akun Mengantar toko menunggu persetujuan pemilik di Pengaturan → Pengiriman. Sementara itu ${WAITING}.`, fix: "akun" };
      }
      if (code === "awaiting_approval") return { active: false, reason: `Akun Mengantar dibuat setelah toko disetujui TokoΦ. Sementara itu ${WAITING}.`, fix: null };
      return { active: false, reason: `Akun Mengantar toko sedang didaftarkan otomatis. Sementara itu ${WAITING}.`, fix: null };
    case "registering":
    case "rotating":
      return { active: false, reason: `Akun Mengantar toko sedang diproses. Sementara itu ${WAITING}.`, fix: null };
    case "blocked":
      if (code === "SELLER_DEACTIVATED") {
        return {
          active: false,
          reason: "Akun Mengantar toko dinonaktifkan oleh Mengantar — checkout dan pembuatan pengiriman Mengantar dijeda sementara sampai akun diaktifkan kembali.",
          fix: null,
        };
      }
      return { active: false, reason: "Akun Mengantar toko perlu ditinjau tim TokoΦ — hubungi dukungan TokoΦ.", fix: null };
    case "email_taken":
      return {
        active: false,
        reason: `Email ini sudah terdaftar di Mengantar. Pakai email lain khusus untuk TokoΦ di Pengaturan → Pengiriman. Sementara itu ${WAITING}.`,
        fix: "akun",
      };
  }
  return { active: false, reason: `Akun Mengantar toko belum terhubung, jadi ${WAITING}.`, fix: "akun" };
}

export type MengantarNotice = { title: string; body: string; href: string; cta: string };

export function mengantarNotice(r: MengantarReadiness, canFix: boolean): MengantarNotice | null {
  if (r.active || r.fix === null || !canFix) return null;
  return r.fix === "akun"
    ? {
        title: "Hubungkan akun Mengantar toko",
        body: r.reason,
        href: "/pengaturan?section=pengiriman",
        cta: "Buka Pengaturan Pengiriman",
      }
    : {
        title: "Periksa alamat pengambilan toko",
        body: r.reason,
        href: "/pengaturan?section=pengiriman",
        cta: "Buka Alamat Gudang",
      };
}

/** Documented invoice types and statuses (`GET /invoices`) in the seller's words; an unknown value is shown as sent. */
const INVOICE_LABEL: Record<string, string> = {
  typePayment: "Bayar ongkir",
  typeRefund: "Pengembalian saldo",
  typeAddBalance: "Isi saldo",
  typeWithdraw: "Tarik dana",
  typeReconciliation: "Pencairan COD",
  statusCleared: "Selesai",
  statusPending: "Menunggu",
  statusProcessing: "Diproses",
  statusFailed: "Gagal",
  statusExpired: "Kedaluwarsa",
};
export const mengantarInvoiceLabel = (v: string | null): string => (v ? (INVOICE_LABEL[v] ?? v) : "—");
