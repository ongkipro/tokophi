import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword, tempPassword } from "@tokophi/lib/password";

const h = vi.hoisted(() => ({
  cookieStore: new Map<string, string>(),
  revalidated: [] as { path: string; type?: string }[],
  sessionUser: {
    userId: "u-cred-1",
    storeId: "s-cred-1",
    role: "owner",
    email: "old@toko.id",
    name: "Nama Lama",
    imp: undefined as undefined | { operatorId: string; operatorEmail: string; grantId: string },
  },
  dbUser: {
    name: "Nama Baru",
    email: "baru@toko.id",
    createdAt: new Date(Date.now() - 86_400_000),
    passwordHash: "" as string | null,
    passwordChangedAt: null as Date | null,
    totpEnabled: false,
  },
  storeName: "Toko Senja",
  verifyCalls: 0,
}));

vi.mock("@tokophi/db", async () => {
  const schema = await import("@tokophi/db/schema");
  return {
    schema,
    db: {
      select: () => ({
        from: (tbl: unknown) => ({
          innerJoin: () => ({
            leftJoin: () => ({
            where: () => ({
              limit: async () => [
                {
                  role: h.sessionUser.role,
                  name: h.dbUser.name,
                  email: h.dbUser.email,
                  passwordChangedAt: h.dbUser.passwordChangedAt,
                  totpEnabled: h.dbUser.totpEnabled,
                },
              ],
            }),
            }),
          }),
          where: () => ({
            limit: async () => {
              if (tbl === schema.stores) return [{ name: h.storeName }];
              if (tbl === schema.users) {
                return [
                  {
                    id: h.sessionUser.userId,
                    name: h.dbUser.name,
                    email: h.dbUser.email,
                    createdAt: h.dbUser.createdAt,
                    passwordHash: h.dbUser.passwordHash,
                    hash: h.dbUser.passwordHash,
                  },
                ];
              }
              return [];
            },
          }),
        }),
      }),
      update: () => ({
        set: () => ({
          where: () => {
            const p = Promise.resolve([{ changedAt: new Date() }]);
            return Object.assign(p, { returning: async () => [{ changedAt: new Date() }] });
          },
        }),
      }),
    },
  };
});

vi.mock("@tokophi/lib/password", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@tokophi/lib/password")>();
  return {
    ...mod,
    verifyPassword: (pw: string, stored: string | null) => {
      h.verifyCalls++;
      return mod.verifyPassword(pw, stored);
    },
  };
});

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const val = h.cookieStore.get(name);
      return val === undefined ? undefined : { name, value: val };
    },
    set: (name: string, value: string) => {
      h.cookieStore.set(name, value);
    },
  }),
}));

vi.mock("next/cache", () => ({
  revalidatePath: (path: string, type?: string) => {
    h.revalidated.push({ path, type });
  },
}));

vi.mock("@/lib/mcp/oauth-store", () => ({
  revokeUserGrants: async () => {},
}));

process.env.AUTH_SECRET ??= "test-secret-for-auth-polish-0123456789abcdef";

import { SESSION_COOKIE, getSession, signSession } from "../auth";
import { getProfile, updateProfile } from "./profile";
import { changePassword, getSecurity } from "./security";

describe("getSession reads live name & email from users row", () => {
  it("returns fresh name and email from DB instead of stale JWT claims", async () => {
    h.dbUser.name = "Nama Terbaru";
    h.dbUser.email = "terbaru@toko.id";
    const token = await signSession({
      userId: h.sessionUser.userId,
      storeId: h.sessionUser.storeId,
      role: "owner",
      email: "stale@toko.id",
      name: "Nama Lama",
    });
    h.cookieStore = new Map([[SESSION_COOKIE, token]]);
    const s = await getSession();
    expect(s).not.toBeNull();
    expect(s?.name).toBe("Nama Terbaru");
    expect(s?.email).toBe("terbaru@toko.id");
  });
});

describe("profile & security credential hardening", () => {
  let currentPw: string;

  beforeEach(async () => {
    currentPw = tempPassword();
    h.sessionUser.userId = randomUUID();
    h.sessionUser.imp = undefined;
    h.dbUser.name = "Sari";
    h.dbUser.email = "sari@toko.id";
    h.dbUser.passwordHash = hashPassword(currentPw);
    h.revalidated = [];
    h.verifyCalls = 0;
    const token = await signSession({
      userId: h.sessionUser.userId,
      storeId: h.sessionUser.storeId,
      role: "owner",
      email: h.dbUser.email,
      name: h.dbUser.name,
    });
    h.cookieStore = new Map([[SESSION_COOKIE, token]]);
  });

  it("getProfile and getSecurity expose hasPassword accurately for password vs Google-only accounts", async () => {
    expect((await getProfile())?.hasPassword).toBe(true);
    expect((await getSecurity())?.hasPassword).toBe(true);

    h.dbUser.passwordHash = null;
    expect((await getProfile())?.hasPassword).toBe(false);
    expect((await getSecurity())?.hasPassword).toBe(false);
  });

  it("updateProfile revalidates both /akun/profil and root layout '/'", async () => {
    const r = await updateProfile({ name: "Sari Baru", email: h.dbUser.email });
    expect(r).toEqual({ ok: true });
    expect(h.revalidated).toContainEqual({ path: "/akun/profil", type: undefined });
    expect(h.revalidated).toContainEqual({ path: "/", type: "layout" });
  });

  it("updateProfile rate-limits email-change password verification at 10 attempts / 15m per userId", async () => {
    for (let i = 0; i < 10; i++) {
      const r = await updateProfile({ name: "Sari", email: "lain@toko.id", currentPassword: "wrong-password" });
      expect(r).toEqual({ ok: false, error: "Kata sandi saat ini salah." });
    }
    expect(h.verifyCalls).toBe(10);
    const blocked = await updateProfile({ name: "Sari", email: "lain@toko.id", currentPassword: currentPw });
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toMatch(/Terlalu banyak/);
    // Must reject BEFORE running scrypt verifyPassword.
    expect(h.verifyCalls).toBe(10);
  });

  it("changePassword refuses impersonated sessions", async () => {
    const impToken = await signSession({
      userId: h.sessionUser.userId,
      storeId: h.sessionUser.storeId,
      role: "owner",
      email: h.dbUser.email,
      name: h.dbUser.name,
      imp: { operatorId: "op-1", operatorEmail: "op@tokophi.id", grantId: "g-1" },
    });
    h.cookieStore = new Map([[SESSION_COOKIE, impToken]]);
    const r = await changePassword(currentPw, tempPassword());
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Super Admin/);
    expect(h.verifyCalls).toBe(0);
  });

  it("changePassword rejects next === current without burning verifyPassword", async () => {
    const r = await changePassword(currentPw, currentPw);
    expect(r).toEqual({ ok: false, error: "Kata sandi baru harus berbeda dari yang sekarang." });
    expect(h.verifyCalls).toBe(0);
  });

  it("changePassword rate-limits current password verification at 10 attempts / 15m per userId", async () => {
    const nextPw = tempPassword();
    for (let i = 0; i < 10; i++) {
      const r = await changePassword("wrong-password", nextPw);
      expect(r).toEqual({ ok: false, error: "Kata sandi saat ini salah." });
    }
    expect(h.verifyCalls).toBe(10);
    const blocked = await changePassword(currentPw, nextPw);
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toMatch(/Terlalu banyak/);
    expect(h.verifyCalls).toBe(10);
  });
});
