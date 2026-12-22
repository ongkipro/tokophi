import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { COD_FEE_MIN_IDR, COD_FEE_RATE, COD_FEE_VAT_RATE, calculateOrderFinance } from "@tokophi/lib/order-finance";
import { computeTax } from "@tokophi/lib/tax";

// THE PAID-TRAFFIC FORM (/promo, /lp) MUST QUOTE WHAT THE COURIER COLLECTS (G-01, 2026-12-22).
//
// Every order there is COD, and its total left the COD fee out: the button said one number and
// `/api/public/order` wrote a higher one. This RUNS the component's own arithmetic, cut out of its inline
// script, against the engine. Raw source on purpose: the code is executed, so it cannot be a token list.
const src = readFileSync(new URL("../components/OrderFunnel.astro", import.meta.url), "utf8");
const START = "function autoFreeShip(ship) {";
const END = "function renderSummary() {";

type Ship = { cost: number } | null;
type Tax = { enabled: boolean; ratePct: number; inclusive: boolean };
type Case = { goods: number; ship: Ship; tax: Tax; free: { enabled: boolean; minIdr: number } };

function funnel(code: string, c: Case): { total: number; fee: number } {
  const from = code.indexOf(START);
  const to = code.indexOf(END);
  if (from < 0 || to < from) throw new Error("the funnel's money functions moved: update START/END");
  const run = new Function(
    "goods", "shipping", "TAX", "FREE_SHIP", "COD_FEE",
    `${code.slice(from, to)}; return { total: orderTotal(), fee: codFee() };`,
  );
  return run(() => c.goods, c.ship, c.tax, c.free, { min: COD_FEE_MIN_IDR, rate: COD_FEE_RATE, vat: COD_FEE_VAT_RATE });
}

function engine(c: Case) {
  const ship = c.ship?.cost ?? 0;
  const tax = computeTax(c.goods, c.tax);
  return calculateOrderFinance({
    subtotalIdr: c.goods,
    shippingListIdr: ship,
    shippingDiscountIdr: c.free.enabled && c.goods >= c.free.minIdr ? ship : 0,
    salesTaxLiabilityIdr: tax.taxIdr,
    salesTaxAddedIdr: tax.addToTotal,
    paymentKind: "cod",
  });
}

const TAXES: Tax[] = [
  { enabled: false, ratePct: 11, inclusive: false },
  { enabled: true, ratePct: 11, inclusive: false },
  { enabled: true, ratePct: 11, inclusive: true },
];
const cases: Case[] = [];
for (const goods of [15_000, 83_333, 189_000, 1_999_999])
  for (const cost of [9_000, 23_500])
    for (const tax of TAXES)
      for (const enabled of [false, true]) cases.push({ goods, ship: { cost }, tax, free: { enabled, minIdr: 100_000 } });

describe("the COD funnel's total is the total the order API writes", () => {
  it("matches the engine to the rupiah across floor, PPN mode and free shipping", () => {
    for (const c of cases) {
      const bill = engine(c);
      expect(funnel(src, c), JSON.stringify(c)).toEqual({ total: bill.orderPayableIdr, fee: bill.codFeeFinalIdr });
    }
  });

  it("goes red when the fee is dropped from the total (the shipped defect)", () => {
    const broken = src.replace(" - autoFreeShip(ship) + codFee();", " - autoFreeShip(ship);");
    expect(broken).not.toBe(src);
    expect(funnel(broken, cases[0]).total).not.toBe(engine(cases[0]).orderPayableIdr);
  });

  it("quotes no COD fee before an ongkir exists", () => {
    expect(funnel(src, { ...cases[0], ship: null })).toEqual({ total: cases[0].goods, fee: 0 });
  });
});
