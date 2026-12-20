// Client-safe half of the conversion engine summary (TRACK-ENGINE T2): which match keys each platform
// attributes with, and the percentage helper the panel renders with. The query lives in
// `lib/data/tracking.ts` (server-only).
//
// ⚠️ `fbc` is NOT proof of an ad (Meta appends fbclid to organic links too), so it is labelled as a
// click from Meta, never as a paid click. Only `gclid`/`gbraid`/`ttclid` are paid-only.
/**
 * The engine's four destinations — the same four cards as the Pemasaran overview. `google-ads` is the
 * Google Ads server delivery (TRACK-ENGINE T1): a `google` delivery row whose event is `ADS_EVENT`.
 */
export type EngineKey = "meta" | "google" | "google-ads" | "tiktok";
export const ENGINE_ORDER: EngineKey[] = ["meta", "google", "google-ads", "tiktok"];

/** Event name of a Google Ads server delivery. The ONE definition: enqueue, cron and readers import it. */
export const ADS_EVENT = "AdsPurchase";

export const ENGINE_KEYS: Record<EngineKey, { key: string; label: string }[]> = {
  meta: [
    { key: "fbp", label: "Cookie Meta" },
    { key: "fbc", label: "Klik dari Meta" },
    { key: "email", label: "Email" },
    { key: "phone", label: "No. HP" },
  ],
  google: [
    { key: "gaClientId", label: "ID pengunjung GA4" },
    { key: "gclid", label: "Klik iklan Google" },
    { key: "email", label: "Email" },
    { key: "phone", label: "No. HP" },
  ],
  "google-ads": [
    { key: "gclid", label: "Klik iklan Google" },
    { key: "email", label: "Email" },
    { key: "phone", label: "No. HP" },
  ],
  tiktok: [
    { key: "ttp", label: "Cookie TikTok" },
    { key: "ttclid", label: "Klik iklan TikTok" },
    { key: "email", label: "Email" },
    { key: "phone", label: "No. HP" },
  ],
};

/** Share as a whole percent, or null when there is nothing to divide by — "—", never "0%". */
export function sharePct(part: number, whole: number): number | null {
  if (!whole) return null;
  return Math.round((part / whole) * 100);
}
