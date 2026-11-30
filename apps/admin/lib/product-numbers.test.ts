import { describe, expect, it } from "vitest";
import { productNumberProblem } from "./product-numbers";

const ok = { price: 150000, stock: 3, compareAt: null, cost: 90000, weightGrams: 500, lengthCm: 20, widthCm: 10, heightCm: 5 };

describe("productNumberProblem — the product save boundary accepts whole, non-negative numbers only", () => {
  it("accepts a normal product, blanks included", () => {
    expect(productNumberProblem(ok)).toBeNull();
    expect(productNumberProblem({ price: 0, stock: 0 })).toBeNull();
  });

  it("refuses NaN, floats and negatives — the values the editor used to send", () => {
    expect(productNumberProblem({ ...ok, price: Number("150,000") })).toBe("Harga"); // NaN
    expect(productNumberProblem({ ...ok, weightGrams: 12.5 })).toBe("Berat");
    expect(productNumberProblem({ ...ok, stock: -1 })).toBe("Kuantitas");
    expect(productNumberProblem({ ...ok, heightCm: 0.5 })).toBe("Dimensi");
    expect(productNumberProblem({ ...ok, cost: Number.NaN })).toBe("Biaya per item");
  });

  it("checks every variant row", () => {
    expect(productNumberProblem({ ...ok, variants: [{ price: 1000, stock: 1 }, { price: 99.9, stock: 1 }] })).toBe("Harga varian");
    expect(productNumberProblem({ ...ok, variants: [{ price: 1000, stock: Number.NaN }] })).toBe("Stok varian");
  });
});
