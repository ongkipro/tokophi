import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// UI-UNIFY phase 2 (2026-11-30). The status tones are a CONTRAST contract, not a palette preference:
// a 12 px badge (`text-<tone>` on `bg-<tone>/10`, `/20` in dark) must stay readable. This reads the
// tokens out of the shared stylesheet and computes WCAG 2.x contrast the way a browser paints it
// (OKLCH → sRGB, alpha compositing in gamma-encoded sRGB), so editing a token's lightness here fails
// the suite instead of quietly shipping a 2.9:1 badge again (the Super Admin amber recipe measured that).

const CSS = readFileSync(join(__dirname, "styles", "globals.css"), "utf8");

/** `--name: oklch(L C h)` inside the given block (`:root {` or `.dark {`). */
function token(block: ":root" | ".dark", name: string): [number, number, number] {
  const start = CSS.indexOf(`\n${block} {`);
  expect(start, `${block} block`).toBeGreaterThanOrEqual(0);
  const body = CSS.slice(start, CSS.indexOf("\n}", start));
  const m = body.match(new RegExp(`--${name}:\\s*oklch\\(([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)\\)`));
  expect(m, `--${name} in ${block}`).not.toBeNull();
  return [Number(m![1]), Number(m![2]), Number(m![3])];
}

function oklchToLinearSrgb([L, C, h]: [number, number, number]): number[] {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((x) => Math.min(1, Math.max(0, x)));
}
const encode = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const decode = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
const luminance = (lin: number[]) => 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
const over = (fg: number[], bg: number[], alpha: number) =>
  fg.map((f, i) => decode(alpha * encode(f) + (1 - alpha) * encode(bg[i])));
const contrast = (a: number[], b: number[]) => {
  const [x, y] = [luminance(a) + 0.05, luminance(b) + 0.05];
  return Math.max(x, y) / Math.min(x, y);
};

const TONES = ["success", "warning", "info", "destructive"] as const;
const THEMES = [
  { block: ":root" as const, alpha: 0.1, surfaces: ["card", "background"] },
  { block: ".dark" as const, alpha: 0.2, surfaces: ["card", "background"] },
];

describe("status tone badges meet WCAG AA (4.5:1) on their own fill", () => {
  for (const { block, alpha, surfaces } of THEMES) {
    for (const tone of TONES) {
      for (const surface of surfaces) {
        it(`${block} ${tone} on ${surface}`, () => {
          const text = oklchToLinearSrgb(token(block, tone));
          const fill = over(text, oklchToLinearSrgb(token(block, surface)), alpha);
          expect(contrast(text, fill)).toBeGreaterThanOrEqual(4.5);
        });
      }
    }
  }

  it("the calculator reproduces a known failure (Super Admin amber badge, ~2.9:1)", () => {
    // text-amber-600 on bg-amber-500/12 over white — Tailwind v4 palette values.
    const text = oklchToLinearSrgb([0.666, 0.179, 58.318]);
    const fill = over(oklchToLinearSrgb([0.769, 0.188, 70.08]), [1, 1, 1], 0.12);
    const r = contrast(text, fill);
    expect(r).toBeGreaterThan(2.7);
    expect(r).toBeLessThan(3.1);
  });
});

// UI-BOARD (2026-12-19). As SOLID fills (status-cell.tsx, board column headers) the six coloured tones
// carry white text in light and the dark `--background` (oklch 0.145, `dark:text-background`) in dark.
describe("solid status cells meet WCAG AA (4.5:1)", () => {
  const SOLID = ["success", "warning", "info", "destructive", "progress", "done"] as const;
  for (const tone of SOLID) {
    it(`:root white on ${tone}`, () => {
      expect(contrast([1, 1, 1], oklchToLinearSrgb(token(":root", tone)))).toBeGreaterThanOrEqual(4.5);
    });
    it(`.dark near-black on ${tone}`, () => {
      expect(contrast(oklchToLinearSrgb([0.145, 0, 0]), oklchToLinearSrgb(token(".dark", tone)))).toBeGreaterThanOrEqual(4.5);
    });
  }
});

