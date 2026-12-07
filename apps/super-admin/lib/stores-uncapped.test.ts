import { describe, expect, it } from "vitest";
import { textOfFile } from "../../../test/source-code";

// O-16 (2026-12-07): `getStores()` fed /toko, the Dashboard, Analitik and the risk worklist with a silent
// `limit 50` — every one of them would have missed store 51 without saying so. Reads text WITHOUT comments (not codeOnly): the LIMIT lived inside the SQL template string.
describe("getStores() returns every store", () => {
  it("the stores query carries no LIMIT/OFFSET and the function takes no limit", () => {
    const text = textOfFile("apps/super-admin/lib/data.ts");
    const start = text.search(/export\s+async\s+function\s+getStores\s*\(/);
    const end = start + text.slice(start).search(/export\s+async\s+function\s+getStoreById\s*\(/);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const fn = text.slice(start, end);
    expect(fn).not.toMatch(/\blimit\b/i);
    expect(fn).not.toMatch(/\boffset\b/i);
  });
});
