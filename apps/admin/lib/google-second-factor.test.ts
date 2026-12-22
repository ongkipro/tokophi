import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { codeOnly } from "../../../test/source-code";

// 🔴 Until 2026-12-20 "Masuk dengan Google" minted the Seller session directly, so turning 2FA on did
// nothing for anyone holding the account's Google login. These pin the fix where it can regress:
// the callback must branch on `totpEnabled` BEFORE it can reach `startSession`, and hand over a pending
// token instead; only `completeSecondFactor` turns that token into a session, after a code.
// `codeOnly` re-spaces every token (`row ?. totpEnabled`), so each source is FLATTENED (all whitespace
// removed) and the patterns below are written without spaces.
const read = (p: string) => codeOnly(readFileSync(new URL(p, import.meta.url), "utf8")).replace(/\s+/g, "");

describe("Google sign-in honours 2FA", () => {
  const cb = read("../app/api/auth/google/callback/route.ts");

  it("the callback reads totpEnabled for the account it resolved", () => {
    expect(cb).toMatch(/totpEnabled:schema\.users\.totpEnabled/);
  });
  it("a 2FA account gets a pending token and returns before any session is signed", () => {
    const branch = cb.search(/if\(row\?\.totpEnabled\)/);
    const sign = cb.search(/startSession\(/);
    expect(branch).toBeGreaterThan(-1);
    expect(sign).toBeGreaterThan(branch);
    const body = cb.slice(branch, cb.indexOf("returnres;", branch));
    expect(body).toMatch(/signPending2FA\(/);
    expect(body).not.toMatch(/startSession\(|SESSION_COOKIE/);
  });

  it("completeSecondFactor consumes a code before it signs the session", () => {
    const auth = read("./actions/auth.ts");
    const start = auth.indexOf("exportasyncfunctioncompleteSecondFactor(");
    expect(start).toBeGreaterThan(-1);
    const body = auth.slice(start, auth.indexOf("exportasyncfunction", start + 10));
    expect(body.search(/consumeSecondFactor\(/)).toBeGreaterThan(-1);
    expect(body.search(/consumeSecondFactor\(/)).toBeLessThan(body.search(/startSession\(/));
    expect(body).toMatch(/readPending2FA\(/);
  });

  it("the password form uses the replay-safe check, not the stateless one", () => {
    const auth = read("./actions/auth.ts");
    expect(auth).not.toMatch(/verifyTotp\(/);
    expect(auth).toMatch(/consumeSecondFactor\(db,"seller"/);
  });
});

describe("the pending token can never pass as a session", () => {
  it("is signed with a key derived for this purpose, not the bare AUTH_SECRET", () => {
    const src = read("./second-factor-pending.ts");
    expect(src).toMatch(/createHmac\("sha256",authSecretBytes\(\)\)/);
    expect(src).not.toMatch(/\.sign\(authSecretBytes\(\)\)/);
    expect(src).toMatch(/pur!==PURPOSE/);
  });
});
