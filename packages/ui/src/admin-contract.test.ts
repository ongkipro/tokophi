import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { textWithoutComments } from "../../../test/source-code";

/**
 * The SOURCE half of design/admin-contract.json (volum-default, adopted 2026-12-08). The rendered
 * half is measured in a browser (admin-geometry.mjs); this pins the classes that produce it, so a
 * regression is red in `npm test` before anyone opens a browser.
 *
 * Scanned: every .tsx under the Seller and Super Admin apps and packages/ui/src. Exempt, BY NAME:
 * apps/admin/components/theme/** — the Store Builder canvas renders the SHOPPER's storefront
 * (shop theme radii and gradients), not admin chrome.
 */
const ROOT = path.resolve(__dirname, "../../..");
const SCAN = ["apps/admin/app", "apps/admin/components", "apps/super-admin/app", "apps/super-admin/components", "packages/ui/src"];
const EXEMPT = ["apps/admin/components/theme/"];

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name.startsWith(".")) return [];
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return name.endsWith(".tsx") ? [p] : [];
  });
}
const rel = (f: string) => path.relative(ROOT, f);
const ALL = SCAN.flatMap((d) => files(path.join(ROOT, d))).filter((f) => !EXEMPT.some((e) => rel(f).startsWith(e)));
// textWithoutComments, not codeOnly: every claim here is about EMITTED markup (the class strings the
// browser receives), and codeOnly blanks string contents. Comments are stripped so a doc comment that
// names a retired class ("rounded-xl → rounded-lg") is not an offender.
const CODE = new Map(ALL.map((f) => [rel(f), textWithoutComments(readFileSync(f, "utf8"))]));

function offenders(re: RegExp): string[] {
  const out: string[] = [];
  for (const [f, src] of CODE) for (const m of src.matchAll(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"))) out.push(`${f}: ${m[0]}`);
  return out;
}

describe("admin UI contract (design/admin-contract.json) — source guard", () => {
  it("scans a real tree", () => {
    expect(ALL.length).toBeGreaterThan(250);
    expect(existsSync(path.join(ROOT, "design/admin-contract.json"))).toBe(true);
  });

  it("radius scale stops at 10px: no rounded-xl / 2xl / 3xl in admin chrome", () => {
    expect(offenders(/\brounded-(?:[tblrse]{1,2}-)?(?:xl|2xl|3xl)\b/)).toEqual([]);
  });

  it("text floor is 12px: no text-[9px|10px|11px] or sub-0.75rem sizes", () => {
    expect(offenders(/\btext-\[(?:[0-9]|1[01])px\]|\btext-\[0\.(?:[0-6]\d*|7[0-4]\d*)rem\]/)).toEqual([]);
  });

  it("no decorative icon tile: a centred box with a tinted fill wrapping a glyph", () => {
    // A box that only centres something (size-N + flex/grid centring) AND paints a semantic tint.
    // Initial avatars (`text-xs font-semibold` initials) are people, not icons — they are exempt by
    // their text classes, never by file.
    const tile = /className\s*=\s*"[^"]*\bsize-(?:6|7|8|9|10|11|12|14)\b[^"]*(?:justify-center|place-items-center)[^"]*\bbg-(?:primary|success|warning|destructive|info|emerald|amber|rose|sky|violet|indigo|blue|green|red|orange)(?:\/\d+)?\b[^"]*"/;
    expect(offenders(tile).filter((m) => !/\bfont-(?:semibold|bold)\b/.test(m))).toEqual([]);
  });

  it("no icon tile whose tint arrives through a variable (cn(\"…centred box…\", tint))", () => {
    // The shape three tiles hid in: the box classes are literal, the colour comes from a map
    // (`tint`, `accent`, `meta.cls`), so the literal pattern above never sees a bg-*. A centred,
    // fixed-size box whose ONLY other input is a variable is that tile, whatever the variable holds.
    const viaVar = /cn\s*\(\s*"[^"]*\bsize-(?:6|7|8|9|10|11|12|14)\b[^"]*(?:justify-center|place-items-center)[^"]*"\s*,\s*[A-Za-z_$][\w$.]*\s*,?\s*\)/;
    // `className` is the caller's passthrough on a primitive (avatar, pagination), not a colour map.
    expect(offenders(viaVar).filter((m) => !/,\s*className\s*,?\s*\)$/.test(m))).toEqual([]);
  });

  it("no gradient fills in admin chrome", () => {
    expect(offenders(/\bbg-(?:gradient-to|linear-to|radial)-/)).toEqual([]);
  });

  it("KpiTile renders no icon (label, value, one comparison)", () => {
    const tile = CODE.get("packages/ui/src/components/admin/kpi-tile.tsx") ?? "";
    expect(tile).toMatch(/export function KpiTile/);
    expect(tile).not.toMatch(/<\s*Icon\b/);
  });

  it("shared control heights match the contract (button 32/36/40, input 36)", () => {
    const button = CODE.get("packages/ui/src/components/ui/button.tsx") ?? "";
    expect(button).toMatch(/size\s*:\s*\{\s*default\s*:\s*"h-9\b/);
    expect(button).toMatch(/\bsm\s*:\s*"h-8\b/);
    expect(button).toMatch(/\blg\s*:\s*"h-10\b/);
    expect(button).not.toMatch(/\bh-(?:6|7)\b/);
    expect(CODE.get("packages/ui/src/components/ui/input.tsx") ?? "").toMatch(/\bh-9\b/);
  });

  it("every native <select> is 16px on mobile (iOS zoom), never an unprefixed text-sm/xs", () => {
    const bad: string[] = [];
    for (const [f, src] of CODE) {
      for (const m of src.matchAll(/<\s*select\b[^>]*?className\s*=\s*(?:"([^"]*)"|\{\s*([A-Z_]+)[^}]*\})/g)) {
        const cls = m[1] ?? new RegExp(`const ${m[2]}\\s*=\\s*"([^"]*)"`).exec(src)?.[1] ?? "";
        // 16px is the hard floor (below it iOS zooms the page on focus). md:text-sm is the desktop
        // size; a select that only exists below lg (pengaturan's section picker sits in lg:hidden)
        // legitimately stays text-base, so only text-base is required.
        if (!/\btext-base\b/.test(cls) || /(?:^|\s)text-(?:xs|sm)\b/.test(cls)) bad.push(`${f}: ${cls.slice(0, 80)}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
