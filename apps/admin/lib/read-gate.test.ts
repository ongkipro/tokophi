import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { textWithoutComments } from "../../../test/source-code";
import { ROLE_CAPS, type Role } from "./rbac-policy";

// Pages that show buyers or money must refuse the ROLE before they query (SEC-1222). Until 2026-12-22 every one of
// them asked only for a session, so a warehouse login could open the finance report and every buyer's address.
// Derived from the routes on disk: a new page under these folders is red until it is gated or named OPEN.
const ROOT = join(__dirname, "../app/(admin)");
const AREAS: Record<string, string> = { pesanan: "orders:read", keuangan: "finance:read", pelanggan: "customers:read", crm: "customers:read" };
const OPEN = new Set(["pelanggan/ulasan"]); // reviews are public on the storefront; every role moderates or reads them

const pages = Object.keys(AREAS).flatMap((area) =>
  (readdirSync(join(ROOT, area), { recursive: true }) as string[])
    .filter((f) => /(^|\/)page\.tsx$/.test(f))
    .map((f) => ({ area, route: relative(ROOT, join(ROOT, area, f)).replace(/\/?page\.tsx$/, "") })),
);

/** The first `await` of the default export is `readGate("<cap>")`, and its answer is returned. */
function gated(src: string, cap: string): boolean {
  const body = src.slice(src.indexOf("export default"));
  const first = body.slice(body.search(/\bawait\b/));
  return new RegExp(`^await\\s+readGate\\s*\\(\\s*"${cap}"\\s*\\)\\s*;\\s*if\\s*\\(\\s*denied\\s*\\)\\s*return\\s+denied`).test(first);
}
const read = (route: string) => textWithoutComments(readFileSync(join(ROOT, route, "page.tsx"), "utf8"));

describe("role gate on buyer and money pages", () => {
  it("scans real pages", () => expect(pages.length).toBeGreaterThan(14));
  it.each(pages.filter((p) => !OPEN.has(p.route)).map((p) => [p.route, AREAS[p.area]]))("/%s asks for %s first", (route, cap) => {
    expect(gated(read(route), cap)).toBe(true);
  });
  it("goes red when the gate is removed or moved behind a query", () => {
    const src = read("keuangan");
    expect(gated(src.replace(/const\s+denied[^;]*;\s*if[^;]*;/, ""), "finance:read")).toBe(false);
    expect(gated(src.replace("const denied", "const x = await getFinanceSummary(30); const denied"), "finance:read")).toBe(false);
  });
  it("the CSV export refuses the role before it reads", () => {
    const src = textWithoutComments(readFileSync(join(ROOT, "keuangan/laporan/export/route.ts"), "utf8"));
    const refusal = src.search(/if\s*\(\s*!\s*\(\s*await\s+mayRead\s*\(\s*"finance:read"\s*\)\s*\)\s*\)\s*return\b/);
    expect(refusal).toBeGreaterThan(0);
    expect(refusal).toBeLessThan(src.search(/await\s+getFinanceReportAll\s*\(/));
  });
  it("the printable commission invoice refuses the role before it reads", () => {
    const src = textWithoutComments(readFileSync(join(ROOT, "../invoice-komisi/[id]/page.tsx"), "utf8"));
    const refusal = src.search(/if\s*\(\s*!\s*\(\s*await\s+mayRead\s*\(\s*"finance:read"\s*\)\s*\)\s*\)\s*return\b/);
    expect(refusal).toBeGreaterThan(0);
    expect(refusal).toBeLessThan(src.search(/await\s+getAffiliateInvoice\s*\(/));
  });
  it("who may read what", () => {
    const who = (cap: string) => (Object.keys(ROLE_CAPS) as Role[]).filter((r) => (ROLE_CAPS[r] as readonly string[]).includes(cap));
    expect(who("finance:read")).toEqual(["owner", "admin"]);
    expect(who("orders:read")).toEqual(["owner", "admin", "staff", "cs"]);
    expect(who("customers:read")).toEqual(["owner", "admin", "staff", "cs"]);
  });
});
