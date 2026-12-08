import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { textWithoutComments } from "../../../test/source-code";

/**
 * The SOURCE half of design/admin-contract.json (volum-default, adopted 2026-12-08). The rendered
 * half is measured in a browser (admin-geometry.mjs); this pins the classes that produce it, so a
 * regression is red in `npm test` before anyone opens a browser.
 *
 * Scanned: every .ts/.tsx (tests excluded) under the Seller and Super Admin apps — app, components AND
 * lib, where class maps live — and packages/ui/src. Exempt, BY NAME: apps/admin/components/theme/** —
 * the Store Builder canvas renders the SHOPPER's storefront (shop theme radii and gradients).
 *
 * Class checks read every STRING LITERAL as a class list, order-independent (Gemini review 2026-12-08:
 * the first version required `size-N … justify-center … bg-*` in that order inside `className="…"`,
 * so a reordered tile, `h-9 w-9`, or a tile built with cn() slipped through).
 */
const ROOT = path.resolve(__dirname, "../../..");
const SCAN = [
  "apps/admin/app", "apps/admin/components", "apps/admin/lib",
  "apps/super-admin/app", "apps/super-admin/components", "apps/super-admin/lib",
  "packages/ui/src",
];
const EXEMPT = ["apps/admin/components/theme/"];

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name.startsWith(".")) return [];
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith(".d.ts") ? [p] : [];
  });
}
const rel = (f: string) => path.relative(ROOT, f);
const ALL = SCAN.flatMap((d) => files(path.join(ROOT, d))).filter((f) => !EXEMPT.some((e) => rel(f).startsWith(e)));
const RAW = new Map(ALL.map((f) => [rel(f), readFileSync(f, "utf8")]));

/** Every string literal / template chunk in a file, with comments ignored (AST, not regex). */
function stringsOf(file: string, src: string): string[] {
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  const walk = (n: ts.Node) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) out.push(n.text);
    else if (ts.isTemplateExpression(n)) { out.push(n.head.text); for (const s of n.templateSpans) out.push(s.literal.text); }
    else if (ts.isJsxText(n)) { /* visible copy, not classes */ }
    ts.forEachChild(n, walk);
  };
  walk(sf);
  return out;
}
// Only strings that ARE class lists: prose (an Update Log entry naming "rounded-[12px]" in a sentence)
// is copy, not markup. A class list has no sentence punctuation between tokens and no capitalised
// word; a sentence always has one of the two.
const isClassList = (s: string) => !/[,;]\s|\.\s|[A-Z][a-z]/.test(s);
const STRINGS = new Map([...RAW].map(([f, src]) => [f, stringsOf(f, src).filter(isClassList)]));
/** Class tokens of one string, with variant prefixes (`md:`, `dark:`, `hover:`) stripped. */
// A variant may carry brackets (`data-[state=open]:`, `[&_svg]:`, `has-[>svg]:`) — strip those too.
const tokens = (s: string) => s.split(/\s+/).filter(Boolean).map((t) => t.replace(/^(?:(?:[\w-]*\[[^\]]*\][\w-]*|[\w-]+)(?:\/[\w-]+)?:)+/, ""));

function tokenOffenders(bad: (tok: string) => boolean): string[] {
  const out: string[] = [];
  for (const [f, strs] of STRINGS) for (const s of strs) for (const t of tokens(s)) if (bad(t)) out.push(`${f}: ${t}`);
  return out;
}

const TINT = /^bg-(?:primary|secondary|success|warning|destructive|info|accent|emerald|amber|rose|sky|violet|indigo|blue|green|red|orange|teal|purple|pink|yellow|lime|cyan|fuchsia)(?:-\d{2,3})?(?:\/\d+)?$/;
const BOX = /^(?:size-(?:6|7|8|9|10|11|12|14)|size-\[\d+px\])$/;
const CENTRE = /^(?:justify-center|place-items-center|place-content-center)$/;

describe("admin UI contract (design/admin-contract.json) — source guard", () => {
  it("scans a real tree", () => {
    expect(ALL.length).toBeGreaterThan(400);
    expect(ALL.some((f) => rel(f).startsWith("apps/admin/lib/"))).toBe(true);
    expect(existsSync(path.join(ROOT, "design/admin-contract.json"))).toBe(true);
  });

  it("radius scale stops at 10px: no rounded-xl/2xl/3xl/4xl and no arbitrary radius above 10px", () => {
    expect(tokenOffenders((t) => {
      if (/^rounded-(?:[tblrse]{1,2}-)?(?:xl|[2-9]xl)$/.test(t)) return true;
      const px = /^rounded-(?:[tblrse]{1,2}-)?\[(\d+(?:\.\d+)?)px\]$/.exec(t);
      const rem = /^rounded-(?:[tblrse]{1,2}-)?\[(\d*\.?\d+)rem\]$/.exec(t);
      return (px ? Number(px[1]) > 10 : false) || (rem ? Number(rem[1]) * 16 > 10 : false);
    })).toEqual([]);
  });

  it("text floor is 12px: no arbitrary text size below 12px / 0.75rem", () => {
    expect(tokenOffenders((t) => {
      const m = /^text-\[(?:length:)?(\d*\.?\d+)(px|rem|em)\]$/.exec(t);
      if (!m) return false;
      const px = m[2] === "px" ? Number(m[1]) : Number(m[1]) * 16;
      return px < 12;
    })).toEqual([]);
  });

  it("no decorative icon tile: one class list that is a fixed centred box AND paints a tint", () => {
    // Initial avatars (`font-semibold`/`font-bold` initials) are people, not icons — exempt by their
    // own classes, never by file.
    const bad: string[] = [];
    for (const [f, strs] of STRINGS) for (const s of strs) {
      const t = tokens(s);
      const box = t.some((x) => BOX.test(x)) || (t.some((x) => /^h-(?:6|7|8|9|10|11|12|14)$/.test(x)) && t.some((x) => /^w-(?:6|7|8|9|10|11|12|14)$/.test(x)));
      if (box && t.some((x) => CENTRE.test(x)) && t.some((x) => TINT.test(x)) && !t.some((x) => /^font-(?:semibold|bold)$/.test(x))) bad.push(`${f}: ${s.slice(0, 90)}`);
    }
    expect(bad).toEqual([]);
  });

  it("no icon tile whose tint arrives through an expression (cn(\"…centred box…\", tint ?? …))", () => {
    // The shape three tiles hid in: the box classes are literal, the colour comes from a map. A
    // fixed, centred box literal passed to cn() together with any non-literal argument other than the
    // primitive's own `className` passthrough is that tile, whatever the expression holds.
    const bad: string[] = [];
    for (const [f, src] of RAW) {
      const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
      const walk = (n: ts.Node) => {
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "cn") {
          const lits = n.arguments.filter(ts.isStringLiteral).map((a) => tokens(a.text)).flat();
          // An argument is harmless when every string it can yield is a neutral state (`active &&
          // "bg-muted text-foreground"`); it is a tint source when it yields a tint, or when it is an
          // opaque value (an identifier or member: `tint`, `meta.cls`, `accent ?? …`).
          const yields = (a: ts.Node): string[] | null => {
            if (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a)) return [a.text];
            if (ts.isBinaryExpression(a) && a.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return yields(a.right);
            if (ts.isConditionalExpression(a)) { const x = yields(a.whenTrue), y = yields(a.whenFalse); return x && y ? [...x, ...y] : null; }
            if (ts.isParenthesizedExpression(a)) return yields(a.expression);
            return null;
          };
          const others = n.arguments.filter((a) => {
            if (ts.isStringLiteral(a) || (ts.isIdentifier(a) && a.text === "className")) return false;
            const ys = yields(a);
            return ys === null || ys.some((s) => tokens(s).some((x) => TINT.test(x)));
          });
          const box = lits.some((x) => BOX.test(x)) && lits.some((x) => CENTRE.test(x));
          const avatar = lits.some((x) => /^font-(?:semibold|bold)$/.test(x));
          if (box && !avatar && others.length) bad.push(`${f}: ${n.getText(sf).slice(0, 110)}`);
        }
        ts.forEachChild(n, walk);
      };
      walk(sf);
    }
    expect(bad).toEqual([]);
  });

  it("no gradient fills in admin chrome", () => {
    expect(tokenOffenders((t) => /^bg-(?:gradient-to|linear|radial|conic)-?/.test(t) || /^bg-\[(?:linear|radial|conic)-gradient/.test(t))).toEqual([]);
  });

  it("KpiTile renders no icon (label, value, one comparison)", () => {
    const tile = textWithoutComments(RAW.get("packages/ui/src/components/admin/kpi-tile.tsx") ?? "");
    expect(tile).toMatch(/export function KpiTile/);
    const body = tile.slice(tile.indexOf("export function KpiTile"));
    expect(body).not.toMatch(/<\s*(?:Icon|svg|[A-Z]\w*Icon)\b/);
    expect(body).not.toMatch(/\bicon\s*:\s*Icon\b/);
  });

  it("shared control heights match the contract (button 32/36/40, input 36)", () => {
    const button = textWithoutComments(RAW.get("packages/ui/src/components/ui/button.tsx") ?? "");
    expect(button).toMatch(/size\s*:\s*\{\s*default\s*:\s*"h-9\b/);
    expect(button).toMatch(/\bsm\s*:\s*"h-8\b/);
    expect(button).toMatch(/\blg\s*:\s*"h-10\b/);
    // No control below 32px: neither h-6/h-7 nor size-6/size-7 on the button itself (svg sizes are
    // `[&_svg…]:size-*` and stripped as variants by tokens()).
    const btnTokens = stringsOf("button.tsx", RAW.get("packages/ui/src/components/ui/button.tsx") ?? "").flatMap((s) => s.split(/\s+/));
    expect(btnTokens.filter((t) => /^(?:h|size)-(?:[1-7]|[1-7]\.5)$/.test(t))).toEqual([]);
    expect(textWithoutComments(RAW.get("packages/ui/src/components/ui/input.tsx") ?? "")).toMatch(/\bh-9\b/);
  });

  it("every native <select> is 16px below md (iOS zooms under 16px): text-base, never an unprefixed text-xs/sm", () => {
    // AST, not regex: an arrow handler before className (`onChange={(e) => …}`) ended the first
    // version's `[^>]*` early and skipped the element (Gemini review 2026-12-08).
    const bad: string[] = [];
    for (const [f, src] of RAW) {
      if (!f.endsWith(".tsx")) continue;
      const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const consts = new Map<string, string>();
      const collect = (n: ts.Node) => {
        if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && (ts.isStringLiteral(n.initializer) || ts.isNoSubstitutionTemplateLiteral(n.initializer))) consts.set(n.name.text, n.initializer.text);
        ts.forEachChild(n, collect);
      };
      collect(sf);
      const classOf = (e: ts.Expression | undefined): string | null => {
        if (!e) return null;
        if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text;
        if (ts.isIdentifier(e)) return consts.get(e.text) ?? null;
        if (ts.isBinaryExpression(e)) return [classOf(e.left), classOf(e.right)].filter(Boolean).join(" ") || null;
        if (ts.isCallExpression(e)) return e.arguments.map((a) => classOf(a)).filter(Boolean).join(" ") || null;
        if (ts.isTemplateExpression(e)) return [e.head.text, ...e.templateSpans.map((s) => s.literal.text)].join(" ");
        return null;
      };
      const walk = (n: ts.Node) => {
        if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && n.tagName.getText(sf) === "select") {
          const attr = n.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(sf) === "className") as ts.JsxAttribute | undefined;
          const init = attr?.initializer;
          const cls = !init ? "" : ts.isStringLiteral(init) ? init.text : ts.isJsxExpression(init) ? classOf(init.expression) ?? "<unresolved>" : "";
          const t = cls.split(/\s+/);
          if (!t.includes("text-base") || t.some((x) => x === "text-sm" || x === "text-xs")) bad.push(`${f}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1} ${cls.slice(0, 80)}`);
        }
        ts.forEachChild(n, walk);
      };
      walk(sf);
    }
    expect(bad).toEqual([]);
  });
});
