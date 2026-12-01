import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { codeOnly } from "../../../test/source-code";
import { keyError, saveCredentials, testStoredKey, type CredentialDeps } from "./provider-credentials";

const KEY = "prod-key-abcdefghijklmnop-9876"; // 30 chars, tail "9876"

function deps(overrides: Partial<CredentialDeps> = {}) {
  const log = vi.fn(async () => {});
  const d: CredentialDeps = {
    rows: async () => ({ autolaris: { key: KEY } }),
    env: () => ({ AUTOLARIS_API_KEY: "env-key-abcdefghijkl-0000" }),
    testAutolaris: vi.fn(async () => ({ ok: true, message: "Terhubung ke payment gateway — biaya admin Rp700." })),
    writeAutolarisKey: vi.fn(async () => {}),
    markAutolarisTested: vi.fn(async () => {}),
    log,
    ...overrides,
  };
  return d;
}

const logged = (d: CredentialDeps) => (d.log as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]));

describe("saveCredentials — AutoLaris key stored only after a passed test, audited by e-mail + masked tail", () => {
  it("tests the key against env base, then writes, stamps and logs", async () => {
    const d = deps({ env: () => ({ AUTOLARIS_BASE: "https://al.test" }) });
    const r = await saveCredentials(d, "owner@tokophi.id", "autolaris", "production", KEY);
    expect(r.ok).toBe(true);
    expect(d.testAutolaris).toHaveBeenCalledWith(expect.objectContaining({ base: "https://al.test", key: KEY }));
    expect(d.writeAutolarisKey).toHaveBeenCalledWith(KEY);
    expect(d.markAutolarisTested).toHaveBeenCalled();
    const line = logged(d).join("\n");
    expect(line).toContain("owner@tokophi.id");
    expect(line).toContain("…9876");
  });

  it("REFUSES to store a key that failed its live test — nothing written, provider message returned", async () => {
    const d = deps({
      testAutolaris: vi.fn(async () => ({ ok: false, message: "HTTP 401: Unauthorized" })),
    });
    const r = await saveCredentials(d, "owner@tokophi.id", "autolaris", "production", KEY);
    expect(r.ok).toBe(false);
    expect(r.message).toContain("tidak disimpan");
    expect(r.message).toContain("Unauthorized");
    expect(d.writeAutolarisKey).not.toHaveBeenCalled();
    expect(d.markAutolarisTested).not.toHaveBeenCalled();
    expect(logged(d).join("\n")).toContain("DITOLAK");
  });

  it("never lets the key itself into an audit line or a reply — success or refusal", async () => {
    for (const ok of [true, false]) {
      const d = deps({ testAutolaris: vi.fn(async () => ({ ok, message: "y" })) });
      const b = await saveCredentials(d, "owner@tokophi.id", "autolaris", "production", KEY);
      for (const s of [...logged(d), b.message]) {
        expect(s, `ok=${ok}: ${s}`).not.toContain(KEY);
        expect(s).not.toContain(KEY.slice(0, 10));
      }
    }
  });

  it("refuses a blank, short or space-bearing key before touching the provider", async () => {
    const d = deps();
    for (const bad of ["", "   ", "short", "has space in it and is long enough"]) {
      const r = await saveCredentials(d, "owner@tokophi.id", "autolaris", "production", bad);
      expect(r.ok, bad).toBe(false);
    }
    expect(d.testAutolaris).not.toHaveBeenCalled();
    expect(keyError("a".repeat(16))).toBeNull();
  });
});

describe("testStoredKey — re-tests what the slot resolves to and re-stamps only a stored key", () => {
  it("stamps a stored key on success and not an env one", async () => {
    const d = deps();
    expect((await testStoredKey(d, "autolaris", "production")).ok).toBe(true);
    expect(d.markAutolarisTested).toHaveBeenCalled();
    const e = deps({ rows: async () => ({ autolaris: null }) });
    expect((await testStoredKey(e, "autolaris", "production")).ok).toBe(true);
    expect(e.markAutolarisTested).not.toHaveBeenCalled();
  });
});

const ACTIONS = codeOnly(readFileSync(new URL("./actions.ts", import.meta.url), "utf8"));

function actionSource(src: string, name: string): string {
  const opener = `export async function ${name}`;
  const start = src.indexOf(opener);
  expect(start, `${name} not found — this guard is pointed at the wrong file`).toBeGreaterThan(-1);
  const rest = src.slice(start + opener.length);
  const end = rest.indexOf("export async function");
  return end === -1 ? rest : rest.slice(0, end);
}

describe("actions.ts — saveProviderCredentials is OWNER-rank and routes through provider-credentials.ts", () => {
  it("gates on platformGate(\"owner\") as its first await", () => {
    const body = actionSource(ACTIONS, "saveProviderCredentials");
    const gate = body.indexOf(codeOnly('await platformGate("owner")'));
    expect(gate).toBeGreaterThan(-1);
    expect(body.slice(0, gate)).not.toMatch(/\bawait\b/);
  });

  it("delegates to saveCredentials with operator email and uses logPlatform + alTestConnection", () => {
    expect(actionSource(ACTIONS, "saveProviderCredentials")).toMatch(/saveCredentials\s*\(\s*credentialDeps\s*,\s*gate\s*\.\s*admin\s*\.\s*email/);
    const wiring = ACTIONS.slice(ACTIONS.indexOf("const credentialDeps"), ACTIONS.indexOf("const isProviderId"));
    expect(wiring).toMatch(/log\s*:\s*logPlatform/);
    expect(wiring).toMatch(/testAutolaris\s*:\s*alTestConnection/);
    for (const name of ["saveProviderCredentials", "testProviderKey"]) {
      expect(actionSource(ACTIONS, name)).not.toMatch(/console\s*\.\s*(log|info|warn|error)/);
    }
  });
});
