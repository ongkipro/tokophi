import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { codeOnly } from "../../../test/source-code";

// ADR 0023 / MGO-1 — Super Admin → Pengaturan → Kurir layout guard.
//
// Mengantar is the provider being configured now, so its fields sit at the top of the Kurir card
// right below the platform switch. Everything KiriminAja-only folds into one closed `<details>`
// legacy panel (collapsed, not deleted — 17 stores and all COD still run on KiriminAja until
// SOM-8/SOM-9), while the `platform_couriers` list stays visible outside the fold because
// `quoteMengantar` filters on `platform_couriers.enabled` and `services[].group`.
//
// Source guard using `codeOnly` (specs/docs/rules/testing-guards.md): comments are stripped and
// string contents are made inert except `[A-Za-z0-9_.@/-]`, so markup-like prose cannot fool it.

const SCREEN_PATH = new URL("../app/(platform)/pengaturan/pengaturan-client.tsx", import.meta.url);

/** Returns every layout contract violation found in the `section === "kurir"` block of `src`. */
export function kurirLayoutViolations(src: string): string[] {
  const code = codeOnly(src);
  const errs: string[] = [];

  const kurirStart = code.search(/section\s*===\s*"kurir"/);
  if (kurirStart < 0) return ['missing `section === "kurir"` block'];
  const nextSection = code.slice(kurirStart + 1).search(/section\s*===\s*"keuangan"/);
  const kurir = nextSection > 0 ? code.slice(kurirStart, kurirStart + 1 + nextSection) : code.slice(kurirStart);

  const switchIdx = kurir.search(/<\s*ShippingProviderSwitch\b/);
  const mgIdx = kurir.search(/<\s*MengantarKeys\b/);
  const detailsOpenRe = /<\s*details\b[^>]*\bdata\s*-\s*legacy\s*-\s*provider\s*=\s*"kiriminaja"[^>]*>/;
  const detailsOpenMatch = detailsOpenRe.exec(kurir);

  if (switchIdx < 0) errs.push("missing <ShippingProviderSwitch>");
  if (mgIdx < 0) errs.push("missing <MengantarKeys>");
  if (!detailsOpenMatch) {
    errs.push('missing <details data-legacy-provider="kiriminaja">');
    return errs;
  }

  const detailsIdx = detailsOpenMatch.index;
  if (switchIdx >= 0 && mgIdx >= 0 && switchIdx > mgIdx) {
    errs.push("<ShippingProviderSwitch> must appear before <MengantarKeys>");
  }
  if (mgIdx >= 0 && mgIdx > detailsIdx) {
    errs.push('<MengantarKeys> must appear before <details data-legacy-provider="kiriminaja">');
  }

  const openingTag = detailsOpenMatch[0];
  if (/\bopen\b/.test(openingTag)) {
    errs.push('<details data-legacy-provider="kiriminaja"> must be closed by default (no `open` attribute)');
  }

  const afterOpen = kurir.slice(detailsIdx + openingTag.length);
  const closeMatch = /<\s*\/\s*details\s*>/.exec(afterOpen);
  if (!closeMatch) {
    errs.push('missing closing </details> for data-legacy-provider="kiriminaja"');
    return errs;
  }

  const insideDetails = afterOpen.slice(0, closeMatch.index);
  const afterDetails = afterOpen.slice(closeMatch.index + closeMatch[0].length);

  if (!/<\s*KaProbeBadge\b/.test(insideDetails)) errs.push("<KaProbeBadge> must stay inside the legacy <details>");
  if (!/<\s*KaBalanceBadge\b/.test(insideDetails)) errs.push("<KaBalanceBadge> must stay inside the legacy <details>");
  if (!/<\s*KiriminajaKeys\b/.test(insideDetails)) errs.push("<KiriminajaKeys> must stay inside the legacy <details>");
  if (!/\bsyncRoster\b/.test(insideDetails)) errs.push("syncRoster button must stay inside the legacy <details>");

  if (!/\bcouriers\s*\.\s*map\b/.test(afterDetails)) {
    errs.push("couriers.map must stay visible outside (after) </details>");
  }
  if (!/\bsaveCouriersFn\b/.test(afterDetails)) {
    errs.push("saveCouriersFn submit button must stay visible outside (after) </details>");
  }

  return errs;
}

describe("Super Admin Pengaturan → Kurir layout (Mengantar first, KiriminAja folded)", () => {
  const raw = readFileSync(SCREEN_PATH, "utf8");

  it("satisfies the layout contract", () => {
    expect(kurirLayoutViolations(raw)).toEqual([]);
  });

  // Mutation proofs: every guard must be seen red on a mutated copy before trusting it green.
  it("goes red if <MengantarKeys> is moved after the legacy <details>", () => {
    const mgLine = raw.match(/<MengantarKeys[^\n]*\/>/)?.[0];
    expect(mgLine).toBeTruthy();
    const withoutMg = raw.replace(mgLine!, "");
    const mutated = withoutMg.replace("</details>", `</details>\n${mgLine!}`);
    expect(kurirLayoutViolations(mutated).some((e) => e.includes("<MengantarKeys> must appear before"))).toBe(true);
  });

  it("goes red if the legacy <details> is opened by default", () => {
    const mutated = raw.replace('data-legacy-provider="kiriminaja">', 'data-legacy-provider="kiriminaja" open>');
    expect(mutated).not.toBe(raw);
    expect(kurirLayoutViolations(mutated).some((e) => e.includes("closed by default"))).toBe(true);
  });

  it("goes red if couriers.map is folded inside <details>", () => {
    const idx = raw.indexOf("{couriers.map((c, i) => (");
    const detailsClose = raw.indexOf("</details>");
    expect(idx).toBeGreaterThan(detailsClose);
    // Move `</details>` below `couriers.map` so the courier list lands inside the fold.
    const mutated = raw.replace("</details>", "") .replace("onClick={saveCouriersFn}", "onClick={saveCouriersFn} /* */ </details>");
    expect(kurirLayoutViolations(mutated).some((e) => e.includes("couriers.map must stay visible outside"))).toBe(true);
  });
});
