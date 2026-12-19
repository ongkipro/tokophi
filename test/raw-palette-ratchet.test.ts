import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  isTestFile,
  REPO_ROOT,
  SOURCE_SCAN_TIMEOUT_MS,
  textOfFile,
  textWithoutComments,
  trackedSources,
} from "./source-code";

// UI-UNIFY Phase 5a (Super Admin) + UI-REVIEW-1202 (Seller, Affiliate, Akun TokoΦ) — every surface
// built on `@tokophi/ui` uses semantic status/chart tokens (`success`, `warning`, `info`,
// `destructive`, `primary`, `secondary`, `muted`, `chart-1..5`), never raw Tailwind palette utility
// classes (`bg-amber-500/12`, `text-emerald-600`, `border-rose-300`, …). Measured contrast for every
// status token is pinned in `packages/ui/src/tone-contrast.test.ts`; this ratchet keeps raw palette
// classes out of those apps.
//
// The ONE exception, named: `apps/admin/components/theme/` renders STOREFRONT previews inside the
// Store Builder, in the storefront's own palette (`apps/admin/app/globals.css` preview `@theme`).
//
// Uses `textWithoutComments` (not `codeOnly`) DELIBERATELY: Tailwind classes live inside JSX
// attribute literals and string maps that are emitted to the browser as CSS classes. Stripping
// comments stops prose notes from tripping the guard while keeping emitted class strings intact.
const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|ring|from|to|via|fill|stroke)-(?:amber|emerald|green|rose|red|sky|blue|indigo|violet|purple|yellow|orange|teal|cyan|lime|pink|fuchsia|slate|gray|zinc|neutral|stone)-\d+\b/g;

export function rawPaletteClasses(text: string): string[] {
  return [...new Set([...text.matchAll(RAW_PALETTE_CLASS)].map((m) => m[0]))];
}

// Surfaces on the shared token system, and the shared package itself (its `admin/kpi-tile` pill still
// carried emerald/red after UI-REVIEW-1202 because this list did not include it). Storefront / landing
// / docs keep their own design language.
const SCOPES = ["apps/super-admin/", "apps/admin/", "apps/affiliate/", "apps/account/", "packages/ui/"] as const;
const EXEMPT = ["apps/admin/components/theme/"] as const;

describe("admin-system surfaces use semantic tokens (no raw Tailwind palette classes)", () => {
  it("the detector itself catches raw palette strings, ignores comments, and allows semantic tokens", () => {
    const orig = readFileSync(path.join(REPO_ROOT, "apps/super-admin/components/bits.tsx"), "utf8");
    // Anchor follows bits.tsx: since UI-BOARD P4 its badges map a state to a `tone`, not a Badge `variant`.
    const mutated = orig.replace('tone: "warn"', 'tone: "warn", cls: "bg-amber-500/12 text-amber-700"');
    expect(mutated).not.toBe(orig);
    expect(rawPaletteClasses(textWithoutComments(mutated))).toEqual(["bg-amber-500", "text-amber-700"]);

    const commentOnly = `// formerly bg-emerald-500 text-rose-700\nexport const ok = "bg-success/10 text-success border-warning/30";`;
    expect(rawPaletteClasses(textWithoutComments(commentOnly))).toEqual([]);
  });

  it(
    "zero non-test source files in Super Admin, Seller, Affiliate and Akun TokoΦ emit raw Tailwind palette classes",
    () => {
      const offenders: string[] = [];
      for (const rel of trackedSources()) {
        if (!SCOPES.some((s) => rel.startsWith(s)) || EXEMPT.some((e) => rel.startsWith(e)) || isTestFile(rel)) continue;
        const hits = rawPaletteClasses(textOfFile(rel));
        if (hits.length > 0) offenders.push(`${rel}: ${hits.join(", ")}`);
      }
      expect(offenders).toEqual([]);
    },
    SOURCE_SCAN_TIMEOUT_MS,
  );
});
