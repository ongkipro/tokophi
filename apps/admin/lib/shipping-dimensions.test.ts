import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { codeOnly } from "../../../test/source-code";

// Package dimension calculation invariant (`shipping-weight.ts`): both cart and existing-order
// weighers read dimensions from `products` (not `product_variants`) and aggregate with `stackedDims`.
const admin = (p: string) => codeOnly(readFileSync(fileURLToPath(new URL(p, import.meta.url)), "utf8"));

const AXES = ["lengthCm", "widthCm", "heightCm"] as const;

describe("package dimensions are computed consistently from products", () => {
  it("weightForCart reads them from `products`, not from the variant", () => {
    const src = admin("./shipping-weight.ts");
    for (const col of AXES) {
      expect(src, col).toMatch(new RegExp(String.raw`\w\s*:\s*schema\s*\.\s*products\s*\.\s*${col}\b`));
    }
  });

  it("both entry points return them via stackedDims — the cart AND an existing order", () => {
    const src = admin("./shipping-weight.ts");
    expect(src.match(/\.\.\.\s*stackedDims\s*\(/g) ?? []).toHaveLength(2);
    expect(src).not.toMatch(/maxDims/);
  });
});
