import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SOURCE_SCAN_TIMEOUT_MS, codeOfFile, isTestFile, textWithoutComments, trackedSources } from "../../../test/source-code";

// SOM-9 (ADR 0023) — Complete KiriminAja runtime removal guard.
//
// TokoΦ ships exclusively through Mengantar Partner Business API. Static area reference tables
// (`kiriminaja_areas`, `kelurahan`) and historic order columns (`orders.ka_order_id`,
// `orders.shipping_provider`) stay intact in Postgres so 7,030 Indonesian district IDs and
// pre-cutover order histories keep working read-only.
//
// What MUST NEVER return in runtime code under `apps/` or `packages/`:
//   1. Imports of retired KiriminAja runtime modules (`@tokophi/lib/kiriminaja`,
//      `@tokophi/lib/kiriminaja-tracking`, `@/lib/ka-tracking`, `@/lib/ka-probe`);
//   2. Reads of retired KiriminAja env vars (`process.env.KIRIMINAJA_*`,
//      `process.env.SHIPPING_PROVIDER`);
//   3. Outbound KiriminAja API hosts (`kiriminaja.com`) in non-comment code/string literals.
//
// Offline reference builder `packages/db/scripts/build-ka-kelurahan-ids.mjs` is the sole explicit
// exception (one-off CLI script used to build the static kelurahan CSV; never imported at runtime).

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const readFileText = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const EXEMPT = new Set(["packages/db/scripts/build-ka-kelurahan-ids.mjs"]);

const RETIRED_IMPORT = /(?:@tokophi\/lib\/kiriminaja(?:-tracking)?|@\/lib\/ka-(?:tracking|probe)|\bfrom\s+["'][^"']*\/(?:kiriminaja|ka-tracking|ka-probe)["'])/;
const RETIRED_ENV = /\bprocess\s*\.\s*env\s*\.\s*(?:KIRIMINAJA_[A-Z0-9_]+|SHIPPING_PROVIDER)\b/;
const RETIRED_HOST = /kiriminaja\.com/i;

export function scanKiriminajaRuntime(code: string, textNoComments: string): string[] {
  const hits: string[] = [];
  if (RETIRED_IMPORT.test(textNoComments)) hits.push("retired KiriminAja module import");
  if (RETIRED_ENV.test(code)) hits.push("retired KIRIMINAJA_* / SHIPPING_PROVIDER env read");
  if (RETIRED_HOST.test(textNoComments)) hits.push("retired kiriminaja.com URL");
  return hits;
}

describe("SOM-9 guard — zero KiriminAja runtime code in apps/ and packages/", () => {
  const files = trackedSources().filter(
    (rel) =>
      (rel.startsWith("apps/") || rel.startsWith("packages/")) &&
      /\.(?:ts|tsx|astro|mjs)$/.test(rel) &&
      !isTestFile(rel) &&
      !EXEMPT.has(rel),
  );

  it("scans the real repo tree (never an empty/hardcoded list)", () => {
    expect(files.length).toBeGreaterThan(200);
    expect(files).toContain("apps/admin/lib/shipping-quote.ts");
    expect(files).toContain("apps/admin/lib/actions/shipping.ts");
    expect(files).toContain("packages/lib/src/provider-config.ts");
  });

  it(
    "finds zero KiriminAja runtime imports, env reads, or API hosts anywhere in apps/ and packages/",
    () => {
      const violations: string[] = [];
      for (const rel of files) {
        const hits = scanKiriminajaRuntime(codeOfFile(rel), textWithoutComments(readFileText(rel)));
        for (const h of hits) violations.push(`${rel}: ${h}`);
      }
      expect(violations).toEqual([]);
    },
    SOURCE_SCAN_TIMEOUT_MS,
  );

  // Mutation self-check: prove each rule goes RED against a mutated runtime snippet.
  it("mutation proof: catches re-introduced KiriminAja import, env read, and API host", () => {
    const imp = 'import { kaTrack } from "@tokophi/lib/kiriminaja";';
    expect(scanKiriminajaRuntime(imp, imp)).toContain("retired KiriminAja module import");

    const env = "const k = process.env.KIRIMINAJA_API_KEY;";
    expect(scanKiriminajaRuntime(env, env)).toContain("retired KIRIMINAJA_* / SHIPPING_PROVIDER env read");

    const sw = "const s = process.env.SHIPPING_PROVIDER;";
    expect(scanKiriminajaRuntime(sw, sw)).toContain("retired KIRIMINAJA_* / SHIPPING_PROVIDER env read");

    const host = 'const url = "https://tdev.kiriminaja.com/api/mitra/v6.1";';
    expect(scanKiriminajaRuntime("", host)).toContain("retired kiriminaja.com URL");
  });
});
