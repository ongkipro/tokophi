import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { textWithoutComments } from "../../../test/source-code";

// ONE content width for Super Admin, the same rule as the Seller panel (apps/admin/lib/page-width.test.ts,
// owner 2026-12-19: every sidebar page must line up). The shell sets it; a page that centres itself
// in its own box puts its title somewhere else on a wide screen. Before this there were three: 1400, 1100 and the full
// panel width, and Update Log sat in an 896 box with its padding applied twice.
//
// textWithoutComments, not codeOnly: the claim is about emitted class names, which live in strings.
const APP = join(__dirname, "..", "app", "(platform)");
const CHROME = join(APP, "platform-shell.tsx");

// A page-level box = a centred max-width. Dialogs, table cells and inner cards are not centred.
const PAGE_BOX = /className\s*=\s*"mx-auto\s+max-w-/;

// Named exceptions, each with its reason.
const ALLOWED = new Set([
  // A support ticket thread: a reading column, like a chat. Not a sidebar page.
  "tiket/[id]/thread-client.tsx",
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
    expect(files.length).toBeGreaterThan(30);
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
