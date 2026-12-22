import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword, tempPassword } from "@tokophi/lib/password";

const h = vi.hoisted(() => ({
  adminId: "",
  cur: "",
  hash: "",
  verifyCalls: 0,
}));

vi.mock("@/lib/platform-auth", () => ({
  PLATFORM_COOKIE: "platform_session",
  PLATFORM_MAX_AGE: 604800,
  findAdmin: async () => null,
  signPlatformSession: async () => "plat-jwt",
  getPlatformSession: async () => ({
    adminId: h.adminId,
    email: "op@tokophi.id",
    name: "Operator",
    role: "admin",
  }),
  verifyPassword: (pw: string, stored: string) => {
    h.verifyCalls++;
    return pw === h.cur && stored === h.hash;
  },
}));

vi.mock("@tokophi/db", async () => {
  const schema = await import("@tokophi/db/schema");
  return {
    schema,
    db: {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [{ hash: h.hash }],
          }),
        }),
      }),
      update: () => ({
        set: () => ({
          where: () => ({
            returning: async () => [{ changedAt: new Date() }],
          }),
        }),
      }),
      insert: () => ({
        values: async () => [],
      }),
    },
  };
});

vi.mock("next/headers", () => ({
  cookies: async () => ({ set: () => {}, delete: () => {} }),
  headers: async () => new Headers(),
}));

import { changePlatformPassword } from "./actions/auth";

describe("changePlatformPassword hardening", () => {
  let cur: string;

  beforeEach(() => {
    cur = tempPassword();
    h.adminId = randomUUID();
    h.cur = cur;
    h.hash = hashPassword(cur);
    h.verifyCalls = 0;
  });

  it("rejects next === current before verifyPassword", async () => {
    const r = await changePlatformPassword(cur, cur);
    expect(r).toEqual({ ok: false, error: "Kata sandi baru harus berbeda dari yang sekarang." });
    expect(h.verifyCalls).toBe(0);
  });

  it("rate-limits current password checks at 10 attempts / 15m per adminId", async () => {
    const nxt = tempPassword();
    for (let i = 0; i < 10; i++) {
      const r = await changePlatformPassword("wrong-password", nxt);
      expect(r).toEqual({ ok: false, error: "Kata sandi saat ini salah." });
    }
    expect(h.verifyCalls).toBe(10);
    const blocked = await changePlatformPassword(cur, nxt);
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toMatch(/Terlalu banyak/);
    expect(h.verifyCalls).toBe(10);
  });
});
