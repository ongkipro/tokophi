import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { codeOnly, textWithoutComments } from "../../../test/source-code";
import {
  createSignupCodeWith,
  parseSignupCodeDiscount,
  SIGNUP_CODE_DISCOUNT_MAX_IDR,
  setSignupCodeActiveWith,
  SHIPPING_PROVIDER_MIN_RANK,
  type SignupCodeDeps,
} from "./store-shipping-provider";
import { minRoleForPath } from "./route-roles";
import { BILLING } from "@tokophi/lib/billing";

const OP = "owner@tokophi.id";
const lines = (d: { log: unknown }) => (d.log as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[c.length - 1]));

function codeDeps(over: Partial<SignupCodeDeps> = {}) {
  const d: SignupCodeDeps = {
    insert: vi.fn(async (row: { discountIdr: number }) => ({ discountIdr: row.discountIdr })),
    setActive: vi.fn(async (_c: string, a: boolean) => a),
    log: vi.fn(async () => {}),
    ...over,
  };
  return d;
}

describe("signup codes — created normalised, Mengantar-only, never deleted, audited", () => {
  it("normalises the code, keeps the operator, audits the provider (discount 0)", async () => {
    const d = codeDeps();
    const r = await createSignupCodeWith(d, { id: "op-1", email: OP }, "  mitra-sby ", "mengantar", " gudang Surabaya ");
    expect(r.ok).toBe(true);
    expect(d.insert).toHaveBeenCalledWith({ code: "MITRA-SBY", provider: "mengantar", discountIdr: 0, note: "gudang Surabaya", createdBy: "op-1" });
    expect(lines(d)[0]).toMatch(/Kode daftar MITRA-SBY \(pengiriman: Mengantar, tanpa potongan\) dibuat oleh owner@tokophi\.id/);
    expect(r.message).toContain("/daftar?kode=MITRA-SBY");
  });

  it("ADR 0020 — a code may carry a first-invoice discount; the audit line reports the STORED amount", async () => {
    const d = codeDeps();
    const r = await createSignupCodeWith(d, { id: "op-1", email: OP }, "promo-100", "mengantar", "", "100.000");
    expect(r.ok).toBe(true);
    expect(d.insert).toHaveBeenCalledWith(expect.objectContaining({ code: "PROMO-100", provider: "mengantar", discountIdr: 100_000 }));
    expect(lines(d)[0]).toMatch(/PROMO-100 \(pengiriman: Mengantar, potongan tagihan pertama Rp100\.000\)/);
    const lied = codeDeps({ insert: vi.fn(async () => ({ discountIdr: 0 })) });
    await createSignupCodeWith(lied, { id: null, email: OP }, "PROMO-X", "mengantar", "", 100_000);
    expect(lines(lied)[0]).toMatch(/tanpa potongan/);
  });

  it("ADR 0020 — the discount must stay strictly below the monthly price", async () => {
    const d = codeDeps();
    for (const bad of [-1, "abc", "1e5", BILLING.MONTHLY_IDR, BILLING.MONTHLY_IDR + 1, "9999999999"]) {
      expect((await createSignupCodeWith(d, { id: null, email: OP }, "ABC", "mengantar", "", bad)).ok, String(bad)).toBe(false);
    }
    expect(d.insert).not.toHaveBeenCalled();
    expect(parseSignupCodeDiscount("")).toBe(0);
    expect(parseSignupCodeDiscount(0)).toBe(0);
    expect(parseSignupCodeDiscount(SIGNUP_CODE_DISCOUNT_MAX_IDR)).toBe(BILLING.MONTHLY_IDR - 1);
  });

  it("refuses a malformed code, a retired/unknown provider, an over-long note, and a duplicate", async () => {
    const d = codeDeps();
    expect((await createSignupCodeWith(d, { id: null, email: OP }, "a b", "mengantar", "")).ok).toBe(false);
    expect((await createSignupCodeWith(d, { id: null, email: OP }, "ABC", "pos", "")).ok).toBe(false);
    expect((await createSignupCodeWith(d, { id: null, email: OP }, "ABC", "mengantar", "x".repeat(201))).ok).toBe(false);
    expect(d.insert).not.toHaveBeenCalled();
    const dup = codeDeps({ insert: vi.fn(async () => "duplicate" as const) });
    const r = await createSignupCodeWith(dup, { id: null, email: OP }, "ABC", "mengantar", "");
    expect(r).toMatchObject({ ok: false });
    expect(r.message).toMatch(/sudah ada/);
    expect(dup.log).not.toHaveBeenCalled();
  });

  it("deactivating reports the RE-READ state; an unknown code is refused", async () => {
    const d = codeDeps();
    expect((await setSignupCodeActiveWith(d, OP, "abc", false)).ok).toBe(true);
    expect(d.setActive).toHaveBeenCalledWith("ABC", false);
    expect(lines(d)[0]).toMatch(/ABC DINONAKTIFKAN oleh/);
    const stuck = codeDeps({ setActive: vi.fn(async () => true) });
    expect((await setSignupCodeActiveWith(stuck, OP, "ABC", false)).ok).toBe(false);
    const none = codeDeps({ setActive: vi.fn(async () => null) });
    expect((await setSignupCodeActiveWith(none, OP, "ABC", false)).ok).toBe(false);
  });
});

const RAW = readFileSync(new URL("./actions.ts", import.meta.url), "utf8");
const ACTIONS = codeOnly(RAW);
const ACTIONS_TEXT = textWithoutComments(RAW);

function actionSource(src: string, name: string): string {
  const opener = `export async function ${name}`;
  const start = src.indexOf(opener);
  expect(start, `${name} not found — this guard is pointed at the wrong file`).toBeGreaterThan(-1);
  const rest = src.slice(start + opener.length);
  const end = rest.indexOf("export async function");
  return end === -1 ? rest : rest.slice(0, end);
}

function gatesOnTheConstant(body: string): boolean {
  const call = textWithoutComments("await platformGate(SHIPPING_PROVIDER_MIN_RANK)");
  const at = body.indexOf(call);
  return at > -1 && !/\bawait\b/.test(body.slice(0, at));
}

describe("ONE rank for the signup codes (owner today)", () => {
  it("is OWNER today, and the /kode-daftar route floor IS that constant", () => {
    expect(SHIPPING_PROVIDER_MIN_RANK).toBe("owner");
    expect(minRoleForPath("/kode-daftar")).toBe(SHIPPING_PROVIDER_MIN_RANK);
    const routes = codeOnly(readFileSync(new URL("./route-roles.ts", import.meta.url), "utf8"));
    expect(routes).toMatch(/prefix\s*:\s*"[^"]*"\s*,\s*min\s*:\s*SHIPPING_PROVIDER_MIN_RANK/);
  });

  it.each(["createSignupCode", "setSignupCodeActive"])("%s gates on platformGate(SHIPPING_PROVIDER_MIN_RANK) before anything else is awaited", (name) => {
    expect(gatesOnTheConstant(actionSource(ACTIONS_TEXT, name))).toBe(true);
  });

  it("the guard fires against a mutated copy", () => {
    const readFirst = textWithoutComments(`export async function createSignupCode(a, b, c) { const x = await read(); const gate = await platformGate(SHIPPING_PROVIDER_MIN_RANK); }`);
    const literal = textWithoutComments(`export async function createSignupCode(a, b, c) { const gate = await platformGate("owner"); }`);
    const commented = textWithoutComments(`export async function createSignupCode(a, b, c) { // await platformGate(SHIPPING_PROVIDER_MIN_RANK)
      const gate = await platformGate(); }`);
    for (const m of [readFirst, literal, commented]) expect(gatesOnTheConstant(actionSource(m, "createSignupCode"))).toBe(false);
  });

  it("delegates to setSignupCodeActiveWith with operator email", () => {
    expect(actionSource(ACTIONS, "setSignupCodeActive")).toMatch(/setSignupCodeActiveWith\s*\(\s*signupCodeDeps\s*,\s*gate\s*\.\s*admin\s*\.\s*email/);
  });
});
