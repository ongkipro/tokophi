import { describe, expect, it } from "vitest";
import { copyTitle, PRODUCT_SHORT_DESC_MAX, PRODUCT_TITLE_MAX, productTextProblem } from "./product-text";
import { readFileSync } from "node:fs";
import path from "node:path";
import { codeOnly } from "../../../test/source-code";

const t = (n: number) => "a".repeat(n);

describe("product text limits", () => {
  it("are 70 / 180 (owner request 2026-12-08)", () => {
    expect([PRODUCT_TITLE_MAX, PRODUCT_SHORT_DESC_MAX]).toEqual([70, 180]);
  });

  it("title: 70 incl. spaces fits, 71 is refused", () => {
    expect(productTextProblem({ name: "a b".padEnd(70, " x") })).toBeNull();
    expect(productTextProblem({ name: t(70) })).toBeNull();
    expect(productTextProblem({ name: t(71) })).toMatch(/Judul produk maksimal 70/);
  });

  it("a stored long title saved UNCHANGED is grandfathered; any edit must fit", () => {
    const old = t(81);
    expect(productTextProblem({ name: old }, old)).toBeNull();
    expect(productTextProblem({ name: old + "b" }, old)).toMatch(/maksimal 70/);
    expect(productTextProblem({ name: t(75) }, old)).toMatch(/maksimal 70/);
  });

  it("short description: 180 fits, 181 is refused; blank is fine", () => {
    expect(productTextProblem({ name: "x", shortDescription: t(180) })).toBeNull();
    expect(productTextProblem({ name: "x", shortDescription: t(181) })).toMatch(/Deskripsi singkat maksimal 180/);
    expect(productTextProblem({ name: "x", shortDescription: undefined })).toBeNull();
  });

  it("a copy's title fits the limit and keeps its suffix", () => {
    expect(copyTitle("Kaos")).toBe("Kaos (Salinan)");
    const c = copyTitle(t(100));
    expect(c.length).toBeLessThanOrEqual(70);
    expect(c.endsWith(" (Salinan)")).toBe(true);
  });

  it("createProduct, updateProduct and duplicateProduct all go through the limit", () => {
    const src = codeOnly(readFileSync(path.join(__dirname, "actions/products.ts"), "utf8"));
    for (const fn of ["createProduct", "updateProduct"]) {
      const body = src.slice(src.indexOf(`function ${fn}`), src.indexOf("export async function", src.indexOf(`function ${fn}`) + 10));
      expect(body, fn).toMatch(/assertProductText\s*\(\s*input\b/);
    }
    expect(src).toMatch(/function\s+assertProductText[\s\S]{0,200}productTextProblem\s*\(/);
    const dup = src.slice(src.indexOf("function duplicateProduct"));
    expect(dup).toMatch(/copyTitle\s*\(/);
  });

  it("the editor's inputs stop at the same limits", () => {
    const ed = readFileSync(path.join(__dirname, "../app/(admin)/produk/[id]/product-editor.tsx"), "utf8");
    expect(ed).toMatch(/id="p-judul"[\s\S]{0,200}maxLength=\{titleMax\}/);
    expect(ed).toMatch(/id="p-short-desc"[\s\S]{0,200}maxLength=\{PRODUCT_SHORT_DESC_MAX\}/);
  });
});
