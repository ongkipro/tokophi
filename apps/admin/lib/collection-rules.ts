// Kategori otomatis: the ONE definition of "does this product match the category's conditions".
// Pure on purpose. The editor runs it in the browser for the live preview and the server runs it
// again when it writes `collection_products` (lib/auto-collections.ts), so the list a seller sees
// before saving is the list that gets saved.

import { parseWholeNumber } from "./product-import";

export type RuleCondition = { field: string; operator: string; value: string };

/** What a condition can read off a product. `price` is the LOWEST variant price, the same number
 *  the Produk list shows. */
export type RuleFacts = { title: string; type: string; category: string; price: number };

// `tag` and `stock` exist in the `condition_field` enum but are not evaluated:
//   tag   - products have no tag column, so nothing could ever match;
//   stock - it moves on every order, and no order path re-evaluates categories.
// lazy: stock rules need a re-evaluation hook in the order and inventory writes; add both together.
const TEXT_FIELDS = ["title", "type", "category"] as const;
const TEXT_OPS = ["eq", "neq", "contains"] as const;
const NUMBER_FIELDS = ["price"] as const;
const NUMBER_OPS = ["eq", "neq", "gt", "lt"] as const;

export const RULE_FIELDS: readonly string[] = [...TEXT_FIELDS, ...NUMBER_FIELDS];

const isNumberField = (field: string) => (NUMBER_FIELDS as readonly string[]).includes(field);

/** Operators a field accepts. Empty for a field that is not evaluated. */
export function ruleOperators(field: string): readonly string[] {
  if (isNumberField(field)) return NUMBER_OPS;
  return (TEXT_FIELDS as readonly string[]).includes(field) ? TEXT_OPS : [];
}

/** Why a condition cannot be used, as a sentence for the seller; null when it can. */
export function ruleProblem(c: RuleCondition): string | null {
  const ops = ruleOperators(c.field);
  if (!ops.length) return "Kolom ini belum bisa dipakai untuk kategori otomatis, jadi baris ini diabaikan.";
  if (!c.value.trim()) return "Isi nilainya.";
  if (!ops.includes(c.operator)) {
    return isNumberField(c.field)
      ? "Harga hanya bisa dibandingkan dengan sama dengan, tidak sama dengan, lebih dari, atau kurang dari."
      : "Teks hanya bisa dibandingkan dengan sama dengan, tidak sama dengan, atau mengandung.";
  }
  if (isNumberField(c.field) && parseWholeNumber(c.value) === null) return "Isi harga dengan angka bulat, misalnya 150000.";
  return null;
}

/** The conditions that can be evaluated, values trimmed. */
export function usableRules(conditions: readonly RuleCondition[]): RuleCondition[] {
  return conditions.filter((c) => ruleProblem(c) === null).map((c) => ({ ...c, value: c.value.trim() }));
}

const fold = (s: string) => s.trim().toLowerCase();

function matchesOne(facts: RuleFacts, c: RuleCondition): boolean {
  if (isNumberField(c.field)) {
    const want = parseWholeNumber(c.value);
    if (want === null) return false;
    const have = facts.price;
    if (c.operator === "eq") return have === want;
    if (c.operator === "neq") return have !== want;
    if (c.operator === "gt") return have > want;
    return c.operator === "lt" && have < want;
  }
  const have = fold(c.field === "title" ? facts.title : c.field === "type" ? facts.type : facts.category);
  const want = fold(c.value);
  if (c.operator === "eq") return have === want;
  if (c.operator === "neq") return have !== want;
  return c.operator === "contains" && have.includes(want);
}

/**
 * Whether a product belongs. Pass USABLE rules (`usableRules`). No rules means no product: an
 * empty rule set must never read as "everything matches".
 */
export function matchesRules(facts: RuleFacts, rules: readonly RuleCondition[], match: "all" | "any"): boolean {
  if (!rules.length) return false;
  return match === "any" ? rules.some((c) => matchesOne(facts, c)) : rules.every((c) => matchesOne(facts, c));
}
