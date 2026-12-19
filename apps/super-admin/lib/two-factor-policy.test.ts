import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { codeOnly } from "../../../test/source-code";
import { TWO_FACTOR_REQUIRED_ROLES, mustEnrolTwoFactor } from "./two-factor-policy";
import { minRoleForPath } from "./route-roles";

describe("owner operators must enrol in 2FA (0139)", () => {
  it("covers exactly the owner rank", () => {
    expect(TWO_FACTOR_REQUIRED_ROLES).toEqual(["owner"]);
  });
  it("an owner without 2FA must enrol; with it, not", () => {
    expect(mustEnrolTwoFactor({ role: "owner", twoFactor: false }, true)).toBe(true);
    expect(mustEnrolTwoFactor({ role: "owner" }, true)).toBe(true);
    expect(mustEnrolTwoFactor({ role: "owner", twoFactor: true }, true)).toBe(false);
  });
  it("admin and support are not forced", () => {
    expect(mustEnrolTwoFactor({ role: "admin", twoFactor: false }, true)).toBe(false);
    expect(mustEnrolTwoFactor({ role: "support", twoFactor: false }, true)).toBe(false);
  });
  it("never forces enrolment the server cannot perform (no INTEGRATION_TOKEN_KEY = no lockout)", () => {
    expect(mustEnrolTwoFactor({ role: "owner", twoFactor: false }, false)).toBe(false);
  });
  it("the default reads the real key", () => {
    const prev = process.env.INTEGRATION_TOKEN_KEY;
    try {
      delete process.env.INTEGRATION_TOKEN_KEY;
      expect(mustEnrolTwoFactor({ role: "owner" })).toBe(false);
      process.env.INTEGRATION_TOKEN_KEY = "test-key-two-factor-policy-0123";
      expect(mustEnrolTwoFactor({ role: "owner" })).toBe(true);
    } finally {
      if (prev === undefined) delete process.env.INTEGRATION_TOKEN_KEY;
      else process.env.INTEGRATION_TOKEN_KEY = prev;
    }
  });
  it("the enrolment screen is reachable by every rank", () => {
    expect(minRoleForPath("/keamanan")).toBe("support");
  });
});

// The rule is only a boundary if BOTH gates call it: the route gate (pages) and `platformGate`
// (every mutating action). A redirect alone would leave the actions open to a crafted request.
describe("both platform gates enforce it", () => {
  // Flattened: `codeOnly` re-spaces tokens, so whitespace is removed and patterns carry none.
  const src = codeOnly(readFileSync(new URL("./platform-auth.ts", import.meta.url), "utf8")).replace(/\s+/g, "");
  const body = (name: string) => {
    const start = src.indexOf(`exportasyncfunction${name}(`);
    expect(start, name).toBeGreaterThan(-1);
    const next = src.indexOf("export", start + 10);
    return src.slice(start, next === -1 ? undefined : next);
  };
  it("platformGate refuses an owner who must enrol", () => {
    expect(body("platformGate")).toMatch(/mustEnrolTwoFactor\(s\)\)return\{ok:false/);
  });
  it("platformRouteGate redirects to /keamanan before the rank check", () => {
    const b = body("platformRouteGate");
    expect(b).toMatch(/mustEnrolTwoFactor\(s\)&&path!==SECURITY_PATH\)redirect\(SECURITY_PATH\)/);
    expect(b.indexOf("mustEnrolTwoFactor")).toBeLessThan(b.indexOf("minRoleForPath"));
  });
  it("the session re-reads totp_enabled from the row, and the JWT never carries it", () => {
    expect(body("getPlatformSession")).toMatch(/totpEnabled:schema\.platformAdmins\.totpEnabled/);
    expect(body("signPlatformSession")).not.toMatch(/\.\.\.s\b/);
  });
});
