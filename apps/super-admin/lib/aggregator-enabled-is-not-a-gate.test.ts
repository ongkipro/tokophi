import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { codeOnly } from "../../../test/source-code";

// ⚪ The KiriminAja provider row is gone (SOM-9; table `shipping_aggregator` dropped in 0133).
// What stays pinned: no status light is built off a provider "enabled" record, `getAggregator` stays
// out of `data.ts`, and the ENFORCED active-courier counter stays visible on the Kurir card.

// The courier screen moved to Pengiriman → Kurir & COD (SHIP-CONFIG-1204).
const SCREEN_PATH = new URL("../app/(platform)/pengiriman/kurir-cod.tsx", import.meta.url);
const SCREEN = codeOnly(readFileSync(SCREEN_PATH, "utf8"));
const DATA = codeOnly(readFileSync(new URL("./data.ts", import.meta.url), "utf8"));

const rendersOffTheFlag = (code: string) =>
  /aggregator\s*\??\.\s*(enabled|on)\s*(&&|\?)/.test(code);

describe("no status light is built on shipping_aggregator.enabled", () => {
  it("the settings screen renders nothing off aggregator.enabled", () => {
    expect(rendersOffTheFlag(SCREEN)).toBe(false);
  });

  it("goes red if the badge is put back", () => {
    const anchor = "<MengantarKeys";
    const src = readFileSync(SCREEN_PATH, "utf8");
    expect(src).toContain(anchor);
    const reverted = codeOnly(src.replace(anchor, `{aggregator.enabled && (<Badge>Aktif</Badge>)}${anchor}`));
    expect(rendersOffTheFlag(reverted)).toBe(true);
    expect(rendersOffTheFlag(codeOnly(`{aggregator?.on ? <Badge>Aktif</Badge> : null}`))).toBe(true);
  });

  it("getAggregator is removed from data.ts", () => {
    expect(DATA).not.toMatch(/export\s+async\s+function\s+getAggregator\b/);
  });

  it("the enforced active courier counter stays", () => {
    expect(SCREEN).toMatch(/couriers\s*\.\s*filter\s*\(\s*\(\s*c\s*\)\s*=>\s*c\s*\.\s*on\s*\)\s*\.\s*length/);
  });
});
