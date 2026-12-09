export interface MarketingRoute {
  href: string;
  label: string;
  shortLabel?: string;
  hint: string;
}

export const MARKETING_ROUTES: readonly MarketingRoute[] = [
  { href: "/fitur/", label: "Fitur", hint: "Store Builder, pembayaran, 8 kurir, iklan & afiliasi" },
  { href: "/cara-kerja/", label: "Cara kerja", hint: "Dari daftar toko sampai pesanan pertama terkirim" },
  { href: "/pembayaran-pengiriman/", label: "Bayar & kirim", hint: "Transfer langsung, plugin QRIS/VA, COD & ongkir" },
  { href: "/harga/", label: "Harga", hint: "Satu paket flat, uji coba 3 hari, 0% komisi" },
  { href: "/demo/", label: "Demo", hint: "Coba belanja di toko demo langsung dari ponsel" },
] as const;

/** Seller help center (apps/docs), its own site since 2026-10-12. */
export const PANDUAN_URL = import.meta.env.PUBLIC_PANDUAN_URL || "https://panduan.tokophi.com";

/** Store affiliate portal (apps/affiliate), live since ADR 0022. */
export const AFFILIATE_URL = import.meta.env.PUBLIC_AFFILIATE_URL || "https://affiliate.tokophi.com";

export function isCurrentRoute(currentPath: string, href: string): boolean {
  if (href === "/") return currentPath === "/";
  return currentPath === href || currentPath.startsWith(href);
}
