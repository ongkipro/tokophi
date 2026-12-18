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

// Checkbox is 16px and Switch 18px tall by design; an invisible overlay is the tap zone. Below md it must
// reach 44px. Pagination speaks Indonesian to screen readers (it said "Go to previous page").
describe("toggle tap zones and pagination labels", () => {
  const read = (f: string) => textWithoutComments(readFileSync(join(__dirname, f), "utf8"));
  it("checkbox overlay is 44px below md", () => {
    expect(read("components/ui/checkbox.tsx")).toMatch(/max-md:after:-inset-3\.5/);
  });
  it("switch overlay is 44px tall below md", () => {
    expect(read("components/ui/switch.tsx")).toMatch(/max-md:after:-inset-y-3\.5/);
  });
  it("pagination labels are Indonesian", () => {
    const src = read("components/ui/pagination.tsx");
    expect(src).toMatch(/"Halaman sebelumnya"/);
    expect(src).toMatch(/"Halaman berikutnya"/);
    expect(src).not.toMatch(/Go to (previous|next) page/);
  });
});

describe("rich text toolbar", () => {
  it("buttons are 44px below md", () => {
    const src = textWithoutComments(readFileSync(join(__dirname, "components/ui/rich-text-editor.tsx"), "utf8"));
    expect(src).toMatch(/size-8[^"]*\bmax-md:size-11\b/);
  });
});
