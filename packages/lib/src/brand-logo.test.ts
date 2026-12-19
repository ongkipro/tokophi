import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LOGO_PHI_PATH, LOGO_TOKO_PATH, LOGO_VIEWBOX } from "./brand-logo";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

describe("the TokoΦ wordmark has one definition", () => {
  it("apps/docs holds an exact copy (it cannot import this package)", () => {
    const docs = read("../../../apps/docs/src/components/Logo.astro");
    expect(docs).toContain(`viewBox="${LOGO_VIEWBOX}"`);
    expect(docs).toContain(`d="${LOGO_TOKO_PATH}"`);
    expect(docs).toContain(`d="${LOGO_PHI_PATH}"`);
  });

  it.each([
    "../../../apps/landing/src/components/Logo.astro",
    "../../../apps/account/src/components/Logo.astro",
    "../../../apps/affiliate/src/components/Logo.astro",
    "../../ui/src/components/ui/brand-wordmark.tsx",
  ])("%s draws from brand-logo, not from its own outlines", (rel) => {
    const src = read(rel);
    expect(src).toContain("@tokophi/lib/brand-logo");
    expect(src).toContain("LOGO_TOKO_PATH");
    expect(src).toContain("LOGO_PHI_PATH");
    // An inline outline would be a long `d="M…"` attribute.
    expect(src).not.toMatch(/\sd="M[^"]{200,}"/);
  });
});
