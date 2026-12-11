import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { codeOnly, textWithoutComments } from "../../../../test/source-code";

// COD-FIN-1206 D8 + D7 (2026-12-10).
const read = (rel: string) => readFileSync(path.join(__dirname, rel), "utf8");

describe("the ledger is summed in ONE place", () => {
  it("topbar takes its balance from getBalance(), never its own ledger query", () => {
    // codeOnly blanks string contents, so a raw SQL `from ledger_entries` is checked on the text form.
    const code = codeOnly(read("topbar.ts"));
    const text = textWithoutComments(read("topbar.ts"));
    expect(code).toMatch(/getBalance\s*\(\s*\)/);
    expect(text).not.toMatch(/\bledger_entries\b/);
  });
  it("getBalance() reports whether the store has ANY ledger row (the chip's hasHistory)", () => {
    expect(textWithoutComments(read("ledger.ts"))).toMatch(/count\s*\(\s*\*\s*\)[^"]*as\s+"entries"/);
  });
});

describe("Analitik says its product/category revenue is before the order voucher (D7)", () => {
  it("both line-item cards carry the caption", () => {
    const text = textWithoutComments(read("../../app/(admin)/analitik/analitik-client.tsx"));
    expect(text.match(/sebelum diskon voucher pesanan/g)?.length).toBe(2);
  });
});
