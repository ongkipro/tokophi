import { describe, expect, it } from "vitest";
import { SOURCE_SCAN_TIMEOUT_MS, isTestFile, textOfFile, trackedSources } from "../../../test/source-code";

// 🔴 INTERNAL NOTES (0142) ARE FILTERED BY CODE, NOT BY RLS — so a new Seller-side read of
// `support_messages` that forgets the filter leaks a platform note with every test still green.
// Two claims, about raw SQL and query builder text, so this reads text WITHOUT COMMENTS (strings kept;
// the lexer re-spaces tokens, so every pattern is whitespace-tolerant):
//  1. Outside the platform (super-admin) and the schema/migrations, only the two support modules touch
//     the table. A new reader must be added here on purpose, after it filters `internal`.
//  2. Inside the Seller data module, every read of the table carries the filter.
// Behaviour is proven in `lib/data/support-internal.test.ts`; this catches the NEXT reader.
const TABLE = /\bsupportMessages\b|\bsupport_messages\b/;
const PLATFORM_OR_SCHEMA = (rel: string) =>
  rel.startsWith("apps/super-admin/") || rel.startsWith("packages/db/") || rel.endsWith(".sql");
const ALLOWED = new Set(["apps/admin/lib/data/support.ts", "apps/admin/lib/actions/support.ts"]);

/** Claim 2 over one file's text: returns the reads that lack the internal filter. */
function unfilteredReads(text: string): string[] {
  const bad: string[] = [];
  // Query builder: `.from(schema.supportMessages)` up to the end of that statement.
  for (const m of text.matchAll(/\.\s*from\s*\(\s*schema\s*\.\s*supportMessages\s*\)[\s\S]*?;/g)) {
    if (!/SELLER_VISIBLE/.test(m[0])) bad.push(m[0].slice(0, 80));
  }
  // Raw SQL: `from support_messages <alias>` up to the end of that template literal.
  for (const m of text.matchAll(/from\s+support_messages\b[\s\S]*?`/g)) {
    if (!/\binternal\s*=\s*false\b/.test(m[0])) bad.push(m[0].slice(0, 80));
  }
  return bad;
}

describe("support_messages: every Seller-side read filters internal notes", () => {
  it("only the two support modules touch the table outside the platform and the schema", { timeout: SOURCE_SCAN_TIMEOUT_MS }, () => {
    const files = trackedSources().filter((rel) => !isTestFile(rel) && !PLATFORM_OR_SCHEMA(rel));
    expect(files.length).toBeGreaterThan(300); // a scan that matches nothing is green forever
    const touching = files.filter((rel) => TABLE.test(textOfFile(rel)));
    expect(touching.filter((rel) => !ALLOWED.has(rel))).toEqual([]);
  });

  it("every read in the Seller data module carries the filter", () => {
    const text = textOfFile("apps/admin/lib/data/support.ts");
    expect(text).toMatch(/\.\s*from\s*\(\s*schema\s*\.\s*supportMessages\s*\)/); // it does read the table
    expect(unfilteredReads(text)).toEqual([]);
  });

  it("the check goes red on a read without the filter (mutation proof)", () => {
    const text = textOfFile("apps/admin/lib/data/support.ts");
    const dropBuilder = text.replace(/and\s*\(\s*(eq\s*\(\s*schema\s*\.\s*supportMessages\s*\.\s*ticketId\s*,\s*id\s*\))\s*,\s*SELLER_VISIBLE\s*\)/, "$1");
    expect(dropBuilder).not.toBe(text);
    expect(unfilteredReads(dropBuilder).length).toBeGreaterThan(0);
    const dropRaw = text.replace("and m.internal = false", "");
    expect(dropRaw).not.toBe(text);
    expect(unfilteredReads(dropRaw).length).toBeGreaterThan(0);
  });
});
