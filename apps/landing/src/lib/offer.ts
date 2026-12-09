// Every number the sales page prints, read from the module that ENFORCES it — never retyped.
// A price or fee quoted on tokophi.com that drifts from what checkout/billing charges is a false
// advertisement, so the page imports the same constants the money paths use (DESIGN.md "Claim
// sources"). The landing is static: these are resolved at build time.
import { BILLING } from "@tokophi/lib/billing";
import { COURIERS } from "@tokophi/lib/couriers";
import { IDR } from "@tokophi/lib/format";
import { COD_FEE_DISPLAY } from "@tokophi/lib/order-finance";

export const PRICE = {
  trialDays: BILLING.TRIAL_DAYS,
  monthly: IDR(BILLING.MONTHLY_IDR),
  annual: IDR(BILLING.ANNUAL_IDR),
  annualPerMonth: IDR(BILLING.ANNUAL_MONTHLY_IDR),
  // ADR 0020: annual = monthly x 12 - this percentage.
  annualDiscountPct: `${BILLING.ANNUAL_DISCOUNT_PCT}%`,
  // Saving of a year paid annually against twelve regular months.
  annualSaving: IDR(BILLING.MONTHLY_IDR * 12 - BILLING.ANNUAL_IDR),
  graceDays: BILLING.GRACE_DAYS,
} as const;

// Channels commonly offered once the seller activates the optional BYOK payment gateway plugin.
export const VA_BANKS = ["BCA", "BNI", "BRI", "Mandiri", "Permata"] as const;

// Post-SOM (ADR 0023): TokoPhi charges Rp 0 platform fee on prepaid orders (Transfer Bank and
// optional BYOK payment gateway plugin). Only courier shipping and COD fee apply at checkout.
export const FEES = {
  cod: `${COD_FEE_DISPLAY.pct} termasuk PPN, dari nilai barang + ongkir (min. ${IDR(COD_FEE_DISPLAY.minIdr)})`,
} as const;

// COD gates (apps/admin/lib/cod.ts + platform_cod row): SPX on by default, other COD-capable
// couriers toggleable by the seller, six Java provinces, order cap.
export const COD = {
  courier: "SPX",
  provinces: ["DKI Jakarta", "Jawa Barat", "Banten", "Jawa Tengah", "DI Yogyakarta", "Jawa Timur"],
  cap: IDR(2_000_000),
} as const;

// Bookable expedition couriers in default scheduled-pickup mode (excludes legacy unquoted codes).
const BOOKABLE_CODES = new Set(["sicepat", "jne", "jnt", "spx", "anteraja", "sap", "lion", "idx"]);
const ACTIVE_COURIERS = COURIERS.filter((c) => BOOKABLE_CODES.has(c.code));

export const COURIER_NAMES = ACTIVE_COURIERS.map((c) => c.name);
export const COURIER_COUNT = ACTIVE_COURIERS.length;
