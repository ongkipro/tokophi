import { beforeAll, describe, expect, it } from "vitest";
import { generateTotpSecret, matchTotpStep, totpAt, verifyTotp } from "./totp";
import {
  generateRecoveryCodes,
  hashRecoveryCode,
  isSealed,
  sessionHoldsSecondFactor,
  looksLikeTotp,
  normaliseRecoveryCode,
  openTotpSecret,
  sealTotpSecret,
  totpScope,
} from "./second-factor";

beforeAll(() => {
  process.env.INTEGRATION_TOKEN_KEY = "test-key-for-second-factor-0139";
});

const T0 = Date.UTC(2026, 11, 20, 4, 0, 0);

describe("matchTotpStep", () => {
  const secret = generateTotpSecret();
  it("returns the step a code belongs to, within ±1 step", () => {
    const now = Math.floor(T0 / 30000);
    expect(matchTotpStep(secret, totpAt(secret, T0), T0)).toBe(now);
    expect(matchTotpStep(secret, totpAt(secret, T0 - 30000), T0)).toBe(now - 1);
    expect(matchTotpStep(secret, totpAt(secret, T0 + 30000), T0)).toBe(now + 1);
  });
  it("refuses a code two steps away and anything that is not six digits", () => {
    expect(matchTotpStep(secret, totpAt(secret, T0 - 60000), T0)).toBeNull();
    expect(matchTotpStep(secret, "12345", T0)).toBeNull();
    expect(matchTotpStep(secret, "abcdef", T0)).toBeNull();
  });
  it("verifyTotp stays the boolean view of the same check", () => {
    expect(verifyTotp(secret, totpAt(secret, T0), T0)).toBe(true);
  });
});

describe("sealed TOTP secret", () => {
  it("round-trips under its own scope only", () => {
    const secret = generateTotpSecret();
    const sealed = sealTotpSecret(secret, totpScope("seller", "u1"));
    expect(isSealed(sealed)).toBe(true);
    expect(sealed).not.toContain(secret);
    expect(openTotpSecret(sealed, totpScope("seller", "u1"))).toBe(secret);
    // Transplanted onto another account, or across surfaces, it does not open.
    expect(openTotpSecret(sealed, totpScope("seller", "u2"))).toBeNull();
    expect(openTotpSecret(sealed, totpScope("platform", "u1"))).toBeNull();
  });
  it("refuses a plaintext base32 secret: only a sealed one opens (review 2026-12-20)", () => {
    const legacy = generateTotpSecret();
    expect(openTotpSecret(legacy, totpScope("seller", "any"))).toBeNull();
    expect(openTotpSecret("not a secret!", totpScope("seller", "any"))).toBeNull();
    expect(openTotpSecret(null, totpScope("seller", "any"))).toBeNull();
  });
});

describe("sessionHoldsSecondFactor", () => {
  it("an account without 2FA needs no proof in the session", () => {
    expect(sessionHoldsSecondFactor({}, false)).toBe(true);
    expect(sessionHoldsSecondFactor({}, null)).toBe(true);
  });
  it("an account WITH 2FA refuses a session minted without it — the review finding", () => {
    expect(sessionHoldsSecondFactor({}, true)).toBe(false);
    expect(sessionHoldsSecondFactor({ mfa: "true" }, true)).toBe(false);
    expect(sessionHoldsSecondFactor({ mfa: true }, true)).toBe(true);
  });
  it("an impersonated Seller session stands on its operator grant", () => {
    expect(sessionHoldsSecondFactor({ imp: { grantId: "g" } }, true)).toBe(true);
  });
});

describe("recovery codes", () => {
  it("are ten distinct XXXXX-XXXXX Crockford codes", () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
  });
  it("hash the same however they are typed back", () => {
    const [c] = generateRecoveryCodes(1);
    const h = hashRecoveryCode(c);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(hashRecoveryCode(c.toLowerCase().replace("-", " "))).toBe(h);
  });
  it("read paper look-alikes O→0 and I/L→1", () => {
    expect(normaliseRecoveryCode("O1IL2-34567")).toBe("01112" + "34567");
  });
  it("refuse what is not a code", () => {
    expect(hashRecoveryCode("123456")).toBeNull();
    expect(hashRecoveryCode("UUUUU-UUUUU")).toBeNull();
  });
  it("six digits are read as TOTP, never as a recovery code", () => {
    expect(looksLikeTotp(" 123 456 ")).toBe(true);
    expect(looksLikeTotp("ABCDE-12345")).toBe(false);
  });
});
