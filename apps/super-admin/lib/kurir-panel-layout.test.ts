import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { codeOnly } from "../../../test/source-code";

// SOM-9 (ADR 0023) — Super Admin courier panel layout guard. Since SHIP-CONFIG-1204 the panel lives in
// Pengiriman → "Kurir & COD" (`pengiriman/kurir-cod.tsx`); Pengaturan no longer has a Kurir section.
//
// Mengantar is the sole shipping provider: <MengantarKeys> sits at the top of the Kurir card,
// followed by the platform_couriers list (used by Mengantar quoting/COD toggles) and save button.
// Zero KiriminAja UI controls (KiriminajaKeys, KaProbeBadge, KaBalanceBadge, syncRoster, or
// legacy <details>) remain.

const SCREEN_PATH = new URL("../app/(platform)/pengiriman/kurir-cod.tsx", import.meta.url);

export function kurirLayoutViolations(src: string): string[] {
  const code = codeOnly(src);
  const errs: string[] = [];

  const kurir = code;

  const mgIdx = kurir.search(/<\s*MengantarKeys\b/);
  const couriersIdx = kurir.search(/\bcouriers\s*\.\s*map\b/);
  if (mgIdx < 0) errs.push("missing <MengantarKeys>");
  if (couriersIdx < 0) errs.push("missing couriers.map");
  if (mgIdx >= 0 && couriersIdx >= 0 && mgIdx > couriersIdx) {
    errs.push("<MengantarKeys> must appear before couriers.map");
  }
  if (!/\bsaveCouriers\s*\(/.test(kurir)) {
    errs.push("missing saveCouriers submit");
  }
  if (/<\s*(KiriminajaKeys|KaProbeBadge|KaBalanceBadge|ShippingProviderSwitch)\b/.test(kurir)) {
    errs.push("retired KiriminAja or switch component found in kurir section");
  }
  if (/\b(syncRoster|syncCouriersFromKiriminaja|testKiriminajaConnection)\b/.test(code)) {
    errs.push("retired KiriminAja action handler found in pengaturan-client.tsx");
  }

  return errs;
}

describe("Super Admin Pengiriman → Kurir & COD layout (Mengantar-only, zero KiriminAja controls)", () => {
  const raw = readFileSync(SCREEN_PATH, "utf8");

  it("satisfies the Mengantar-only layout contract", () => {
    expect(kurirLayoutViolations(raw)).toEqual([]);
  });

  // Mutation proofs: every guard must be seen red on a mutated copy before trusting it green.
  it("Pengaturan has no Kurir section and saves no COD from Pembayaran (SHIP-CONFIG-1204)", () => {
    const pengaturan = codeOnly(readFileSync(new URL("../app/(platform)/pengaturan/pengaturan-client.tsx", import.meta.url), "utf8"));
    expect(pengaturan).not.toMatch(/section\s*===\s*"kurir"/);
    expect(pengaturan).not.toMatch(/\bsaveCodAllowed\b/);
    // savePayment must drop the stale "cod" row, or it overwrites the Kurir & COD screen's choice.
    expect(pengaturan).toMatch(/gateways\s*\.\s*filter\s*\(\s*\(\s*g\s*\)\s*=>\s*g\s*\.\s*key\s*!==\s*"cod"\s*\)/);
  });

  it("goes red if a retired KiriminAja component is re-introduced", () => {
    const mutated = raw.replace("<MengantarKeys", "<KiriminajaKeys /><MengantarKeys");
    expect(kurirLayoutViolations(mutated).some((e) => e.includes("retired KiriminAja"))).toBe(true);
  });

  it("goes red if <MengantarKeys> is moved after couriers.map", () => {
    const mgLine = raw.match(/<MengantarKeys[^\n]*\/>/)?.[0];
    expect(mgLine).toBeTruthy();
    const mutated = raw.replace(mgLine!, "").replace("Simpan kurir", `Simpan kurir\n${mgLine!}`);
    expect(kurirLayoutViolations(mutated).some((e) => e.includes("<MengantarKeys> must appear before couriers.map"))).toBe(true);
  });
});
