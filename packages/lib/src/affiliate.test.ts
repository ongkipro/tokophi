import { describe, expect, it } from "vitest";
import { buildAffiliateLink, clampBps, computeAffiliateCommission, formatRateBps, normalizeAffiliateCode, normalizeUtm, promoCampaignSlug, promoLabel } from "./affiliate";

describe("computeAffiliateCommission (F-A6)", () => {
  it("the spec's acceptance example: 200k subtotal, 20k voucher, 10% + 20% lines → 27 000", () => {
    const r = computeAffiliateCommission({
      lines: [
        { totalIdr: 100_000, rateBps: null },
        { totalIdr: 100_000, rateBps: 2000 },
      ],
      subtotalIdr: 200_000,
      goodsProceedsIdr: 180_000,
      defaultRateBps: 1000,
    });
    expect(r).toEqual({ baseIdr: 180_000, commissionIdr: 27_000, rateNote: "10% / 20%" });
  });

  it("stays exact past 2^53: a vouchered Rp13.095.367 order pays 10% of its goods, not one rupiah less", () => {
    // scaled × goods = 1.3e15 × 1.3e7 passes 2^53, where plain Number math floors this to 1 309 534.
    const r = computeAffiliateCommission({
      lines: [{ totalIdr: 13_095_367, rateBps: null }],
      subtotalIdr: 13_095_367,
      goodsProceedsIdr: 13_095_350,
      defaultRateBps: 1000,
    });
    expect(r.commissionIdr).toBe(1_309_535);
  });

  it("never throws on a fractional or non-finite amount — it runs inside the order transaction", () => {
    // BigInt(1000.5) is a RangeError; one of these would roll back the whole order.
    const frac = () =>
      computeAffiliateCommission({
        lines: [{ totalIdr: 100_000.5, rateBps: null }, { totalIdr: Number.NaN, rateBps: 1000 }],
        subtotalIdr: 100_000.5,
        goodsProceedsIdr: 99_999.5,
        defaultRateBps: 1000,
      });
    expect(frac).not.toThrow();
    expect(frac().commissionIdr).toBe(10_000); // 10% of the rounded 100 000 base; the NaN line earns 0
    expect(Number.isInteger(frac().baseIdr)).toBe(true);
    expect(() =>
      computeAffiliateCommission({ lines: [{ totalIdr: 5, rateBps: null }], subtotalIdr: Number.NaN, goodsProceedsIdr: 5, defaultRateBps: 1000 }),
    ).not.toThrow();
  });

  it("floors once at the end, never per line", () => {
    // Two lines of 15 @ 10% = 3 in total; flooring each line first would give 1 + 1 = 2.
    const r = computeAffiliateCommission({
      lines: [
        { totalIdr: 15, rateBps: null },
        { totalIdr: 15, rateBps: null },
      ],
      subtotalIdr: 30,
      goodsProceedsIdr: 30,
      defaultRateBps: 1000,
    });
    expect(r.commissionIdr).toBe(3);
  });

  it("an override of 0 means no commission on that product, not the default", () => {
    const r = computeAffiliateCommission({
      lines: [{ totalIdr: 100_000, rateBps: 0 }],
      subtotalIdr: 100_000,
      goodsProceedsIdr: 100_000,
      defaultRateBps: 1000,
    });
    expect(r.commissionIdr).toBe(0);
  });

  it("a zero subtotal or a fully discounted order earns nothing (no division by zero)", () => {
    expect(
      computeAffiliateCommission({ lines: [], subtotalIdr: 0, goodsProceedsIdr: 0, defaultRateBps: 1000 }).commissionIdr,
    ).toBe(0);
    expect(
      computeAffiliateCommission({
        lines: [{ totalIdr: 50_000, rateBps: null }],
        subtotalIdr: 50_000,
        goodsProceedsIdr: 0,
        defaultRateBps: 1000,
      }).commissionIdr,
    ).toBe(0);
  });

  it("goods proceeds above the subtotal are capped — the base is never larger than the goods", () => {
    const r = computeAffiliateCommission({
      lines: [{ totalIdr: 100_000, rateBps: null }],
      subtotalIdr: 100_000,
      goodsProceedsIdr: 150_000,
      defaultRateBps: 1000,
    });
    expect(r).toMatchObject({ baseIdr: 100_000, commissionIdr: 10_000 });
  });

  it("an out-of-range rate is clamped to 0–100%", () => {
    expect(clampBps(-5)).toBe(0);
    expect(clampBps(25_000)).toBe(10_000);
    expect(clampBps(Number.NaN)).toBe(0);
  });
});

describe("normalizeAffiliateCode (F-A4)", () => {
  it("upper-cases and trims", () => expect(normalizeAffiliateCode("  sari10 ")).toBe("SARI10"));
  it("refuses junk rather than guessing", () => {
    for (const bad of ["", "ab", "kode-saya", "x".repeat(21), 123, null, "<script>"]) {
      expect(normalizeAffiliateCode(bad)).toBeNull();
    }
  });
});

describe("formatRateBps", () => {
  it("uses the Indonesian decimal comma", () => {
    expect(formatRateBps(1000)).toBe("10%");
    expect(formatRateBps(1250)).toBe("12,5%");
  });
});

describe("suggestAffiliateCode", () => {
  it("builds a valid code from a name, and from a name with too few letters", async () => {
    const { suggestAffiliateCode } = await import("./affiliate");
    expect(suggestAffiliateCode("Sari Dewi", () => 0.5)).toBe("SARIDE550");
    expect(normalizeAffiliateCode(suggestAffiliateCode("Nur'aini Ç", () => 0))).toBe("NURAIN100");
    expect(normalizeAffiliateCode(suggestAffiliateCode("李", () => 0.999))).toMatch(/^AFF\d{3}$/);
  });
});

describe("affiliate links and UTM (F-A19)", () => {
  const BASE = "https://tokobatik.com";
  const TAIL = "utm_source=affiliate&utm_medium=affiliate&utm_campaign=RINA10";

  it("every link carries ref and UTM, on the store's own host", () => {
    expect(buildAffiliateLink(BASE, "RINA10")).toBe(`${BASE}/?ref=RINA10&${TAIL}`);
    expect(buildAffiliateLink(`${BASE}/`, "RINA10", "produk/batik?warna=biru&ref=LAMA#ulasan")).toBe(`${BASE}/produk/batik?warna=biru&ref=RINA10&${TAIL}`);
    expect(buildAffiliateLink(BASE, "RINA10", "https://batik.tokophi.id/promo/lebaran")).toBe(`${BASE}/promo/lebaran?ref=RINA10&${TAIL}`);
  });

  it("a place and a campaign label go in; the code then moves to utm_content", () => {
    expect(buildAffiliateLink(BASE, "RINA10", "/produk/batik", { source: "instagram", campaign: " Promo Gajian! " })).toBe(
      `${BASE}/produk/batik?ref=RINA10&utm_source=instagram&utm_medium=affiliate&utm_campaign=promo-gajian&utm_content=RINA10`,
    );
  });

  it("a pasted ad URL leaves its ad behind: no click id, no foreign UTM", () => {
    const link = buildAffiliateLink(BASE, "RINA10", `${BASE}/produk/x?gclid=G1&fbclid=F1&TTCLID=T1&gbraid=B&wbraid=W&utm_medium=cpc&utm_term=t&UTM_ID=9&warna=biru`);
    expect(link).toBe(`${BASE}/produk/x?warna=biru&ref=RINA10&${TAIL}`);
  });

  it("never points off-site", () => {
    for (const bad of ["javascript:alert(1)", "//evil.example/x", "https://[", "data:text/html,x"]) {
      expect(new URL(buildAffiliateLink(BASE, "RINA10", bad)).origin).toBe(BASE);
    }
  });

  it("promoCampaignSlug and normalizeUtm bound what a person or a stranger can write", () => {
    expect(promoCampaignSlug("Révïew  Batik — #1")).toBe("review-batik-1");
    expect(promoCampaignSlug("!!!")).toBe("");
    expect(promoCampaignSlug("a".repeat(90))).toHaveLength(40);
    expect(normalizeUtm(" insta\u0000gram\n ")).toBe("instagram");
    expect(normalizeUtm("x".repeat(9999))).toHaveLength(64);
    for (const none of ["", "  \n", null, undefined, 7, {}, ["a"]]) expect(normalizeUtm(none)).toBeNull();
  });

  it("promoLabel says what is new and leaves the defaults out", () => {
    const row = (source: string, utmSource: string | null, utmCampaign: string | null) => promoLabel({ source, utmSource, utmCampaign, code: "RINA10" });
    expect(row("link", null, null)).toBe("Link");
    expect(row("link", "affiliate", "RINA10")).toBe("Link");
    expect(row("link", "instagram", "RINA10")).toBe("Instagram");
    expect(row("link", "tiktok", "promo-gajian")).toBe("TikTok · promo-gajian");
    expect(row("link", "affiliate", "promo-gajian")).toBe("Link · promo-gajian");
    expect(row("kode", "whatsapp", "RINA10")).toBe("Kode · WhatsApp");
    expect(row("kode", null, null)).toBe("Kode");
  });
});
