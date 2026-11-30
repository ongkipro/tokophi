import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { codeOnly, textWithoutComments } from "../../../test/source-code";

// UI-REVIEW-1116 O-02 (fixed 2026-11-30). The Super Admin login page promises an audit trail, but 25 of
// 34 `platform_activity` writes said "oleh platform" (or nothing) and three operator actions wrote no
// line at all: replying to a merchant's ticket, changing a ticket's status, and the KiriminAja courier
// sync — which can switch a courier OFF for every store. Two halves keep it fixed:
//   1. `logStore(who, …)` / `logPlatform(who, …)` take the operator as a REQUIRED first argument, so
//      leaving it out is a type error (`tsc` is the guard for those call sites);
//   2. the injected-deps modules write their own sentences — every one must name the operator.

const LIB = __dirname;
const read = (f: string) => readFileSync(join(LIB, f), "utf8");

// `withOperator` lives in a "use server" module (not importable here), so its rule is restated and
// checked against the SOURCE below: the helper must append " · oleh <email>" unless already named.
describe("logStore / logPlatform require and record the operator", () => {
  const code = codeOnly(read("actions.ts"));

  it("both helpers take `who` first and write through withOperator", () => {
    expect(code).toMatch(/async function logStore\s*\(\s*who\s*:\s*Operator\s*,\s*storeId\s*:\s*string\s*,\s*text\s*:\s*string\s*\)/);
    expect(code).toMatch(/async function logPlatform\s*\(\s*who\s*:\s*Operator\s*,\s*text\s*:\s*string\s*\)/);
    expect((code.match(/text\s*:\s*withOperator\s*\(\s*who\s*,\s*text\s*\)/g) ?? []).length).toBe(2);
  });

  it("every call passes the gated operator (admin or gate.admin) first", () => {
    const calls = [...code.matchAll(/\blog(?:Store|Platform)\s*\(\s*(\w+(?:\s*\.\s*\w+)?)\s*,/g)].map((m) => m[1].replace(/\s+/g, ""));
    expect(calls.length).toBeGreaterThan(30);
    const bad = calls.filter((who) => who !== "admin" && who !== "gate.admin" && who !== "who");
    expect(bad).toEqual([]);
  });

  it("the three formerly silent actions now write a line", () => {
    for (const fn of ["replyTicketAdmin", "setTicketStatus", "syncCouriersFromKiriminaja"]) {
      const start = code.search(new RegExp(`export async function ${fn}\\b`));
      expect(start, fn).toBeGreaterThanOrEqual(0);
      const next = code.slice(start + 1).search(/export async function \w+/);
      const body = next < 0 ? code.slice(start) : code.slice(start, start + 1 + next);
      expect(body, fn).toMatch(/\blog(?:Store|Platform)\s*\(\s*gate\s*\.\s*admin\s*,/);
    }
  });

  it("the helper's append rule (restated): names the operator once, never twice", () => {
    const withOperator = (who: { email: string }, text: string) =>
      text.includes(who.email) ? text : `${text} · oleh ${who.email}`;
    const op = { email: "ops@tokophi.test" };
    expect(withOperator(op, "Toko dibuat")).toBe("Toko dibuat · oleh ops@tokophi.test");
    expect(withOperator(op, `Toko DITANGGUHKAN oleh ${op.email} — alasan: x`)).toBe(`Toko DITANGGUHKAN oleh ${op.email} — alasan: x`);
    // and the source agrees with the restatement
    expect(code).toMatch(/text\s*\.\s*includes\s*\(\s*who\s*\.\s*email\s*\)\s*\?\s*text\s*:/);
  });
});

describe("injected-deps modules name the operator in every audit sentence", () => {
  // Each `deps.log(` sentence must interpolate the operator variable the function received.
  const FILES: Record<string, RegExp> = {
    "provider-credentials.ts": /\$\{\s*operatorEmail\s*\}/,
    "mengantar-credentials.ts": /\$\{\s*operatorEmail\s*\}/,
    "store-shipping-provider.ts": /\$\{\s*(?:operatorEmail|operator\s*\.\s*email)\s*\}/,
    "mengantar-ops.ts": /\$\{\s*operator\s*\}/,
  };
  for (const [file, names] of Object.entries(FILES)) {
    it(file, () => {
      const text = textWithoutComments(read(file));
      const sentences: string[] = [];
      const re = /deps\s*\.\s*log\s*\(/g;
      for (let m = re.exec(text); m; m = re.exec(text)) {
        let depth = 1;
        let i = m.index + m[0].length;
        const start = i;
        for (; i < text.length && depth > 0; i++) {
          if (text[i] === "(") depth++;
          else if (text[i] === ")") depth--;
        }
        sentences.push(text.slice(start, i - 1));
      }
      expect(sentences.length, `${file} has deps.log calls`).toBeGreaterThan(0);
      expect(sentences.filter((s) => !names.test(s))).toEqual([]);
    });
  }
});
