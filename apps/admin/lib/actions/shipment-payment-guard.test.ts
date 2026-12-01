import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import postgres, { type Sql } from "postgres";

// 🔴 TWO UNALIASED `exists (…)` EXPRESSIONS IN ONE SELECT ARE ONE COLUMN.
//
// Postgres names an unaliased `exists (…)` **`exists`**, so a target list holding two of them comes
// back with a single `exists` column and the second value is gone. Pinned on `mengantar-shipping.ts`
// (the sole shipment booking module since SOM-9).
//
// Read as TEXT, not code (`test/source-code.ts` rule): the evidence lives INSIDE a SQL template
// literal, and `codeOnly` inerts string contents — it would erase the very thing being checked.

const SRC = readFileSync(new URL("../mengantar-shipping.ts", import.meta.url), "utf8");

function existsFields(src: string): { after: string }[] {
  const out: { after: string }[] = [];
  const opener = /sql<[^>]*>`\s*exists\s*\(/g;
  for (let m = opener.exec(src); m; m = opener.exec(src)) {
    const close = src.indexOf("`", m.index + m[0].length);
    if (close === -1) continue;
    out.push({ after: src.slice(close + 1, close + 40) });
  }
  return out;
}

describe("no two SQL expressions in one select can share a column name", () => {
  it("Postgres really does collapse two unaliased exists() into one column", async () => {
    const URL_ = process.env.TEST_DATABASE_URL;
    if (!URL_) return;
    let client: Sql | undefined;
    try {
      client = postgres(URL_, { max: 1 });
      const rows = await client`
        select exists (select 1 from (values (1)) v(x) where false),
               exists (select 1 from (values (1)) v(x) where true)`;
      expect(Object.keys(rows[0])).toEqual(["exists"]);
    } finally {
      await client?.end();
    }
  });

  it("every exists() field in mengantar-shipping.ts is aliased", () => {
    const fields = existsFields(SRC);
    expect(fields.length, "the guarded expressions have moved or been renamed").toBeGreaterThanOrEqual(2);
    const unaliased = fields.filter((f) => !f.after.trimStart().startsWith(".as("));
    expect(unaliased, `${unaliased.length} exists() field(s) without .as()`).toEqual([]);
  });

  // Proves the predicate can fire — the shipped shape put back.
  it("goes red on an exists() field with no alias", () => {
    const reverted = SRC.replace('`.as("has_successful_payment")', "`");
    expect(existsFields(reverted).some((f) => !f.after.trimStart().startsWith(".as("))).toBe(true);
  });
});
