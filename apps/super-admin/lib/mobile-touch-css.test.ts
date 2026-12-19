// Phone touch targets for Super Admin live in its own globals.css, below md only (see the comment there for why
// the shared Button is NOT the place). This pins the rule so a tidy-up cannot silently drop it.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "..", "app", "globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const mobile = /@media\s*\(max-width:\s*767px\)\s*\{([\s\S]*)\}\s*$/.exec(css)?.[1] ?? "";

describe("super-admin phone touch targets", () => {
  it("buttons and inputs are at least 44px tall below md", () => {
    expect(mobile).toMatch(/\[data-slot="button"\][\s\S]*?min-height:\s*2\.75rem/);
    expect(mobile).toMatch(/\[data-slot="input"\]/);
    // The Akun menu and the "Tambah" dialogs are triggers, not data-slot="button": they were the last 32px survivors.
    expect(mobile).toMatch(/\[data-slot="dropdown-menu-trigger"\]/);
    expect(mobile).toMatch(/\[data-slot="dialog-trigger"\]/);
  });
  it("icon-only squares get the width as well", () => {
    expect(mobile).toMatch(/size-8[\s\S]*?min-width:\s*2\.75rem/);
  });
});

describe("super admin phone controls, phase 5", () => {
  it("pagination links and date inputs are 44px below md", () => {
    const css = readFileSync(join(__dirname, "..", "app", "globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const block = /@media\s*\(max-width:\s*767px\)\s*\{([\s\S]*)\}\s*$/.exec(css)?.[1] ?? "";
    const heightRule = block.split("min-height")[0] ?? "";
    expect(heightRule).toMatch(/\[data-slot="pagination-link"\]/);
    expect(heightRule).toMatch(/input\[type="date"\]/);
  });
});

describe("super admin phone layout, phase 6", () => {
  it("the Tiket tab strip does not bleed past its card padding", () => {
    const src = readFileSync(join(__dirname, "..", "app/(platform)/tiket/tiket-client.tsx"), "utf8");
    expect(src).toMatch(/<TabStrip className="mx-0 px-0">/);
  });
});

// Shell (2026-12-18): same Volum inset concept as Seller. No sidebar rule, one rounded content panel.
describe("super admin shell follows the Volum inset concept", () => {
  const s = readFileSync(join(__dirname, "..", "app/(platform)/platform-shell.tsx"), "utf8");
  it("sidebar has no right rule and the content is one rounded panel", () => {
    expect(s).not.toMatch(/self-start\s+border-r/);
    expect(s).not.toMatch(/h-16 shrink-0 items-center border-b px-5/);
    expect(s).toMatch(/min-h-screen\s+w-full\s+bg-sidebar/);
    // UI-BOARD (2026-12-19): told apart by tone and rounding, not by an outline.
    expect(s).toMatch(/bg-canvas[^"]*lg:rounded-lg/);
    expect(s).not.toMatch(/(?:md|lg):border\b/);
  });
});
