import { describe, expect, it } from "vitest";
import { LOW_STOCK, stockState } from "./product-states";

// One threshold for Produk and Inventori: below LOW_STOCK is "menipis", zero or less is "habis".
describe("stockState", () => {
  it("habis at zero and below (a negative stock is an un-received PO that was sold)", () => {
    expect(stockState(0)).toBe("habis");
    expect(stockState(-3)).toBe("habis");
  });
  it("menipis from 1 up to LOW_STOCK - 1", () => {
    expect(stockState(1)).toBe("menipis");
    expect(stockState(LOW_STOCK - 1)).toBe("menipis");
  });
  it("tersedia from LOW_STOCK up", () => {
    expect(stockState(LOW_STOCK)).toBe("tersedia");
    expect(stockState(500)).toBe("tersedia");
  });
});
