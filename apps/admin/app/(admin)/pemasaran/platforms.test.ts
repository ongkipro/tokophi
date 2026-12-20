import { describe, expect, it } from "vitest";
import { PLATFORM_CARDS, cardState, isPlatformSlug } from "./platforms";
import type { TrackingStatus } from "@/lib/data/tracking";

const off = { browser: false, server: false, ads: false, ga4: false, adsServer: false };
const status = (over: Partial<Record<keyof TrackingStatus, Partial<typeof off>>> = {}): TrackingStatus => ({
  meta: { ...off, ...over.meta },
  google: { ...off, ...over.google },
  tiktok: { ...off, ...over.tiktok },
});
const card = (id: string) => PLATFORM_CARDS.find((c) => c.id === id)!;

describe("Pemasaran platform cards", () => {
  it("four cards over three channels; both Google cards open the google Kelola page", () => {
    expect(PLATFORM_CARDS.map((c) => c.id)).toEqual(["meta", "ga4", "google-ads", "tiktok"]);
    expect(card("ga4").href).toBe("/pemasaran/google");
    expect(card("google-ads").href).toBe("/pemasaran/google#google-ads");
  });
  it("a Google tag that is Google Ads alone does not make the GA4 card connected", () => {
    const s = status({ google: { browser: true, ads: true, ga4: false } });
    expect(cardState(card("ga4"), s).label).toBe("Belum terhubung");
    expect(cardState(card("google-ads"), s).label).toBe("Aktif");
  });
  it("names browser, server and both the same way on every card", () => {
    expect(cardState(card("meta"), status({ meta: { browser: true, server: true } })).label).toBe("Pixel + server aktif");
    expect(cardState(card("meta"), status({ meta: { browser: true } })).label).toBe("Pixel aktif");
    expect(cardState(card("tiktok"), status({ tiktok: { server: true } })).tone).toBe("warn");
    expect(cardState(card("tiktok"), status()).tone).toBe("neutral");
  });
  it("Google Ads card names the tag, the server path and both", () => {
    expect(cardState(card("google-ads"), status({ google: { ads: true, adsServer: true } })).label).toBe("Tag + server aktif");
    expect(cardState(card("google-ads"), status({ google: { adsServer: true } }))).toEqual({ label: "Hanya sisi server", tone: "warn" });
    expect(cardState(card("google-ads"), status()).tone).toBe("neutral");
  });
  it("only the three stored channels are Kelola pages", () => {
    expect(["meta", "google", "tiktok"].every(isPlatformSlug)).toBe(true);
    expect(isPlatformSlug("ga4")).toBe(false);
    expect(isPlatformSlug("gtm")).toBe(false);
  });
});
