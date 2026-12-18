// Phone touch targets for the Seller CONTENT area live in globals.css, scoped to `main` and dialogs, below md only.
// The topbar is deliberately excluded (32px boxes + overlay tap zone; a wider box brings the 320px overflow back),
// so the rule must never be widened to the bare [data-slot="button"].
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "..", "app", "globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const mobile = /@media\s*\(max-width:\s*767px\)\s*\{([\s\S]*)\}\s*$/.exec(css)?.[1] ?? "";

describe("seller phone touch targets", () => {
  it("content buttons and inputs are 44px tall below md", () => {
    expect(mobile).toMatch(/main[\s\S]*?\[data-slot="button"\][\s\S]*?min-height:\s*2\.75rem/);
  });
  it("is scoped to main/dialogs, never the bare primitive (that would widen the topbar)", () => {
    const selectors = mobile.split("{")[0] ?? "";
    expect(selectors).toMatch(/:where\(main,/);
    expect(selectors).not.toMatch(/^\s*\[data-slot="button"\]/);
  });
});
