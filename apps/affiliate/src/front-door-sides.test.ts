// One rule across the three front doors (Seller, Affiliate, Akun): sign-IN puts the form on the RIGHT,
// sign-UP on the LEFT, so two doors never read as one page (owner request 2026-12-18). The Seller side
// is guarded by apps/admin/lib/front-door-sides.test.ts; this covers Affiliate + Akun.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { codeOnly } from "../../../test/source-code";

const read = (p: string) => readFileSync(join(__dirname, "..", "..", p), "utf8");
const side = (src: string) => /side\s*=\s*"(left|right)"/.exec(codeOnly(src))?.[1];

describe("front door sides", () => {
  it("affiliate: sign-in and password pages on the right, sign-up on the left", () => {
    for (const f of ["masuk", "lupa-sandi", "atur-sandi"]) expect(side(read(`affiliate/src/pages/${f}.astro`)), f).toBe("right");
    expect(side(read("affiliate/src/pages/daftar.astro"))).toBe("left");
  });

  it("akun: the sign-in frame defaults to the right", () => {
    expect(codeOnly(read("account/src/components/AuthFrame.astro"))).toMatch(/side\s*=\s*"right"/);
  });

  it("the affiliate pages that use the frame no longer double-wrap the form in a Card", () => {
    for (const f of ["masuk", "daftar", "lupa-sandi", "atur-sandi"]) {
      expect(codeOnly(read(`affiliate/src/pages/${f}.astro`)), f).not.toMatch(/<\s*Card\b/);
    }
  });
});
