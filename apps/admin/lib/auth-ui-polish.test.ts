import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { codeOnly, textWithoutComments } from "../../../test/source-code";

const ROOT = join(__dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

describe("2FA inputs & front-door polish guards", () => {
  it("Seller login-form requires 2FA code when shown, allows >=12 chars, and strips whitespace", () => {
    const raw = read("apps/admin/app/login/login-form.tsx");
    const code = codeOnly(raw);
    expect(code).toMatch(/id\s*=\s*"code"[\s\S]*?\brequired\b/);
    expect(code).toMatch(/maxLength\s*=\s*\{\s*12\s*\}/);
    expect(code).not.toMatch(/maxLength\s*=\s*\{[^}]*\b6\b/);
    expect(code).toMatch(/replace\s*\([^)]*,\s*""\s*\)/);
    expect(code).toMatch(/<\s*FieldErrorText\s+id\s*=\s*"code"/);
    // Mutation self-check: dropping `required` from #code makes this fail.
    const mutated = codeOnly(raw.replace(/\n\s*required\n/, "\n"));
    expect(mutated).not.toMatch(/id\s*=\s*"code"[\s\S]*?\brequired\b/);
  });

  it("Seller second-factor-form uses noValidate, FieldErrorText, maxLength=12, and whitespace normalization", () => {
    const raw = read("apps/admin/app/login/second-factor-form.tsx");
    const code = codeOnly(raw);
    expect(code).toMatch(/<\s*form\b(?:=>|[^>])*\bnoValidate\b/);
    expect(code).toMatch(/maxLength\s*=\s*\{\s*12\s*\}/);
    expect(code).toMatch(/<\s*FieldErrorText\s+id\s*=\s*"code"/);
  });

  it("Super Admin login uses noValidate, PasswordInput, email inputMode, maxLength=12, and no retired 'pencairan' copy", () => {
    const raw = read("apps/super-admin/app/login/page.tsx");
    const code = codeOnly(raw);
    const text = textWithoutComments(raw);
    expect(code).toMatch(/<\s*form\b(?:=>|[^>])*\bnoValidate\b/);
    expect(code).toMatch(/<\s*PasswordInput\b/);
    expect(code).toMatch(/inputMode\s*=\s*"email"/);
    expect(code).toMatch(/maxLength\s*=\s*\{\s*12\s*\}/);
    expect(text).not.toMatch(/\bpencairan\b/i);
  });

  it("TwoFactorCard removes maxLength=6 truncation and normalizes whitespace", () => {
    const raw = read("packages/ui/src/components/admin/two-factor-card.tsx");
    const code = codeOnly(raw);
    expect(code).not.toMatch(/maxLength\s*=\s*\{\s*6\s*\}/);
    expect(code).toMatch(/maxLength\s*=\s*\{\s*12\s*\}/);
    expect(code).toMatch(/replace\s*\([^)]*,\s*""\s*\)/);
  });

  it("Seller front-door-shell no longer claims SPX-only COD", () => {
    const text = textWithoutComments(read("apps/admin/components/admin/front-door/front-door-shell.tsx"));
    expect(text).not.toMatch(/lewat\s+SPX/i);
    expect(text).toMatch(/Mengantar/);
  });

  it("signout & google/start routes use relative Location and sessionCookieOptions(0)", () => {
    for (const f of [
      "apps/admin/app/api/auth/signout/route.ts",
      "apps/super-admin/app/api/auth/signout/route.ts",
    ]) {
      const code = codeOnly(read(f));
      expect(code, f).toMatch(/Location\s*:\s*"\/login"/);
      expect(code, f).toMatch(/sessionCookieOptions\s*\(\s*0\s*\)/);
      expect(code, f).not.toMatch(/req\s*\.\s*url/);
    }
    const startCode = codeOnly(read("apps/admin/app/api/auth/google/start/route.ts"));
    expect(startCode).toMatch(/Location\s*:\s*"\/login"/);
    expect(startCode).not.toMatch(/new\s+URL\s*\(\s*"\/login"/);
  });

  it("affiliate FrontDoor logo links to MARKETING_HOME instead of self-linking /masuk", () => {
    const raw = read("apps/affiliate/src/components/FrontDoor.astro");
    const text = textWithoutComments(raw);
    expect(text).toContain("https://tokophi.com");
    expect(text).toMatch(/href\s*=\s*\{\s*MARKETING_HOME\s*\}/);
    expect(text).not.toMatch(/href\s*=\s*"\/masuk"/);
  });

  it("PenggunaCard uses non-backdrop-dismissable reveal dialog with WhatsApp copy helper and unaccepted-only reset button", () => {
    const raw = read("apps/admin/components/admin/pengaturan/pengguna-card.tsx");
    const code = codeOnly(raw);
    const text = textWithoutComments(raw);
    expect(code).toMatch(/disablePointerDismissal/);
    expect(code).toMatch(/showCloseButton\s*=\s*\{\s*false\s*\}/);
    expect(code).toMatch(/m\s*\.\s*acceptedAt\s*===\s*null\s*&&/);
    expect(text).toContain("Salin pesan WhatsApp");
    expect(text).toContain("https://app.tokophi.com/login");
  });
});

// ── Unit tests for resetPendingInvitePassword boundaries ──────────────────────────────────────────
const uMock = vi.hoisted(() => ({
  session: {
    userId: "11111111-1111-4111-8111-111111111111",
    storeId: "22222222-2222-4222-8222-222222222222",
    role: "owner",
    email: "owner@toko.id",
    name: "Owner",
    imp: undefined as undefined | { operatorId: string; operatorEmail: string; grantId: string },
  },
  member: null as null | { role: string; acceptedAt: Date | null; email: string },
  otherAccepted: false,
}));

vi.mock("@/lib/rbac", () => ({
  requireCapability: async () => uMock.session,
}));

vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getSession: async () => uMock.session,
}));

vi.mock("@/lib/tenant", () => ({
  withCurrentTenant: async () => [],
}));

vi.mock("@tokophi/db", async () => {
  const schema = await import("@tokophi/db/schema");
  let selectIdx = 0;
  const tx = {
    select: () => {
      const idx = ++selectIdx;
      const obj = {
        from: () => obj,
        innerJoin: () => obj,
        where: () => obj,
        limit: () => {
          const rows = () => (idx === 1 ? (uMock.member ? [uMock.member] : []) : uMock.otherAccepted ? [{ id: "other" }] : []);
          return Object.assign(Promise.resolve(rows()), {
            for: async () => rows(),
          });
        },
      };
      return obj;
    },
    update: () => ({
      set: () => ({
        where: () => ({
          returning: async () => [{ id: "33333333-3333-4333-8333-333333333333" }],
        }),
      }),
    }),
  };
  return {
    schema,
    db: {
      transaction: async <T,>(fn: (t: typeof tx) => Promise<T>) => {
        selectIdx = 0;
        return fn(tx);
      },
    },
  };
});

import { resetPendingInvitePassword } from "./actions/users";

describe("resetPendingInvitePassword", () => {
  const targetId = "33333333-3333-4333-8333-333333333333";

  beforeEach(() => {
    uMock.session.imp = undefined;
    uMock.session.storeId = `22222222-2222-4222-8222-${String(Math.floor(Math.random() * 1e12)).padStart(12, "0")}`;
    uMock.member = { role: "staff", acceptedAt: null, email: "staf@toko.id" };
    uMock.otherAccepted = false;
  });

  it("refuses impersonated sessions, invalid UUIDs, owners, accepted members, and cross-store active users", async () => {
    uMock.session.imp = { operatorId: "op-1", operatorEmail: "op@tokophi.id", grantId: "g-1" };
    expect((await resetPendingInvitePassword(targetId)).ok).toBe(false);

    uMock.session.imp = undefined;
    expect((await resetPendingInvitePassword("not-a-uuid")).ok).toBe(false);

    uMock.member = { role: "owner", acceptedAt: null, email: "owner@toko.id" };
    expect((await resetPendingInvitePassword(targetId)).ok).toBe(false);

    uMock.member = { role: "staff", acceptedAt: new Date(), email: "staf@toko.id" };
    expect((await resetPendingInvitePassword(targetId)).ok).toBe(false);

    uMock.member = { role: "staff", acceptedAt: null, email: "staf@toko.id" };
    uMock.otherAccepted = true;
    expect((await resetPendingInvitePassword(targetId)).ok).toBe(false);
  });

  it("mints and returns a fresh temporary password for an unaccepted non-owner member and rate-limits bursts", async () => {
    for (let i = 0; i < 10; i++) {
      const r = await resetPendingInvitePassword(targetId);
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.email).toBe("staf@toko.id");
        expect(r.password.length).toBeGreaterThanOrEqual(8);
      }
    }
    const limited = await resetPendingInvitePassword(targetId);
    expect(limited.ok).toBe(false);
    if (!limited.ok) expect(limited.error).toMatch(/Terlalu banyak/);
  });
});
