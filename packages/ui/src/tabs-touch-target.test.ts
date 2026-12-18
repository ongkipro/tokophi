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
