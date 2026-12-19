import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { textWithoutComments } from "../../../test/source-code";

// ONE content width for the Seller panel (owner 2026-12-19: every sidebar page must line up, "jangan
// tumpang tindih atau lebarnya nggak sesuai"). The shell sets it; a page that centres itself in its
// own narrower or wider box puts its title somewhere else on a wide screen. Measured before the fix
// at 1920: five different widths (full, 1400, 1152, 1100, 1024).
//
// textWithoutComments, not codeOnly: the claim is about emitted class names, which live in strings.
const APP = join(__dirname, "..", "app", "(admin)");
const CHROME = join(__dirname, "..", "components", "admin", "admin-chrome.tsx");

// A page-level box = a centred max-width. Dialogs, table cells and inner cards are not centred.
const PAGE_BOX = /className\s*=\s*"mx-auto\s+max-w-/;

// Named exceptions, each with its reason.
const ALLOWED = new Set([
  // A support conversation thread: a reading column, like a chat. Not a sidebar page.
  "bantuan/[id]/thread-client.tsx",
]);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith(".tsx") ? [p] : [];
  });
}

describe("one page width, set by the shell", () => {
  it("the shell wraps every page in the one container", () => {
    // Raw source on purpose: the scanner splits JSX attribute names into tokens, and no comment in
    // that file spells this markup, so there is no prose to be fooled by.
    const src = readFileSync(CHROME, "utf8");
    expect(src).toMatch(/<main[^>]*>\s*<div\s+className="mx-auto w-full max-w-7xl"\s+data-page-container\s*>\s*\{children\}\s*<\/div>\s*<\/main>/);
  });

  it("no page centres itself in its own max-width", () => {
    const files = walk(APP);
    expect(files.length).toBeGreaterThan(80);
    const offenders = files
      .filter((f) => PAGE_BOX.test(textWithoutComments(readFileSync(f, "utf8"))))
      .map((f) => relative(APP, f))
      .filter((f) => !ALLOWED.has(f));
    expect(offenders).toEqual([]);
  });

  it("every named exception still exists and still needs its exemption", () => {
    for (const f of ALLOWED) expect(PAGE_BOX.test(textWithoutComments(readFileSync(join(APP, f), "utf8"))), f).toBe(true);
  });
});
