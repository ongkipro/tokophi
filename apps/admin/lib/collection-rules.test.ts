import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { codeOnly } from "../../../test/source-code";
import { matchesRules, ruleOperators, ruleProblem, usableRules, RULE_FIELDS, type RuleFacts } from "./collection-rules";

const kemeja: RuleFacts = { title: "Kemeja Batik Parang", type: "Atasan", category: "Kemeja", price: 185000 };
const rule = (field: string, operator: string, value: string) => ({ field, operator, value });

describe("matchesRules", () => {
  it("compares text without regard to case or surrounding spaces", () => {
    expect(matchesRules(kemeja, [rule("title", "contains", "  BATIK ")], "all")).toBe(true);
    expect(matchesRules(kemeja, [rule("category", "eq", "kemeja")], "all")).toBe(true);
    expect(matchesRules(kemeja, [rule("category", "eq", "kem")], "all")).toBe(false);
    expect(matchesRules(kemeja, [rule("type", "neq", "Bawahan")], "all")).toBe(true);
    expect(matchesRules(kemeja, [rule("type", "neq", "atasan")], "all")).toBe(false);
  });
  it("compares price as a whole number, however the seller wrote it", () => {
    expect(matchesRules(kemeja, [rule("price", "gt", "150.000")], "all")).toBe(true);
    expect(matchesRules(kemeja, [rule("price", "lt", "Rp 185.000")], "all")).toBe(false);
    expect(matchesRules(kemeja, [rule("price", "eq", "185000")], "all")).toBe(true);
    expect(matchesRules(kemeja, [rule("price", "neq", "185000")], "all")).toBe(false);
  });
  it("requires every rule for 'all' and one rule for 'any'", () => {
    const rules = [rule("category", "eq", "Kemeja"), rule("price", "lt", "100000")];
    expect(matchesRules(kemeja, rules, "all")).toBe(false);
    expect(matchesRules(kemeja, rules, "any")).toBe(true);
  });
  it("matches nothing when there are no rules", () => {
    expect(matchesRules(kemeja, [], "all")).toBe(false);
    expect(matchesRules(kemeja, [], "any")).toBe(false);
  });
});

describe("ruleProblem and usableRules", () => {
  it("refuses fields nothing can evaluate", () => {
    expect(RULE_FIELDS).toEqual(["title", "type", "category", "price"]);
    for (const field of ["tag", "stock", "vendor", ""]) {
      expect(ruleOperators(field), field).toEqual([]);
      expect(ruleProblem(rule(field, "eq", "x")), field).toMatch(/belum bisa dipakai/);
    }
  });
  it("refuses an operator that does not fit the field, a blank value, and a price that is not a whole number", () => {
    expect(ruleProblem(rule("title", "gt", "a"))).toMatch(/Teks hanya bisa/);
    expect(ruleProblem(rule("price", "contains", "1"))).toMatch(/Harga hanya bisa/);
    expect(ruleProblem(rule("title", "eq", "   "))).toMatch(/Isi nilainya/);
    for (const bad of ["murah", "150,000", "1.5", "-1"]) expect(ruleProblem(rule("price", "gt", bad)), bad).toMatch(/angka bulat/);
    expect(ruleProblem(rule("price", "gt", "150.000"))).toBeNull();
  });
  it("keeps only usable rules and trims their values", () => {
    expect(usableRules([rule("tag", "eq", "promo"), rule("title", "contains", " batik "), rule("price", "gt", "abc")])).toEqual([rule("title", "contains", "batik")]);
  });
});

// Source guards. codeOnly: these are claims about calls, not about strings.
describe("who re-evaluates Kategori otomatis", () => {
  const body = (file: string, name: string) => {
    const src = codeOnly(readFileSync(join(__dirname, file), "utf8"));
    const start = src.search(new RegExp(`async\\s+function\\s+${name}\\s*\\(`));
    expect(start, `${name} in ${file}`).toBeGreaterThan(-1);
    // codeOnly returns one line, so a function ends where the next `async function` begins.
    const next = src.slice(start + 5).search(/async\s+function\s/);
    return next === -1 ? src.slice(start) : src.slice(start, start + 5 + next);
  };
  it.each(["createProduct", "importProducts", "updateProduct", "deleteProduct", "duplicateProduct", "bulkSetProductStatus", "bulkDeleteProducts"])(
    "%s re-evaluates after writing a product",
    (name) => expect(body("actions/products.ts", name)).toMatch(/syncAutoCollections\s*\(\s*db\s*,\s*sid\s*\)/),
  );
  it("a category save evaluates that category, and only stores rules the evaluator can run", () => {
    const sync = body("actions/collections.ts", "syncChildren");
    expect(sync).toMatch(/syncAutoCollections\s*\(\s*db\s*,\s*storeId\s*,\s*collectionId\s*\)/);
    expect(sync).toMatch(/usableRules\s*\(/);
  });
  it("the evaluator leaves a category with no usable rule alone", () => {
    const src = codeOnly(readFileSync(join(__dirname, "auto-collections.ts"), "utf8"));
    expect(src).toMatch(/\.\s*filter\s*\(\s*\(\s*c\s*\)\s*=>\s*c\s*\.\s*rules\s*\.\s*length\s*>\s*0\s*\)/);
    expect(src).toMatch(/if\s*\(\s*!\s*ruled\s*\.\s*length\s*\)\s*return/);
  });
  it("the evaluator serialises per store before it reads the members it will rewrite", () => {
    const src = codeOnly(readFileSync(join(__dirname, "auto-collections.ts"), "utf8"));
    const lock = src.indexOf("pg_advisory_xact_lock");
    expect(lock).toBeGreaterThan(-1);
    expect(lock).toBeLessThan(src.search(/\.\s*from\s*\(\s*schema\s*\.\s*collectionProducts\s*\)/));
    expect(lock).toBeLessThan(src.search(/\.\s*from\s*\(\s*schema\s*\.\s*products\s*\)/));
  });
});
