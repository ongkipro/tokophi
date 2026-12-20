/**
 * The COD fee the BUYER pays: 3 % of (goods after discount + charged ongkir), floored at Rp2.500, plus
 * PPN 11 % on the fee. Shown to people as ONE all-in figure, **3,33 % termasuk PPN, min. Rp2.775**
 * (owner 2026-12-06): 3 % × 1,11 = 3,33 % exactly, and Rp2.500 × 1,11 = Rp2.775. Measured against
 * Mengantar's own estimate the same day: `codFee` on COD_AMOUNT 100.000 / 500.000 / 1.000.000 =
 * 3.329 / 16.649 / 33.299 — i.e. Mengantar charges the seller the same 3,33 %. Stored split
 * (`cod_fee_before_vat_idr` + `cod_fee_vat_idr`) for tax records; displayed as one line.
 * Since SOM-8 the whole fee lands in the SELLER's Mengantar wallet, so it is part of Hak Seller (gross);
 * Mengantar's own codFee is the matching deduction (see `order_seller_entitlements`, 0135).
 */
export const COD_FEE_MIN_IDR = 2_500;
export const COD_FEE_RATE = 0.03;
export const COD_FEE_VAT_RATE = 0.11;
/** People-facing COD fee, PPN included — the one string every screen prints. */
export const COD_FEE_DISPLAY = {
  pct: "3,33%",
  minIdr: Math.round(COD_FEE_MIN_IDR * (1 + COD_FEE_VAT_RATE)),
} as const;
/** The all-in COD fee for a base, identical to `codFeeFinalIdr` (two roundings, same as the engine). */
export const codFeeAllIn = (baseIdr: number): number => {
  const before = Math.max(COD_FEE_MIN_IDR, Math.round(baseIdr * COD_FEE_RATE));
  return before + Math.round(before * COD_FEE_VAT_RATE);
};

export type OrderFinanceInput = {
  subtotalIdr: number;
  goodsDiscountIdr?: number;
  shippingListIdr: number;
  shippingDiscountIdr?: number;
  salesTaxLiabilityIdr?: number;
  salesTaxAddedIdr?: number;
  shippingActualIdr?: number | null;
  paymentKind?: "prepaid" | "cod";
  gatewayFeeIdr?: number;
};

export type OrderFinance = {
  goodsDiscountIdr: number;
  shippingDiscountIdr: number;
  includedSalesTaxIdr: number;
  goodsProceedsIdr: number;
  shippingChargedIdr: number;
  shippingActualIdr: number | null;
  shippingDeltaIdr: number;
  sellerShippingDebitIdr: number;
  platformShippingMarginIdr: number;
  sellerEntitlementIdr: number;
  orderPayableIdr: number;
  codFeeBeforeVatIdr: number;
  codFeeVatIdr: number;
  codFeeFinalIdr: number;
  gatewayFeeIdr: number;
  buyerPayableIdr: number;
};

const idr = (value: number | null | undefined): number => {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.round(value ?? 0));
};

/**
 * Canonical immutable order-money calculation.
 *
 * `subtotalIdr` is the catalog goods total before discounts. Inclusive sales tax STAYS INSIDE
 * `goodsProceedsIdr` (= subtotal − goods discount; it is only recorded apart as `includedSalesTaxIdr`);
 * exclusive sales tax is added to the buyer payable and to `sellerEntitlementIdr` — both modes land the
 * Seller on the same all-in goods figure (FINANCE.md §2). `sellerEntitlementIdr` here is the PRE-SOM
 * split; since 0116/0135 the view `order_seller_entitlements` also passes Mengantar ongkir + COD fee to
 * the Seller.
 */
export function calculateOrderFinance(input: OrderFinanceInput): OrderFinance {
  const subtotalIdr = idr(input.subtotalIdr);
  const goodsDiscountIdr = Math.min(subtotalIdr, idr(input.goodsDiscountIdr));
  const shippingListIdr = idr(input.shippingListIdr);
  const shippingDiscountIdr = Math.min(
    shippingListIdr,
    idr(input.shippingDiscountIdr),
  );
  const salesTaxLiabilityIdr = idr(input.salesTaxLiabilityIdr);
  const salesTaxAddedIdr = Math.min(
    salesTaxLiabilityIdr,
    idr(input.salesTaxAddedIdr),
  );
  const includedSalesTaxIdr = salesTaxLiabilityIdr - salesTaxAddedIdr;

  // ── SELLER RECEIVES GOODS OMSET + GOODS PPN — owner ruling 2026-08-24 ─────────────────────────
  // "seller/tenant hanya menerima nilai omset barang + ppn barang untuk rekonsiliasi — biaya
  // pengiriman dan admin pembayaran masuk di kita." So the goods PPN STAYS with the seller (they
  // remit it), and shipping + every payment fee are platform money. Concretely: inclusive tax is no
  // longer stripped out of proceeds, and exclusive (added) tax is credited in below. The previous
  // shape subtracted includedSalesTax here and excluded added tax entirely.
  const goodsProceedsIdr = Math.max(0, subtotalIdr - goodsDiscountIdr);
  const shippingChargedIdr = shippingListIdr - shippingDiscountIdr;
  const shippingActualIdr =
    input.shippingActualIdr == null ? null : idr(input.shippingActualIdr);
  const shippingDeltaIdr =
    shippingActualIdr == null ? 0 : shippingActualIdr - shippingChargedIdr;
  const sellerShippingDebitIdr = Math.max(0, shippingDeltaIdr);
  const platformShippingMarginIdr = Math.max(0, -shippingDeltaIdr);
  const sellerEntitlementIdr = goodsProceedsIdr + salesTaxAddedIdr - sellerShippingDebitIdr;

  const orderPayableBeforeCodIdr =
    subtotalIdr - goodsDiscountIdr + salesTaxAddedIdr + shippingChargedIdr;
  // ── COD FEE — owner ruling 2026-08-24: 3% of (goods omset + shipping), PPN 11% on the fee ─────
  // Replaces the old gross-up `payable × 0.03 / 0.97`. The base is what the owner named — goods
  // after discount plus the shipping actually charged — NOT the payable (which would tax the goods
  // PPN), and NOT grossed up (the fee is 3% of the base, full stop).
  const codBaseIdr = subtotalIdr - goodsDiscountIdr + shippingChargedIdr;
  // Floored at the courier's own minimum (COD_FEE_MIN_IDR) — only on a COD order, never on prepaid.
  const codFeeBeforeVatIdr =
    input.paymentKind === "cod" ? Math.max(COD_FEE_MIN_IDR, Math.round(codBaseIdr * COD_FEE_RATE)) : 0;
  const codFeeVatIdr =
    input.paymentKind === "cod" ? Math.round(codFeeBeforeVatIdr * COD_FEE_VAT_RATE) : 0;
  const codFeeFinalIdr = codFeeBeforeVatIdr + codFeeVatIdr;
  const orderPayableIdr = orderPayableBeforeCodIdr + codFeeFinalIdr;
  const gatewayFeeIdr =
    input.paymentKind === "cod" ? 0 : idr(input.gatewayFeeIdr);

  return {
    goodsDiscountIdr,
    shippingDiscountIdr,
    includedSalesTaxIdr,
    goodsProceedsIdr,
    shippingChargedIdr,
    shippingActualIdr,
    shippingDeltaIdr,
    sellerShippingDebitIdr,
    platformShippingMarginIdr,
    sellerEntitlementIdr,
    orderPayableIdr,
    codFeeBeforeVatIdr,
    codFeeVatIdr,
    codFeeFinalIdr,
    gatewayFeeIdr,
    buyerPayableIdr: orderPayableIdr + gatewayFeeIdr,
  };
}
