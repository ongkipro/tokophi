// textWithoutComments, not codeOnly: the claim is about class strings, which codeOnly blanks.
// Tabs carry the main navigation of Pesanan, Saldo, Blog, Diskon. On a phone they were 25px tall
// (measured 2026-12-18, house baseline is 44px). Below `md` a horizontal tab must be 44px; desktop keeps h-8.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { textWithoutComments } from "../../../test/source-code";

const src = textWithoutComments(readFileSync(join(__dirname, "components/ui/tabs.tsx"), "utf8"));

describe("tabs touch target", () => {
  it("horizontal tab triggers are 44px below md", () => {
    expect(src).toMatch(/max-md:group-data-horizontal\/tabs:h-11/);
  });
  it("the list lets the trigger set its height below md, and stays h-8 above", () => {
    expect(src).toMatch(/max-md:group-data-horizontal\/tabs:h-auto/);
    expect(src).toMatch(/group-data-horizontal\/tabs:h-8/);
  });
});

// Same pass, same reason: the phone card variant of ResponsiveTable titles a row with a link. Measured
// 2026-12-18 at 390px: 36-40px tall on Produk, Pelanggan and Halaman (baseline 44px). The card only exists
// below md, so `min-h-11` has no desktop effect.
describe("responsive table card title link", () => {
  const card = textWithoutComments(readFileSync(join(__dirname, "components/admin/responsive-table.tsx"), "utf8"));
  it("is 44px tall", () => {
    expect(card).toMatch(/<\s*Link\s+href\s*=\s*\{\s*href\s*\}\s+className\s*=\s*"[^"]*\bmin-h-11\b/);
  });
});
