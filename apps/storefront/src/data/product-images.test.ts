import { describe, expect, it } from "vitest";
import { productImages } from "./product-images";

describe("productImages — the PDP gallery", () => {
  it("uses the product's own media rows after the primary, in order", () => {
    expect(productImages({ image: "/api/uploads/a-1.webp", gallery: ["/api/uploads/a-2.webp", "/api/uploads/a-3.webp"] }))
      .toEqual(["/api/uploads/a-1.webp", "/api/uploads/a-2.webp", "/api/uploads/a-3.webp"]);
  });
  it("rows win over the seed convention when both could apply", () => {
    expect(productImages({ image: "/products/x.webp", gallery: ["/products/y.webp"] })).toEqual(["/products/x.webp", "/products/y.webp"]);
  });
  it("a seeded image with no rows keeps the -2..-5 convention", () => {
    expect(productImages({ image: "/products/x.webp", gallery: [] })).toHaveLength(5);
  });
  it("an upload with no rows invents nothing; no photo is no gallery", () => {
    expect(productImages({ image: "/api/uploads/b.webp", gallery: [] })).toEqual(["/api/uploads/b.webp"]);
    expect(productImages({ image: "", gallery: ["/x.webp"] })).toEqual([]);
  });
});
