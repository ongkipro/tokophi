// A scroll()/view() timeline must reach the browser as animation LONGHANDS.
//
// The production CSS minifier merges `animation: x linear both` + `animation-timeline: ...` into one
// `animation: ... scroll(root)` shorthand. Chrome 159 rejects a timeline inside the shorthand, so the
// whole animation is dropped: the header stayed solid on top of the blueprint sheet and the settle
// effect never ran, while the dev server (no minify) looked right. The minifier only merges when every
// longhand is present, so these blocks set a partial longhand set and never the `animation:` shorthand.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "styles", "global.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

// innermost declaration blocks (no nested braces) that mention a timeline
const blocks = [...css.matchAll(/\{([^{}]*animation-timeline[^{}]*)\}/g)].map((m) => m[1]);

describe("scroll-driven animations survive CSS minification", () => {
  it("finds the timeline blocks (the guard is not vacuous)", () => {
    expect(blocks.length).toBeGreaterThanOrEqual(2);
  });

  it("no timeline block uses the animation shorthand", () => {
    for (const b of blocks) expect(b).not.toMatch(/(^|[;\s])animation\s*:/);
  });

  it("no timeline block sets every longhand (that is what triggers the merge)", () => {
    for (const b of blocks) expect(b).not.toMatch(/animation-delay|animation-iteration-count|animation-direction|animation-play-state/);
  });
});
