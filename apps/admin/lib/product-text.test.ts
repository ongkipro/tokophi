import { describe, expect, it } from "vitest";
import { copyTitle, fitText, PRODUCT_SHORT_DESC_MAX, PRODUCT_TITLE_MAX, productTextProblem } from "./product-text";
import { readFileSync } from "node:fs";
import path from "node:path";
import { codeOnly } from "../../../test/source-code";

const t = (n: number) => "a".repeat(n);

/** The body of `export async function <name>` up to the next top-level export — bounded, never to EOF. */
function fnBody(src: string, name: string): string {
  const start = src.indexOf(`function ${name}`);
  expect(start, name).toBeGreaterThan(-1);
  const next = src.indexOf("export async function", start + 10);
  return src.slice(start, next === -1 ? undefined : next);
}

describe("product text limits", () => {
  it("are 70 / 180 (owner request 2026-12-08)", () => {
    expect([PRODUCT_TITLE_MAX, PRODUCT_SHORT_DESC_MAX]).toEqual([70, 180]);
  });

  it("title: 70 incl. spaces fits, 71 is refused; surrounding whitespace does not count", () => {
    expect(productTextProblem({ name: "a b".padEnd(70, " x") })).toBeNull();
    expect(productTextProblem({ name: t(70) })).toBeNull();
    expect(productTextProblem({ name: `  ${t(70)}  ` })).toBeNull();
    expect(productTextProblem({ name: t(71) })).toMatch(/Judul produk maksimal 70/);
  });

  it("a stored long title saved UNCHANGED is grandfathered (whitespace-insensitive); any edit must fit", () => {
    const old = t(81);
    expect(productTextProblem({ name: old }, { title: old })).toBeNull();
    expect(productTextProblem({ name: old }, { title: ` ${old} ` })).toBeNull();
    expect(productTextProblem({ name: old + "b" }, { title: old })).toMatch(/maksimal 70/);
    expect(productTextProblem({ name: t(75) }, { title: old })).toMatch(/maksimal 70/);
  });

  it("short description: 180 fits, 181 is refused; blank is fine; an old 181–200 one saved unchanged is grandfathered", () => {
    expect(productTextProblem({ name: "x", shortDescription: t(180) })).toBeNull();
    expect(productTextProblem({ name: "x", shortDescription: t(181) })).toMatch(/Deskripsi singkat maksimal 180/);
    expect(productTextProblem({ name: "x", shortDescription: undefined })).toBeNull();
    const old = t(195);
    expect(productTextProblem({ name: "x", shortDescription: old }, { shortDescription: old })).toBeNull();
    expect(productTextProblem({ name: "x", shortDescription: old + "b" }, { shortDescription: old })).toMatch(/maksimal 180/);
  });

  it("fitText never splits an emoji and never ends in a space", () => {
    expect(fitText(t(59) + "🔥", 60)).toBe(t(59));
    expect(fitText("Kaos  Polos ", 6)).toBe("Kaos");
    expect(fitText("pendek", 60)).toBe("pendek");
    for (const s of [t(59) + "🔥🔥", "👨‍👩‍👧".repeat(30), "é".repeat(80)]) {
      const out = fitText(s, 60);
      expect(out.length).toBeLessThanOrEqual(60);
      expect(/[\uD800-\uDBFF]$/.test(out)).toBe(false);
    }
  });

  it("a copy's title fits the limit, keeps its suffix, and has no double or leading space", () => {
    expect(copyTitle("Kaos")).toBe("Kaos (Salinan)");
    expect(copyTitle("Kaos ")).toBe("Kaos (Salinan)");
    expect(copyTitle(" ".repeat(65))).toBe("(Salinan)");
    const c = copyTitle(t(100));
    expect(c.length).toBeLessThanOrEqual(70);
    expect(c.endsWith(" (Salinan)")).toBe(true);
    expect(copyTitle(t(59) + "🔥🔥")).toBe(t(59) + " (Salinan)");
  });

  it("createProduct, updateProduct (with the stored row) and duplicateProduct all go through the limit", () => {
    const src = codeOnly(readFileSync(path.join(__dirname, "actions/products.ts"), "utf8"));
    expect(src).toMatch(/function\s+assertProductText[\s\S]{0,300}productTextProblem\s*\(/);
    expect(fnBody(src, "createProduct")).toMatch(/assertProductText\s*\(\s*input\s*\)/);
    const update = fnBody(src, "updateProduct");
    expect(update).toMatch(/assertProductText\s*\(\s*input\s*,\s*owned\s*\)/);
    expect(update).toMatch(/shortDescription\s*:\s*schema\s*\.\s*products\s*\.\s*shortDescription/);
    const dup = fnBody(src, "duplicateProduct");
    expect(dup).toMatch(/copyTitle\s*\(/);
    expect(dup).toMatch(/fitText\s*\(/);
  });

  it("the editor's inputs and counters use the same limits", () => {
    const ed = readFileSync(path.join(__dirname, "../app/(admin)/produk/[id]/product-editor.tsx"), "utf8");
    expect(ed).toMatch(/id="p-judul"[\s\S]{0,200}maxLength=\{titleMax\}/);
    expect(ed).toMatch(/id="p-short-desc"[\s\S]{0,200}maxLength=\{shortMax\}/);
    expect(ed).toMatch(/counterClass\(name\.length, PRODUCT_TITLE_MAX\)/);
    expect(ed).toMatch(/\{num\(name\.length\)\}\/\{PRODUCT_TITLE_MAX\}/);
    expect(ed).toMatch(/counterClass\(shortDescription\.length, PRODUCT_SHORT_DESC_MAX\)/);
  });
});
