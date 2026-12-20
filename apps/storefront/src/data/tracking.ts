import { db, schema } from "@tokophi/db";
import { eq } from "drizzle-orm";
import { cached } from "./cache";

// The store's ENABLED marketing pixels, for the storefront to bootstrap (fbq/gtag/ttq). Runs on the
// storefront's owner connection with an explicit store_id (like the rest of the catalog reads) — the
// pixel id is PUBLIC (it ships in the page's JS), and the CAPI token is never read here. Configured by
// the merchant at Pemasaran → Kelola (store_tracking_channels).
export type StorePixel = {
  channel: "meta" | "google" | "tiktok";
  pixelId: string;
  /**
   * Google Ads conversion destination (`AW-…/label`), `null` when the merchant has not wired Google Ads.
   * PUBLIC by nature — like the pixel id, it ships in the page's JS; it is a destination, not a secret.
   */
  adsSendTo: string | null;
};

/**
 * ⚠️ CACHED, like every other storefront read. This runs in the frontmatter of a component rendered by
 * EVERY layout, so uncached it was one Postgres round-trip on the SSR critical path of every page —
 * including 404s and bot traffic — for a row a merchant changes maybe twice in a shop's lifetime. Same
 * 15 s TTL as the catalog, so a merchant who pastes a pixel id still sees it on the next page load.
 */
export type StoreTracking = {
  pixels: StorePixel[];
  /**
   * The seller's own Google Tag Manager container (`GTM-XXXX`, 0140), or `null`. Independent of the
   * Google tag's `enabled` switch: a store may run GTM with GA4 off. Re-checked against GTM's id shape
   * here as well as on save, because this value is written into an inline script on every page.
   */
  gtm: string | null;
};

const GTM_ID = /^GTM-[A-Z0-9]{4,12}$/;

export async function storeTracking(storeId: string): Promise<StoreTracking> {
  return cached(`pixels:${storeId}`, () => loadTracking(storeId));
}

async function loadTracking(storeId: string): Promise<StoreTracking> {
  const rows = await db
    .select({
      channel: schema.storeTrackingChannels.channel,
      pixelId: schema.storeTrackingChannels.pixelId,
      adsSendTo: schema.storeTrackingChannels.adsSendTo,
      enabled: schema.storeTrackingChannels.enabled,
      gtm: schema.storeTrackingChannels.gtmContainerId,
    })
    .from(schema.storeTrackingChannels)
    .where(eq(schema.storeTrackingChannels.storeId, storeId));
  const pixels = rows
    .filter((r) => r.enabled && r.pixelId && r.pixelId.trim())
    .map((r) => ({
      channel: r.channel as StorePixel["channel"],
      pixelId: r.pixelId!.trim(),
      adsSendTo: r.adsSendTo?.trim() || null,
    }));
  const gtmRaw = rows.find((r) => r.channel === "google")?.gtm?.trim() ?? "";
  return { pixels, gtm: GTM_ID.test(gtmRaw) ? gtmRaw : null };
}
