import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { codeOnly } from "../../../../test/source-code";

// SOM-3 / ADR 0021 amendment — `runPluginStartPayment` must run strictly AFTER `db.transaction(…)`
// returns in `/api/public/order`. Running it inside the transaction would hold a DB lock across an
// outbound HTTP call and risk rolling back a committed order when a payment method fails.
// Reads the route's CODE (`codeOnly`), never comments or string literals.
const ROUTE = join(__dirname, "../../app/api/public/order/route.ts");

function transactionEnd(code: string): number {
  const start = code.indexOf("db . transaction (");
  if (start < 0) return -1;
  let depth = 0;
  for (let i = start + "db . transaction ".length; i < code.length; i++) {
    if (code[i] === "(") depth++;
    else if (code[i] === ")" && --depth === 0) return i + 1;
  }
  return -1;
}

const calls = (code: string, token: string) => code.split(`${token} (`).length - 1;

function paymentHookIsPostCommit(code: string): boolean {
  const end = transactionEnd(code);
  const at = code.indexOf("runPluginStartPayment (");
  return end > 0 && at > end && calls(code, "runPluginStartPayment") === 1;
}

describe("public order route — plugin startPayment runs strictly after order commits (SOM-3)", () => {
  const code = codeOnly(readFileSync(ROUTE, "utf8"));

  it("calls runPluginStartPayment once, strictly after db.transaction(…) closes", () => {
    expect(paymentHookIsPostCommit(code)).toBe(true);
  });

  it("mutation proof: refuses a copy with runPluginStartPayment moved INSIDE db.transaction(…)", () => {
    const moved = code
      .replace("await runPluginStartPayment (", "await noopStart (")
      .replace(
        "db . transaction ( async ( tx ) => {",
        "db . transaction ( async ( tx ) => { await runPluginStartPayment ( store . id , channelCode , order ) ;",
      );
    expect(moved).not.toBe(code);
    expect(paymentHookIsPostCommit(moved)).toBe(false);
  });
});
