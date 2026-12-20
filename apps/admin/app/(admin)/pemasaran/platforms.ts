import type { TrackingChannelKey, TrackingStatus } from "@/lib/data/tracking";

/**
 * The ad platforms a Seller can connect, as the Seller thinks of them (owner 2026-12-20: "pisah antara
 * tiktok google conv … meta ads"). Four cards over THREE stored channels: Google Analytics 4 and
 * Google Ads share the `google` row (`pixel_id` = GA4 tag, `ads_send_to` = the Ads conversion), so both
 * cards open the same Kelola page, each to its own section.
 *
 * Client-safe on purpose (no DB import): the overview and the Kelola pages both read it.
 */
export type PlatformCard = {
  id: "meta" | "ga4" | "google-ads" | "tiktok";
  channel: TrackingChannelKey;
  name: string;
  /** One line: what connecting it gives the Seller. */
  blurb: string;
  /** Where the Kelola link points (`/pemasaran/<channel>`, plus the section for Google Ads). */
  href: string;
};

export const PLATFORM_CARDS: PlatformCard[] = [
  { id: "meta", channel: "meta", name: "Meta Ads", blurb: "Facebook & Instagram — Pixel dan Conversions API.", href: "/pemasaran/meta" },
  { id: "ga4", channel: "google", name: "Google Analytics 4", blurb: "Kunjungan dan pembelian di GA4.", href: "/pemasaran/google" },
  { id: "google-ads", channel: "google", name: "Google Ads", blurb: "Konversi pembelian untuk kampanye Google Ads.", href: "/pemasaran/google#google-ads" },
  { id: "tiktok", channel: "tiktok", name: "TikTok Ads", blurb: "TikTok Pixel dan Events API.", href: "/pemasaran/tiktok" },
];

/** The words for one card's state. Shared by the cards and the CSV so they cannot drift apart. */
export function cardState(card: PlatformCard, status: TrackingStatus): { label: string; tone: "good" | "warn" | "neutral" } {
  const st = status[card.channel];
  if (card.id === "google-ads") {
    if (st?.ads && st?.adsServer) return { label: "Tag + server aktif", tone: "good" };
    if (st?.ads) return { label: "Aktif", tone: "good" };
    if (st?.adsServer) return { label: "Hanya sisi server", tone: "warn" };
    return { label: "Belum terhubung", tone: "neutral" };
  }
  // The `google` row's tag can be Google Ads alone (`AW-…`); the GA4 card is connected only by a `G-…` id.
  if (card.id === "ga4" && !st?.ga4) return { label: "Belum terhubung", tone: "neutral" };
  if (st?.browser && st?.server) return { label: "Pixel + server aktif", tone: "good" };
  if (st?.browser) return { label: "Pixel aktif", tone: "good" };
  if (st?.server) return { label: "Hanya sisi server", tone: "warn" };
  return { label: "Belum terhubung", tone: "neutral" };
}

/** What each Kelola page says and asks for. Labels are the platforms' own names for the fields. */
export const PLATFORM_PAGES: Record<TrackingChannelKey, {
  title: string;
  desc: string;
  idLabel: string;
  idHint: string;
  idWhere: string;
  serverName: string;
  tokenLabel: string;
  tokenWhere: string;
  /** Meta and TikTok accept a test-event code; GA4's Measurement Protocol has no equivalent here. */
  testCode: { where: string } | null;
}> = {
  meta: {
    title: "Meta Ads",
    desc: "Pasang Meta Pixel di toko dan kirim pembelian lewat Conversions API.",
    idLabel: "Pixel ID",
    idHint: "cth. 1023456789012345",
    idWhere: "Meta Events Manager → Data Sources → pilih Pixel",
    serverName: "Conversions API",
    tokenLabel: "Token akses",
    tokenWhere: "Events Manager → Pixel → Settings → Conversions API → Generate access token",
    testCode: { where: "Events Manager → Test Events" },
  },
  google: {
    title: "Google",
    desc: "Google Analytics 4 untuk kunjungan dan pembelian, Google Ads untuk konversi kampanye.",
    idLabel: "Measurement ID",
    idHint: "G-XXXXXXXXXX",
    idWhere: "GA4 Admin → Data Streams → pilih stream web",
    serverName: "Measurement Protocol",
    tokenLabel: "API secret",
    tokenWhere: "GA4 Admin → Data Streams → stream web → Measurement Protocol API secrets",
    testCode: null,
  },
  tiktok: {
    title: "TikTok Ads",
    desc: "Pasang TikTok Pixel di toko dan kirim pembelian lewat Events API.",
    idLabel: "Pixel ID",
    idHint: "cth. C4A7B8C9D0E1F2G3H4",
    idWhere: "TikTok Ads Manager → Aset → Events",
    serverName: "Events API",
    tokenLabel: "Access token",
    tokenWhere: "Events Manager → pixel Anda → Settings → Generate Access Token",
    testCode: { where: "TikTok Events Manager → Test Events" },
  },
};

export const isPlatformSlug = (s: string): s is TrackingChannelKey => s === "meta" || s === "google" || s === "tiktok";
