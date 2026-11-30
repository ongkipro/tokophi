import { describe, expect, it } from "vitest";
import { computeMengantarPartnerShare } from "./mengantar-partner-share";

// Synthetic round test numbers only — real commercial partner percentages live in Super Admin config,
// never in this public repository (ADR 0023 §3).
describe("computeMengantarPartnerShare (SOM-7b / ADR 0023 §3)", () => {
  it.each([
    {
      name: "standard base discount with 0 extra",
      input: { normalPriceIdr: 20_000, mengantarChargeIdr: 15_000, partnerBaseBps: 2500, partnerExtraBps: 0, platformTakeBps: 1000 },
      expected: { takenBps: 1000, sellerBaseBps: 1500, sellerPriceIdr: 17_000, platformShareIdr: 2_000, negativeShare: false },
    },
    {
      name: "base below platformTakeBps → platform takes min(take, base), seller never pays above normal",
      input: { normalPriceIdr: 18_000, mengantarChargeIdr: 17_100, partnerBaseBps: 500, partnerExtraBps: 0, platformTakeBps: 1000 },
      expected: { takenBps: 500, sellerBaseBps: 0, sellerPriceIdr: 18_000, platformShareIdr: 900, negativeShare: false },
    },
    {
      name: "sequential extra discount (not additive) vs Mengantar additive charge",
      // normal 21_000, sellerBase 10% -> 18_900, extra 5% sequential -> 17_955; vs Mengantar charge 15_750 -> share 2_205
      input: { normalPriceIdr: 21_000, mengantarChargeIdr: 15_750, partnerBaseBps: 2000, partnerExtraBps: 500, platformTakeBps: 1000 },
      expected: { takenBps: 1000, sellerBaseBps: 1000, sellerPriceIdr: 17_955, platformShareIdr: 2_205, negativeShare: false },
    },
    {
      name: "rounds sellerPriceIdr UP on fractional rupiah",
      // 10_001 * 0.90 = 9_000.9 -> ceil = 9_001
      input: { normalPriceIdr: 10_001, mengantarChargeIdr: 8_000, partnerBaseBps: 2000, partnerExtraBps: 0, platformTakeBps: 1000 },
      expected: { takenBps: 1000, sellerBaseBps: 1000, sellerPriceIdr: 9_001, platformShareIdr: 1_001, negativeShare: false },
    },
    {
      name: "negative share is recorded as-is and flagged negativeShare=true (never clamped)",
      input: { normalPriceIdr: 15_000, mengantarChargeIdr: 14_000, partnerBaseBps: 2000, partnerExtraBps: 0, platformTakeBps: 1000 },
      // sellerPrice = 15_000 * 0.90 = 13_500; charge = 14_000 -> share = -500
      expected: { takenBps: 1000, sellerBaseBps: 1000, sellerPriceIdr: 13_500, platformShareIdr: -500, negativeShare: true },
    },
    {
      name: "unknown mengantarChargeIdr (null) -> platformShareIdr null, negativeShare false",
      input: { normalPriceIdr: 16_000, mengantarChargeIdr: null, partnerBaseBps: 2000, partnerExtraBps: 0, platformTakeBps: 1000 },
      expected: { takenBps: 1000, sellerBaseBps: 1000, sellerPriceIdr: 14_400, platformShareIdr: null, negativeShare: false },
    },
    {
      name: "all-zero config default -> seller pays normalPriceIdr, share = normal - charge",
      input: { normalPriceIdr: 12_000, mengantarChargeIdr: 10_800, partnerBaseBps: 0, partnerExtraBps: 0, platformTakeBps: 0 },
      expected: { takenBps: 0, sellerBaseBps: 0, sellerPriceIdr: 12_000, platformShareIdr: 1_200, negativeShare: false },
    },
  ])("$name", ({ input, expected }) => {
    const out = computeMengantarPartnerShare(input);
    expect(out).toMatchObject(expected);
    expect(out.sellerPriceIdr).toBeLessThanOrEqual(input.normalPriceIdr);
  });

  it("rejects out-of-range basis points or negative/fractional rupiah", () => {
    expect(() => computeMengantarPartnerShare({ normalPriceIdr: -1, mengantarChargeIdr: 0, partnerBaseBps: 0, partnerExtraBps: 0, platformTakeBps: 0 })).toThrow(RangeError);
    expect(() => computeMengantarPartnerShare({ normalPriceIdr: 1000.5, mengantarChargeIdr: 0, partnerBaseBps: 0, partnerExtraBps: 0, platformTakeBps: 0 })).toThrow(RangeError);
    expect(() => computeMengantarPartnerShare({ normalPriceIdr: 1000, mengantarChargeIdr: 0, partnerBaseBps: 10_001, partnerExtraBps: 0, platformTakeBps: 0 })).toThrow(RangeError);
    expect(() => computeMengantarPartnerShare({ normalPriceIdr: 1000, mengantarChargeIdr: 0, partnerBaseBps: 0, partnerExtraBps: -10, platformTakeBps: 0 })).toThrow(RangeError);
  });
});
