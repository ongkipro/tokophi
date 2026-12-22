import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { tempPassword } from "@tokophi/lib/password";
import { codeOnly, textWithoutComments } from "../../../../test/source-code";
import { stepForRegisterError } from "../daftar-error-step";

const h = vi.hoisted(() => ({
  provisionInput: null as Record<string, unknown> | null,
  redirectedTo: null as string | null,
  cookieSet: null as { name: string; value: string } | null,
  ipCounter: 0,
}));

vi.mock("@/lib/provision", () => ({
  EMAIL_TAKEN_MSG: "Email sudah terdaftar. Silakan masuk.",
  ProvisionConflictError: class ProvisionConflictError extends Error {},
  ProvisionInputError: class ProvisionInputError extends Error {},
  SignupClosedError: class SignupClosedError extends Error {},
  signupOpen: () => true,
  emailTaken: async () => false,
  provisionStore: async (input: Record<string, unknown>) => {
    h.provisionInput = input;
    return {
      userId: "u-1",
      storeId: "s-1",
      role: "owner",
      email: String(input.email),
      name: String(input.ownerName || input.storeName),
      slug: "toko-senja",
      shippingProvider: "kiriminaja",
    };
  },
}));

vi.mock("@/lib/session-store", () => ({ startSession: async () => "signed-jwt" }));
vi.mock("@/lib/auth", () => ({
  SESSION_COOKIE: "session",
  SESSION_MAX_AGE: 604800,
  hashPassword: () => "salt:hash",
}));

vi.mock("@/lib/signup-code", () => ({
  lookupSignupCode: async () => null,
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "cf-connecting-ip": `198.51.100.${++h.ipCounter}` }),
  cookies: async () => ({
    set: (name: string, value: string) => {
      h.cookieSet = { name, value };
    },
  }),
}));

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    h.redirectedTo = to;
    throw new Error("NEXT_REDIRECT");
  },
}));

import { registerStore } from "./register";

function makeForm(overrides: Record<string, string> = {}) {
  const fd = new FormData();
  fd.set("storeName", "Toko Senja");
  fd.set("email", "owner@senja.id");
  fd.set("password", tempPassword());
  fd.set("mengantarConsent", "1");
  for (const [k, v] of Object.entries(overrides)) fd.set(k, v);
  return fd;
}

describe("registerStore Step 2 skip ('Lewati')", () => {
  beforeEach(() => {
    h.provisionInput = null;
    h.redirectedTo = null;
    h.cookieSet = null;
  });

  it("accepts empty/omitted ownerName when Step 1 fields are valid and hands off to provisionStore", async () => {
    await expect(registerStore({}, makeForm({ ownerName: "" }))).rejects.toThrow("NEXT_REDIRECT");
    expect(h.provisionInput).toMatchObject({
      storeName: "Toko Senja",
      ownerName: "",
      email: "owner@senja.id",
      mengantarConsent: true,
    });
    expect(h.redirectedTo).toBe("/store/toko-senja");
    expect(h.cookieSet?.name).toBe("session");
  });

  it("still rejects missing Step 1 required fields (storeName, email, password)", async () => {
    expect(await registerStore({}, makeForm({ storeName: "" }))).toEqual({ error: "Semua kolom wajib diisi." });
    expect(await registerStore({}, makeForm({ email: "" }))).toEqual({ error: "Semua kolom wajib diisi." });
    expect(await registerStore({}, makeForm({ password: "" }))).toEqual({ error: "Semua kolom wajib diisi." });
  });

  it("source guard: ownerName in daftar-form.tsx is not required (mutation-proven)", () => {
    const src = readFileSync(join(__dirname, "..", "..", "app", "daftar", "daftar-form.tsx"), "utf8");
    const inputLine = (s: string) =>
      /<\s*Input\b[^>]*id\s*=\s*"ownerName"[^>]*>/.exec(textWithoutComments(s))?.[0] ?? "";
    const tag = inputLine(src);
    expect(tag).not.toBe("");
    expect(/\brequired\b/.test(tag)).toBe(false);
    // Mutation self-check: adding `required` back turns this guard red.
    const mutated = src.replace('id="ownerName"', 'id="ownerName" required');
    expect(/\brequired\b/.test(inputLine(mutated))).toBe(true);
  });

  it("source guard: register.ts does not reject empty ownerName", () => {
    const src = codeOnly(readFileSync(join(__dirname, "register.ts"), "utf8"));
    expect(src).not.toMatch(/!\s*ownerName/);
  });
});

describe("stepForRegisterError maps server errors back to the owning wizard step", () => {
  it("routes Step 1 errors to step 0 and Step 2/3 errors to steps 1/2", () => {
    expect(stepForRegisterError("Email sudah terdaftar. Silakan masuk.")).toBe(0);
    expect(stepForRegisterError("Kata sandi minimal 8 karakter.")).toBe(0);
    expect(stepForRegisterError("Nama toko minimal 3 karakter.")).toBe(0);
    expect(stepForRegisterError("Semua kolom wajib diisi.")).toBe(0);
    expect(stepForRegisterError("Nomor WhatsApp tidak valid. Contoh: 0812xxxxxxx.")).toBe(1);
    expect(stepForRegisterError("Alamat penjemputan terlalu pendek — tulis jalan, nomor, RT/RW.")).toBe(2);
    expect(stepForRegisterError("Kode pos harus 5 angka.")).toBe(2);
    expect(stepForRegisterError("Pendaftaran toko baru sedang ditutup sementara.")).toBeNull();
  });
});
