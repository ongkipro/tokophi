// SOM-7b (ADR 0023 §3 "Platform share"): pure, integer basis-point calculation for the Mengantar
// shipping tariff split. Per-courier partner percentages are commercial terms kept in Super Admin
// configuration (`platform_mengantar_shares`), NEVER hard-coded in this public repository.
//
// Rules (ADR 0023 §3):
//   1. `takenBps = min(platformTakeBps, partnerBaseBps)` — when a service's base discount is below
//      the platform's target points, TokoΦ takes at most `partnerBaseBps` and the seller NEVER pays
//      above `normalPriceIdr`.
//   2. `sellerBaseBps = partnerBaseBps - takenBps`.
//   3. Seller price applies `sellerBaseBps` then `partnerExtraBps` SEQUENTIALLY, rounded UP to whole
//      rupiah using exact integer BigInt arithmetic:
//        ceil(normalPriceIdr * (10000 - sellerBaseBps) * (10000 - partnerExtraBps) / 100_000_000)
//   4. `platformShareIdr = sellerPriceIdr - mengantarChargeIdr` (shipping tariff only, net of COD
//      fee and insurance). `null` when Mengantar's actual charge was not reported.
//   5. A negative `platformShareIdr` is NEVER clamped silently: it is recorded as-is with
//      `negativeShare: true` so ops is alerted.

export const BPS_MAX = 10_000;

export type MengantarPartnerShareInput = {
  /** Mengantar public shipping tariff (`MgRate.price`), whole IDR >= 0. */
  normalPriceIdr: number;
  /** Mengantar net shipping charge (`MgRate.cost`, net of COD fee/insurance), whole IDR >= 0, or null. */
  mengantarChargeIdr: number | null;
  /** Partner base discount in integer basis points (0..10000; e.g. 2000 = 20%). */
  partnerBaseBps: number;
  /** Partner extra discount in integer basis points (0..10000; e.g. 500 = 5%). */
  partnerExtraBps: number;
  /** Platform target share from the base discount in integer basis points (0..10000; e.g. 1000 = 10 pts). */
  platformTakeBps: number;
};

export type MengantarPartnerShareResult = {
  normalPriceIdr: number;
  takenBps: number;
  sellerBaseBps: number;
  sellerExtraBps: number;
  sellerPriceIdr: number;
  mengantarChargeIdr: number | null;
  platformShareIdr: number | null;
  negativeShare: boolean;
};

function assertBps(name: string, v: number): number {
  if (!Number.isInteger(v) || v < 0 || v > BPS_MAX) {
    throw new RangeError(`${name} must be an integer between 0 and ${BPS_MAX}, got ${v}`);
  }
  return v;
}

function assertMoney(name: string, v: number): number {
  if (!Number.isInteger(v) || v < 0) {
    throw new RangeError(`${name} must be a non-negative integer IDR amount, got ${v}`);
  }
  return v;
}

export function computeMengantarPartnerShare(input: MengantarPartnerShareInput): MengantarPartnerShareResult {
  const normalPriceIdr = assertMoney("normalPriceIdr", input.normalPriceIdr);
  const mengantarChargeIdr =
    input.mengantarChargeIdr === null ? null : assertMoney("mengantarChargeIdr", input.mengantarChargeIdr);
  const partnerBaseBps = assertBps("partnerBaseBps", input.partnerBaseBps);
  const partnerExtraBps = assertBps("partnerExtraBps", input.partnerExtraBps);
  const platformTakeBps = assertBps("platformTakeBps", input.platformTakeBps);

  const takenBps = Math.min(platformTakeBps, partnerBaseBps);
  const sellerBaseBps = partnerBaseBps - takenBps;

  // Exact BigInt ceiling: ceil(normal * (10000 - sellerBaseBps) * (10000 - partnerExtraBps) / 100_000_000)
  const DENOM = BigInt(100_000_000);
  const num = BigInt(normalPriceIdr) * BigInt(BPS_MAX - sellerBaseBps) * BigInt(BPS_MAX - partnerExtraBps);
  const sellerPriceIdr = Number((num + (DENOM - BigInt(1))) / DENOM);

  const platformShareIdr = mengantarChargeIdr === null ? null : sellerPriceIdr - mengantarChargeIdr;
  const negativeShare = platformShareIdr !== null && platformShareIdr < 0;

  return {
    normalPriceIdr,
    takenBps,
    sellerBaseBps,
    sellerExtraBps: partnerExtraBps,
    sellerPriceIdr,
    mengantarChargeIdr,
    platformShareIdr,
    negativeShare,
  };
}
