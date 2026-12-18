// Phone touch targets for the Seller CONTENT area live in globals.css, scoped to `main` and dialogs, below md only.
// The topbar is deliberately excluded (32px boxes + overlay tap zone; a wider box brings the 320px overflow back),
// so the rule must never be widened to the bare [data-slot="button"].
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { textWithoutComments } from "../../../test/source-code";

const css = readFileSync(join(__dirname, "..", "app", "globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const mobile = /@media\s*\(max-width:\s*767px\)\s*\{([\s\S]*)\}\s*$/.exec(css)?.[1] ?? "";

describe("seller phone touch targets", () => {
  it("content buttons and inputs are 44px tall below md", () => {
    expect(mobile).toMatch(/main[\s\S]*?\[data-slot="button"\][\s\S]*?min-height:\s*2\.75rem/);
  });
  it("row menu and dialog triggers are covered (Base UI renders them with their own data-slot)", () => {
    const selectors = mobile.split("{")[0] ?? "";
    expect(selectors).toMatch(/\[data-slot="dropdown-menu-trigger"\]/);
    expect(selectors).toMatch(/\[data-slot="dialog-trigger"\]/);
  });
  it("is scoped to main/dialogs, never the bare primitive (that would widen the topbar)", () => {
    const selectors = mobile.split("{")[0] ?? "";
    expect(selectors).toMatch(/:where\(main,/);
    expect(selectors).not.toMatch(/^\s*\[data-slot="button"\]/);
  });
});

// Row title links in the card layouts are bare text links (20px tall). Padding grows the tap zone to 44px
// and the negative margin cancels it, so the card does not get taller. Below md only.
describe("seller row title links", () => {
  const files = [
    "app/(admin)/produk/inventori/inventori-client.tsx",
    "app/(admin)/produk/kategori/kategori-client.tsx",
    "app/(admin)/blog/blog-client.tsx",
    "app/(admin)/halaman/halaman-client.tsx",
  ];
  for (const f of files) {
    it(`${f} keeps a 44px tap zone for its title link`, () => {
      const src = textWithoutComments(readFileSync(join(__dirname, "..", f), "utf8"));
      expect(src).toMatch(/"line-clamp-2\s+max-md:-my-3\s+max-md:py-3\b/);
    });
  }
});

describe("seller Akun sub-navigation", () => {
  it("its links are 44px tall below md", () => {
    const src = textWithoutComments(readFileSync(join(__dirname, "..", "app/(admin)/akun/akun-nav.tsx"), "utf8"));
    expect(src).toMatch(/max-md:min-h-11/);
  });
});

// With 44px row buttons the Navigasi item title was squeezed to ~49px and broke mid-word ("Kateg-ri") whenever
// the Sub-menu badge sat beside it. Below md the badge wraps under a full-width title instead.
describe("seller Navigasi item row", () => {
  it("gives the title a full line below md and lets the badge wrap", () => {
    const src = textWithoutComments(readFileSync(join(__dirname, "..", "app/(admin)/navigasi/navigasi-client.tsx"), "utf8"));
    expect(src).toMatch(/max-md:basis-full/);
    expect(src).toMatch(/gap-1\.5\s+max-md:flex-wrap/);
  });
});

// Phase 5 (2026-12-18), measured with the Volum geometry contract plus a 390px control audit.
describe("seller phone controls, phase 5", () => {
  it("pagination links and date inputs are covered by the content rule", () => {
    const selectors = mobile.split("{")[0] ?? "";
    expect(selectors).toMatch(/\[data-slot="pagination-link"\]/);
    expect(selectors).toMatch(/input\[type="date"\]/);
  });
  it("the landing HTML textarea keeps the Textarea sizes: 16px on phones (12px makes iOS zoom), 14px on desktop", () => {
    const src = textWithoutComments(readFileSync(join(__dirname, "..", "app/(admin)/promo/html/[id]/landing-editor-client.tsx"), "utf8"));
    expect(src).toMatch(/className\s*=\s*"font-mono"/);
    expect(src).not.toMatch(/"font-mono\s+text-xs"/);
  });
  for (const f of ["app/(admin)/diskon/[id]/discount-editor.tsx", "app/(admin)/halaman/[id]/page-editor.tsx"]) {
    it(`${f} status segments are 44px below md`, () => {
      const src = textWithoutComments(readFileSync(join(__dirname, "..", f), "utf8"));
      expect(src).toMatch(/transition-colors\s+max-md:min-h-11/);
    });
  }
});
