import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { codeOnly } from "../../../test/source-code";

// SOM-5 (ADR 0023): TokoΦ's platform AutoLaris key is used ONLY for subscription invoices
// (`packages/db/src/subscription-invoice.ts`), never buyer order checkout or seller re-bill.
// Subscription invoices still bill through `alCreateOrder` (the `submit` endpoint where grand_total
// equals our billed invoice amount and the PSP nets its fee against settlement) and settle via
// exact-amount matching in `/api/public/pay/callback`.

const subInvoice = () =>
  codeOnly(
    readFileSync(
      new URL("../../../packages/db/src/subscription-invoice.ts", import.meta.url),
      "utf8",
    ),
  );
const callback = () =>
  codeOnly(
    readFileSync(
      new URL("../app/api/public/pay/callback/route.ts", import.meta.url),
      "utf8",
    ),
  );

const usesSubmit = (code: string) => /\balCreateOrder\b/.test(code);
const usesCreatePayment = (code: string) => /\balCreatePayment\b/.test(code);
const callbackMatchesInvoice = (code: string) =>
  /payCallbackAmountMatches\s*\(\s*body\s*\.\s*amount\s*,\s*invoice\s*\.\s*amountIdr\s*\)/.test(
    code,
  );

describe("subscription billing — platform AutoLaris bills exact invoice amount via submit", () => {
  it("subscription-invoice.ts defaults to alCreateOrder (submit), never alCreatePayment", () => {
    const code = subInvoice();
    expect(usesSubmit(code), "alCreateOrder is not used for subscription invoices").toBe(true);
    expect(usesCreatePayment(code), "alCreatePayment is back — provider would add its fee on top").toBe(false);
  });

  it("the paid callback accepts the exact invoice amount we billed (invoice.amountIdr)", () => {
    expect(callbackMatchesInvoice(callback())).toBe(true);
  });

  it("mutation proof: each predicate catches the regressed shape", () => {
    const oldSub = subInvoice().replaceAll("alCreateOrder", "alCreatePayment");
    expect(usesSubmit(oldSub)).toBe(false);
    expect(usesCreatePayment(oldSub)).toBe(true);

    const oldCb = callback().replace(
      /payCallbackAmountMatches\s*\(\s*body\s*\.\s*amount\s*,\s*invoice\s*\.\s*amountIdr\s*\)/,
      "true",
    );
    expect(callbackMatchesInvoice(oldCb)).toBe(false);
  });
});
