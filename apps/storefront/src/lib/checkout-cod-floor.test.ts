import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { codeOnly } from "../../../../test/source-code";
import { COD_FEE_DISPLAY, COD_FEE_MIN_IDR, COD_FEE_RATE, calculateOrderFinance, codFeeAllIn } from "@tokophi/lib/order-finance";

// THE CHECKOUT'S COD PREVIEW MUST PRICE THE SAME PARCEL THE ORDER API WILL (Task 8.29).
//
// `/api/public/order` is the boundary and `calculateOrderFinance` is the engine; `checkout.astro`
// only MIRRORS the fee so the shopper sees the right number before pressing Bayar. A mirror that
// carries its own rate is how the two drift: the engine gained a Rp2.500 floor (KiriminAja's own
// minimum, T&C §5) and a mirror still computing `× 0.03` would show Rp1.500 on a Rp50.000 order
// while the bill says Rp2.500. Read as CODE (`test/source-code.ts`): a comment or a string that
// mentions the constant proves nothing.
const src = codeOnly(readFileSync(new URL("../pages/checkout.astro", import.meta.url), "utf8"));

describe("checkout.astro mirrors the engine's COD fee, floor included", () => {
  it("imports the rate and the floor from the engine and hands both to the inline script", () => {
    expect(src).toMatch(/import\s*\{[^}]*\bCOD_FEE_MIN_IDR\b[^}]*\bCOD_FEE_RATE\b[^}]*\bCOD_FEE_VAT_RATE\b[^}]*\}\s*from\s*"@tokophi\/lib\/order-finance"/);
    expect(src).toMatch(/const\s+COD_FEE_VAT\s*=\s*COD_FEE_VAT_RATE/);
    expect(src).toMatch(/const\s+COD_FEE_MIN\s*=\s*COD_FEE_MIN_IDR/);
    expect(src).toMatch(/const\s+COD_FEE_PCT\s*=\s*COD_FEE_RATE/);
    // The scanner emits the attribute as `define : vars = { { … } }`.
    expect(src).toMatch(/define\s*:\s*vars\s*=\s*\{\s*\{[^}]*COD_FEE_MIN[^}]*COD_FEE_PCT/);
  });

  it("codCharges() floors at COD_FEE_MIN and multiplies by COD_FEE_PCT — no literal rate, no literal floor", () => {
    expect(src).toMatch(/function\s+codCharges\s*\(\s*\)\s*\{\s*var\s+ship\s*=\s*selectedShipping\s*\(\s*\)\s*;\s*var\s+beforeVat\s*=\s*Math\s*\.\s*max\s*\(\s*COD_FEE_MIN\s*,\s*Math\s*\.\s*round\s*\(\s*\(\s*omset\s*\(\s*\)\s*\+\s*ship\s*-\s*shipWaived\s*\(\s*ship\s*\)\s*\)\s*\*\s*COD_FEE_PCT\s*\)\s*\)/);
    // One all-in line: the PPN uses the engine's rate and is folded into `fee` (no second row).
    expect(src).toMatch(/var\s+vat\s*=\s*Math\s*\.\s*round\s*\(\s*beforeVat\s*\*\s*COD_FEE_VAT\s*\)/);
    expect(src).toMatch(/fee\s*:\s*beforeVat\s*\+\s*vat\s*,\s*vat\s*:\s*0/);
    expect(src).not.toMatch(/PPN biaya COD/);
    // The old body must be gone — and the pattern below must be able to see it (mutation self-check).
    const old = /var\s+beforeVat\s*=\s*Math\s*\.\s*round\s*\(\s*\(\s*omset\s*\(\s*\)\s*\+\s*selectedShipping\s*\(\s*\)\s*\)\s*\*\s*0\s*\.\s*03\s*\)/;
    expect(src).not.toMatch(old);
    expect(codeOnly("var beforeVat = Math.round((omset() + selectedShipping()) * 0.03);")).toMatch(old);
  });

  // Behaviour, not shape: run the mirror's formula and the engine on the same free-shipping order.
  // The old mirror used the LIST ongkir and showed Rp9.750 + Rp1.073 where the bill said Rp9.000 + Rp990.
  it("with free shipping the mirror's base is the CHARGED ongkir, so preview = bill", () => {
    const goods = 300_000, ship = 25_000;
    const mirror = (waived: number) => Math.max(COD_FEE_MIN_IDR, Math.round((goods + ship - waived) * COD_FEE_RATE));
    const bill = calculateOrderFinance({ subtotalIdr: goods, shippingListIdr: ship, shippingDiscountIdr: ship, paymentKind: "cod" });
    expect(mirror(ship)).toBe(bill.codFeeBeforeVatIdr);
    expect(mirror(0)).not.toBe(bill.codFeeBeforeVatIdr); // the old formula — proves this test can fail
    const paid = calculateOrderFinance({ subtotalIdr: goods, shippingListIdr: ship, paymentKind: "cod" });
    expect(mirror(0)).toBe(paid.codFeeBeforeVatIdr);
  });

  // "3,33% termasuk PPN, min. Rp2.775" is a DISPLAY of the engine, never a second rate: the all-in fee
  // equals codFeeFinalIdr on every base (both round the fee, then the PPN), and the floor is 2.500 × 1,11.
  it("the 3,33% all-in display is exactly the engine's fee + PPN", () => {
    expect(COD_FEE_DISPLAY).toEqual({ pct: "3,33%", minIdr: 2_775 });
    for (const base of [1_000, 30_000, 83_333, 83_334, 100_000, 250_001, 1_999_999]) {
      const f = calculateOrderFinance({ subtotalIdr: base, shippingListIdr: 0, paymentKind: "cod" });
      expect(codFeeAllIn(base), String(base)).toBe(f.codFeeFinalIdr);
    }
  });

  it("the engine's floor is the courier's Rp2.500, on the same base the mirror uses", () => {
    expect(COD_FEE_MIN_IDR).toBe(2_500);
    expect(COD_FEE_RATE).toBe(0.03);
    const m = calculateOrderFinance({ subtotalIdr: 40_000, shippingListIdr: 10_000, paymentKind: "cod" });
    expect(m.codFeeBeforeVatIdr).toBe(Math.max(COD_FEE_MIN_IDR, Math.round(50_000 * COD_FEE_RATE)));
  });
});
