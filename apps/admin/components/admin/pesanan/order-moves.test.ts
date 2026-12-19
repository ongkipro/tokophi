import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { textWithoutComments } from "../../../../../test/source-code";
import { ORDER_STATUS_KEYS } from "./order-list-types";
import { LEGAL_MOVES, boardMovesFor } from "./order-moves";

/**
 * `textWithoutComments`, not `codeOnly`: the claim is about the VALUES of the `ALLOWED` table, which are
 * string literals, and `codeOnly` blanks every literal. Comments are still stripped, so a transition
 * that is only mentioned in the prose above the table does not count.
 */
export function allowedFromSource(src: string): Record<string, string[]> {
  const body = /const\s+ALLOWED\s*:[^=]*=\s*\{([\s\S]*?)\}\s*;/.exec(textWithoutComments(src))?.[1];
  if (!body) throw new Error("ALLOWED table not found in lib/order-status.ts");
  const out: Record<string, string[]> = {};
  for (const m of body.matchAll(/(\w+)\s*:\s*\[([^\]]*)\]/g)) out[m[1]] = [...m[2].matchAll(/"(\w+)"/g)].map((x) => x[1]);
  return out;
}

const SOURCE = readFileSync(fileURLToPath(new URL("../../../lib/order-status.ts", import.meta.url)), "utf8");

describe("board moves", () => {
  it("LEGAL_MOVES is the state machine's ALLOWED table, entry for entry", () => {
    const allowed = allowedFromSource(SOURCE);
    for (const from of ORDER_STATUS_KEYS) expect([...LEGAL_MOVES[from]].sort(), from).toEqual([...(allowed[from] ?? [])].sort());
    expect(Object.keys(allowed).every((k) => (ORDER_STATUS_KEYS as string[]).includes(k))).toBe(true);
  });

  it("the parser reads the table, not the prose around it", () => {
    const src = `// selesai: ["batal"]\nconst ALLOWED: Record<string, string[]> = {\n  baru: ["diproses"], // dikirim: ["baru"]\n  selesai: ["retur"],\n};`;
    expect(allowedFromSource(src)).toEqual({ baru: ["diproses"], selesai: ["retur"] });
  });

  it("offers only legal moves, for every status and payment state", () => {
    for (const status of ORDER_STATUS_KEYS)
      for (const paid of [true, false])
        for (const paymentMethod of ["cod", "transfer", null])
          for (const to of boardMovesFor({ status, paid, paymentMethod })) expect(LEGAL_MOVES[status]).toContain(to);
  });

  it("offers nothing out of a finished order, and never retur", () => {
    for (const status of ["selesai", "batal", "retur"] as const) expect(boardMovesFor({ status, paid: true, paymentMethod: "transfer" })).toEqual([]);
    for (const status of ORDER_STATUS_KEYS) expect(boardMovesFor({ status, paid: true, paymentMethod: "cod" })).not.toContain("retur");
  });

  it("does not offer Proses on an unpaid order unless it is COD", () => {
    expect(boardMovesFor({ status: "baru", paid: false, paymentMethod: "transfer" })).toEqual(["batal"]);
    expect(boardMovesFor({ status: "baru", paid: false, paymentMethod: "cod" })).toEqual(["diproses", "batal"]);
    expect(boardMovesFor({ status: "baru", paid: true, paymentMethod: "transfer" })).toEqual(["diproses", "batal"]);
  });
});
