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
const TAP_LINK = /"block\s+max-md:-my-3\s+max-md:py-3\b[^"]*"[\s\S]{0,600}?<\s*span\s+className\s*=\s*"line-clamp-2"/;
const CLAMP_ON_PADDED_LINK = /"line-clamp-2\s+max-md:-my-3\s+max-md:py-3\b/;
describe("seller row title links", () => {
  it("self-check: the old clamp-on-link form fails, the inner-span form passes", () => {
    const oldForm = `<Link className="line-clamp-2 max-md:-my-3 max-md:py-3 font-medium" title={p.name}>{p.name}</Link>`;
    const newForm = `<Link className="block max-md:-my-3 max-md:py-3 font-medium" title={p.name}>\n<span className="line-clamp-2">{p.name}</span></Link>`;
    expect(oldForm).not.toMatch(TAP_LINK);
    expect(oldForm).toMatch(CLAMP_ON_PADDED_LINK);
    expect(newForm).toMatch(TAP_LINK);
    expect(newForm).not.toMatch(CLAMP_ON_PADDED_LINK);
  });
  const files = [
    "app/(admin)/produk/inventori/inventori-client.tsx",
    "app/(admin)/produk/kategori/kategori-client.tsx",
    "app/(admin)/blog/blog-client.tsx",
    "app/(admin)/halaman/halaman-client.tsx",
  ];
  for (const f of files) {
    it(`${f} keeps a 44px tap zone for its title link`, () => {
      const src = textWithoutComments(readFileSync(join(__dirname, "..", f), "utf8"));
      expect(src).toMatch(TAP_LINK);
      // The clamp must NOT sit on the padded link: there the bottom padding showed the clipped third
      // line over the caption below (Inventori at 390, 2026-12-19). It goes on the inner span.
      expect(src).not.toMatch(CLAMP_ON_PADDED_LINK);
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

// Phase 6 (2026-12-18): detail and editor routes. A control that only appears on hover does not exist on a
// touch screen: the product image delete button and the grid-view row checkbox were invisible on phones.
describe("seller detail screens on phones, phase 6", () => {
  const read = (f: string) => textWithoutComments(readFileSync(join(__dirname, "..", f), "utf8"));
  it("the product image delete button is visible without hover below md", () => {
    expect(read("app/(admin)/produk/[id]/product-editor.tsx")).toMatch(/opacity-0\s+transition-opacity\s+max-md:opacity-100/);
  });
  it("the product grid checkbox is visible without hover below md", () => {
    expect(read("app/(admin)/produk/produk-client.tsx")).toMatch(/group-hover:opacity-100\s+max-md:opacity-100/);
  });
  it("tag and variant-value remove buttons carry a 44px tap overlay below md", () => {
    expect(read("app/(admin)/pelanggan/[id]/customer-detail.tsx")).toMatch(/max-md:after:-inset-4/);
    expect(read("app/(admin)/produk/[id]/product-editor.tsx")).toMatch(/max-md:after:-inset-3\.5/);
  });
});

// Dashboard on phones (owner: "halaman dashboard belum rapi", 2026-12-18). Measured at 390px: the work-queue
// grid had no explicit single column, so its implicit `auto` track grew to the longest label and the tiles ran
// out of the card; the recent-orders Total was clipped ("Rp 434.").
describe("seller dashboard on phones", () => {
  const read = (f: string) => textWithoutComments(readFileSync(join(__dirname, "..", f), "utf8"));
  it("the work queue grid has an explicit single column", () => {
    expect(read("components/admin/dashboard/action-queue.tsx")).toMatch(/"grid\s+grid-cols-1\s+gap-2\s+sm:grid-cols-2/);
  });
  it("recent orders drops the avatar and the age below sm so the total fits", () => {
    const src = read("components/admin/recent-orders.tsx");
    expect(src).toMatch(/"size-8\s+max-sm:hidden"/);
    expect(src).toMatch(/className\s*=\s*"max-sm:hidden"/);
  });
});

// Phase 7 (2026-12-18): on desktop the sales chart was a fixed 300px plot inside a card stretched to the
// activity feed beside it, leaving a blank band (~150px at 1440). The plot takes the card's height from lg up.
describe("seller dashboard sales chart", () => {
  const read = (f: string) => textWithoutComments(readFileSync(join(__dirname, "..", f), "utf8"));
  it("fills its card from lg up and keeps 300px as the floor", () => {
    expect(read("components/admin/sales-chart.tsx")).toMatch(/h-\[300px\]\s+w-full\s+lg:h-full\s+lg:min-h-\[300px\]/);
    // Opt-in: Analitik renders the same chart and must keep the plain 300px plot (it grew to 615px otherwise).
    expect(read("components/admin/sales-chart.tsx")).toMatch(/fill\s*\?/);
    expect(read("app/(admin)/analitik/analitik-client.tsx")).not.toMatch(/<\s*SalesChart[^>]*\bfill\b/);
    expect(read("app/(admin)/dashboard-client.tsx")).toMatch(/"lg:min-h-0\s+lg:flex-1"/);
  });
});

// Shell (2026-12-18, owner: "samakan konsep volum admin biar tidak banyak garis"): the sidebar carries no rule
// of its own and the content is one rounded panel on the sidebar tone, as in Volum admin's inset layout.
describe("seller shell follows the Volum inset concept", () => {
  const read = (f: string) => textWithoutComments(readFileSync(join(__dirname, "..", f), "utf8"));
  it("sidebar has no right rule and no rules under the brand or the subscription badge", () => {
    const s = read("components/admin/sidebar.tsx");
    expect(s).not.toMatch(/border-r\b/);
    expect(s).not.toMatch(/"[^"]*\bborder-b\b[^"]*"/);
  });
  it("content is one rounded panel on the sidebar tone", () => {
    const c = read("components/admin/admin-chrome.tsx");
    expect(c).toMatch(/min-h-screen\s+w-full\s+bg-sidebar/);
    // UI-BOARD (2026-12-19, owner: "mengurangi garis-garis"): the panel is told apart by TONE
    // (`bg-canvas` on `bg-sidebar`) and its rounding, no longer by an outline and a shadow.
    expect(c).toMatch(/bg-canvas[^"]*lg:rounded-lg/);
    expect(c).not.toMatch(/lg:border\b/);
    expect(c).not.toMatch(/<main[^>]*bg-muted/);
  });
});
