import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { codeOnly } from "../../../test/source-code";

const h = vi.hoisted(() => ({
  selectCall: 0,
  orderByCalled: false,
  noteAcceptedCalls: [] as { userId: string; storeId: string }[],
  row: {
    userId: "u-1",
    email: "seller@toko.id",
    name: "Seller",
    storeId: "s-first",
    role: "owner",
    slug: "toko-pertama",
    totpEnabled: false,
  },
}));

vi.mock("@/lib/google", () => ({
  OAUTH_STATE_COOKIE: "oauth_state",
  OAUTH_SIGNUP_CODE_COOKIE: "oauth_signup_code",
  googleConfig: () => ({ clientId: "cid", clientSecret: "csec", redirectUri: "https://app.tokophi.com/api/auth/google/callback" }),
  exchangeCode: async () => ({ sub: "sub-1", email: "seller@toko.id", emailVerified: true, name: "Seller" }),
}));

vi.mock("@/lib/session-store", () => ({ startSession: async () => "signed-jwt" }));
vi.mock("@/lib/auth", () => ({
  SESSION_COOKIE: "session",
  SESSION_MAX_AGE: 604800,
  noteAccepted: async (userId: string, storeId: string) => {
    h.noteAcceptedCalls.push({ userId, storeId });
  },
}));

vi.mock("@/lib/store-selection", () => ({
  membershipOrder: () => ["invited_at_asc", "store_id_asc"],
}));

vi.mock("@/lib/mcp/resume", () => ({
  MCP_RESUME_COOKIE: "mcp_resume",
  resumeTarget: () => null,
}));

vi.mock("@/lib/second-factor-pending", () => ({
  PENDING_2FA_COOKIE: "pending_2fa",
  PENDING_2FA_MAX_AGE: 300,
  signPending2FA: async () => "pending-token",
}));

vi.mock("@/lib/provision", () => ({
  ProvisionConflictError: class ProvisionConflictError extends Error {},
  ProvisionInputError: class ProvisionInputError extends Error {},
  SignupCodeError: class SignupCodeError extends Error {},
  provisionStore: async () => {
    throw new Error("not expected");
  },
  signupOpen: () => true,
}));

vi.mock("@tokophi/db", async () => {
  const schema = await import("@tokophi/db/schema");
  const chain = () => {
    const idx = ++h.selectCall;
    const result = () => {
      // 1 = users bySub, 2 = account totpEnabled, 3 = membership join
      if (idx === 1) return [{ id: h.row.userId }];
      if (idx === 2) return [{ totpEnabled: h.row.totpEnabled }];
      return [h.row];
    };
    const obj = {
      from: () => obj,
      innerJoin: () => obj,
      where: () => obj,
      orderBy: () => {
        h.orderByCalled = true;
        return obj;
      },
      limit: async () => result(),
    };
    return obj;
  };
  return {
    schema,
    db: {
      select: () => chain(),
    },
  };
});

import { GET } from "../app/api/auth/google/callback/route";

describe("Google OAuth callback deterministic store order & noteAccepted", () => {
  beforeEach(() => {
    callReset();
  });

  function callReset() {
    h.selectCall = 0;
    h.orderByCalled = false;
    h.noteAcceptedCalls = [];
    h.row = {
      userId: "u-1",
      email: "seller@toko.id",
      name: "Seller",
      storeId: "s-first",
      role: "owner",
      slug: "toko-pertama",
      totpEnabled: false,
    };
  }

  it("orders memberships with membershipOrder() and stamps noteAccepted on non-2FA Google sign-in", async () => {
    const req = new NextRequest("https://app.tokophi.com/api/auth/google/callback?code=ok&state=login.abc");
    req.cookies.set("oauth_state", "login.abc");
    const res = await GET(req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/store/toko-pertama");
    expect(h.orderByCalled).toBe(true);
    expect(h.noteAcceptedCalls).toEqual([{ userId: "u-1", storeId: "s-first" }]);
  });

  it("does NOT stamp noteAccepted before the second factor completes on a 2FA account", async () => {
    h.row.totpEnabled = true;
    const req = new NextRequest("https://app.tokophi.com/api/auth/google/callback?code=ok&state=login.abc");
    req.cookies.set("oauth_state", "login.abc");
    const res = await GET(req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/login?langkah=2fa");
    expect(h.orderByCalled).toBe(true);
    expect(h.noteAcceptedCalls).toEqual([]);
  });

  it("source guard (mutation-proven): callback orders by membershipOrder() and calls noteAccepted", () => {
    const src = readFileSync(join(__dirname, "..", "app", "api", "auth", "google", "callback", "route.ts"), "utf8");
    const code = codeOnly(src).replace(/\s+/g, "");
    expect(code).toMatch(/\.orderBy\(\.\.\.membershipOrder\(\)\)/);
    expect(code).toMatch(/awaitnoteAccepted\(row\.userId,row\.storeId\)/);
    const withoutOrder = codeOnly(src.replace(".orderBy(...membershipOrder())", "")).replace(/\s+/g, "");
    expect(withoutOrder).not.toMatch(/\.orderBy\(\.\.\.membershipOrder\(\)\)/);
  });
});
