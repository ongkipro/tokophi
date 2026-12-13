import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MENGANTAR_ORIGINS,
  normaliseMengantarOrigin,
  PROVIDER_CONFIG_TTL_MS,
  _providerConfigCacheForTests,
  getProviderConfig,
  getProviderRows,
  mengantarWebhookSecret,
  invalidateProviderConfig,
  maskKey,
  providerConfigSync,
  resolveAutolaris,
  resolveMengantar,
  resolveProviderConfig,
  resolveShippingProvider,
  setProviderConfigLoader,
} from "./provider-config";

describe("resolveAutolaris", () => {
  it("row key wins; env base is honoured; default base otherwise", () => {
    expect(resolveAutolaris({ row: { key: "al-row-key-1" }, env: { AUTOLARIS_API_KEY: "al-env-key-2" } })).toMatchObject({
      key: "al-row-key-1",
      keySource: "db",
      base: "https://api-h2h.autolaris.com",
    });
    expect(resolveAutolaris({ row: null, env: { AUTOLARIS_API_KEY: "al-env-key-2", AUTOLARIS_BASE: "https://x.test" } })).toMatchObject({
      key: "al-env-key-2",
      keySource: "env",
      base: "https://x.test",
    });
    expect(resolveAutolaris({ row: null, env: {} })).toMatchObject({ key: null, keySource: "none" });
  });
});

describe("maskKey — the only shape of a key that may be logged or shown", () => {
  it("shows the last four characters and nothing else", () => {
    expect(maskKey("abcdefghijklmnop1234")).toBe("…1234");
    expect(maskKey("abcdefghijklmnop1234")).not.toContain("abcd");
  });
  it("shows a dash for nothing and an ellipsis for a key too short to reveal four of", () => {
    expect(maskKey(null)).toBe("—");
    expect(maskKey("")).toBe("—");
    expect(maskKey("   ")).toBe("—");
    expect(maskKey("abc123")).toBe("…");
  });
});

describe("getProviderConfig — injectable loader with a 60 s in-process cache", () => {
  const saved = { ...process.env };
  beforeEach(() => {
    process.env.AUTOLARIS_API_KEY = "env-al-key-0000";
    setProviderConfigLoader(null);
  });
  afterEach(() => {
    setProviderConfigLoader(null);
    for (const k of ["AUTOLARIS_API_KEY", "AUTOLARIS_BASE", "MENGANTAR_ENV", "MENGANTAR_PARTNER_ID", "MENGANTAR_PARTNER_SECRET"]) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    vi.restoreAllMocks();
  });

  it("with no loader registered resolves from env and caches nothing", async () => {
    const c = await getProviderConfig();
    expect(c.autolaris).toMatchObject({ key: "env-al-key-0000", keySource: "env" });
    expect(c.shipping).toBe("mengantar");
    expect(_providerConfigCacheForTests()).toEqual({ cached: false, hasLoader: false });
  });

  it("calls the loader once inside the TTL and again after it", async () => {
    const loader = vi.fn(async () => ({ autolaris: { key: "al-db-key-1234" }, mengantar: null }));
    setProviderConfigLoader(loader);
    const t0 = 1_000_000;
    const a = await getProviderConfig({ now: t0 });
    expect(a.autolaris).toMatchObject({ key: "al-db-key-1234", keySource: "db" });
    await getProviderConfig({ now: t0 + PROVIDER_CONFIG_TTL_MS - 1 });
    expect(loader).toHaveBeenCalledTimes(1);
    await getProviderConfig({ now: t0 + PROVIDER_CONFIG_TTL_MS });
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("getProviderRows serves the SAME cached rows (0137: the webhook secret costs no DB read per request)", async () => {
    const loader = vi.fn(async () => ({ autolaris: null, mengantar: { productionWebhookSecret: "wh-prod-secret-0001" } }));
    setProviderConfigLoader(loader);
    const t0 = 2_000_000;
    const r1 = await getProviderRows({ now: t0 });
    const r2 = await getProviderRows({ now: t0 + 1000 });
    expect(loader).toHaveBeenCalledTimes(1);
    expect(mengantarWebhookSecret(r1?.mengantar, "production")).toBe("wh-prod-secret-0001");
    expect(mengantarWebhookSecret(r2?.mengantar, "sandbox")).toBeNull();
  });

  it("invalidateProviderConfig forces the next call back to the loader", async () => {
    const loader = vi.fn(async () => ({ autolaris: { key: "al-row-key-1" } }));
    setProviderConfigLoader(loader);
    await getProviderConfig({ now: 5 });
    invalidateProviderConfig();
    await getProviderConfig({ now: 6 });
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("de-duplicates concurrent loads — one DB round-trip, not one per caller", async () => {
    let resolve!: (v: { autolaris: null }) => void;
    const loader = vi.fn(() => new Promise<{ autolaris: null }>((r) => (resolve = r)));
    setProviderConfigLoader(loader);
    const p = Promise.all([getProviderConfig({ now: 1 }), getProviderConfig({ now: 1 }), getProviderConfig({ now: 1 })]);
    resolve({ autolaris: null });
    await p;
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("falls back to env when the loader THROWS, and does not retry inside the TTL", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const loader = vi.fn(async () => {
      throw new Error("db down");
    });
    setProviderConfigLoader(loader);
    const c = await getProviderConfig({ now: 10 });
    expect(c.autolaris).toMatchObject({ key: "env-al-key-0000", keySource: "env" });
    await getProviderConfig({ now: 11 });
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("providerConfigSync returns env before the first load and the cached row after it", async () => {
    const loader = vi.fn(async () => ({ autolaris: { key: "al-db-key-1234" } }));
    setProviderConfigLoader(loader);
    expect(providerConfigSync().autolaris.keySource).toBe("env");
    await new Promise((r) => setTimeout(r, 0));
    expect(providerConfigSync().autolaris).toMatchObject({ key: "al-db-key-1234", keySource: "db" });
  });
});

describe("resolveMengantar — env from MENGANTAR_ENV (sandbox default), partner pair row > env > none", () => {
  const row = { sandboxPartnerId: "row-sbx", sandboxPartnerSecret: "row-sbx-secret", productionPartnerId: "row-prd", productionPartnerSecret: "row-prd-secret" };

  it("defaults to the sandbox origins, and a blank/unknown MENGANTAR_ENV is sandbox too", () => {
    for (const MENGANTAR_ENV of [undefined, "", "staging", " PRODUCTION "]) {
      const c = resolveMengantar({ row: null, env: { MENGANTAR_ENV } });
      expect(c.env).toBe("sandbox");
      expect(c.partnerBase).toBe(MENGANTAR_ORIGINS.sandbox.partner);
      expect(c.publicBase).toBe("https://sandbox.mengantar.com");
    }
  });

  it("production has a Public origin; Partner origin comes from DB (0127)", () => {
    const c = resolveMengantar({ row, env: { MENGANTAR_ENV: "production" } });
    expect(c).toMatchObject({ env: "production", envSource: "env", partnerBase: null, publicBase: "https://api-public.mengantar.com", partnerId: "row-prd", source: "db" });
  });

  it("reads ONLY the active env's row slot — a sandbox secret never signs for production", () => {
    expect(resolveMengantar({ row: { sandboxPartnerId: "a", sandboxPartnerSecret: "b" }, env: { MENGANTAR_ENV: "production" } })).toMatchObject({ partnerId: null, partnerSecret: null, source: "none" });
    expect(resolveMengantar({ row, env: {} })).toMatchObject({ partnerId: "row-sbx", partnerSecret: "row-sbx-secret", source: "db" });
  });

  it("the row slot is a PAIR: half a row falls back to the env pair, never mixes", () => {
    const env = { MENGANTAR_PARTNER_ID: "env-id", MENGANTAR_PARTNER_SECRET: "env-secret" };
    expect(resolveMengantar({ row: { sandboxPartnerId: "row-only-id" }, env })).toMatchObject({ partnerId: "env-id", partnerSecret: "env-secret", source: "env" });
    expect(resolveMengantar({ row: null, env: { MENGANTAR_PARTNER_ID: "env-id" } })).toMatchObject({ partnerId: null, partnerSecret: null, source: "none" });
  });
});

describe("resolveShippingProvider — Mengantar-only (SOM-9)", () => {
  it("always resolves to mengantar regardless of legacy DB rows", () => {
    expect(resolveShippingProvider()).toBe("mengantar");
    expect(resolveShippingProvider({ row: { activeProvider: "legacy" } })).toBe("mengantar");
    expect(resolveShippingProvider({ row: null })).toBe("mengantar");
  });
});

describe("resolveProviderConfig", () => {
  it("resolves Mengantar partner credentials and always sets shipping = mengantar", () => {
    const c = resolveProviderConfig({ autolaris: null, mengantar: { sandboxPartnerId: "p", sandboxPartnerSecret: "secret-1234" } }, {});
    expect(c.mengantar).toMatchObject({ partnerId: "p", source: "db" });
    expect(c.shipping).toBe("mengantar");
    expect(maskKey(c.mengantar.partnerSecret)).toBe("…1234");
  });
});

describe("normaliseMengantarOrigin — only https://<host>.mengantar.com", () => {
  it.each([
    ["https://partner.mengantar.com", "https://partner.mengantar.com"],
    ["  HTTPS://Partner.Mengantar.com/  ", "https://partner.mengantar.com"],
    ["https://a-b.c.mengantar.com", "https://a-b.c.mengantar.com"],
  ])("accepts %s", (raw, want) => expect(normaliseMengantarOrigin(raw)).toBe(want));

  it.each([
    "", "   ", null, undefined,
    "http://partner.mengantar.com",
    "https://partner.mengantar.com/api",
    "https://partner.mengantar.com:8443",
    "https://partner.mengantar.com?x=1",
    "https://partner.mengantar.com#x",
    "https://user:pw@partner.mengantar.com",
    "https://mengantar.com.evil.example",
    "https://evilmengantar.com",
    "https://mengantar.com",
    "partner.mengantar.com",
    "javascript:alert(1)",
  ])("refuses %s", (raw) => expect(normaliseMengantarOrigin(raw as string)).toBeNull());
});

describe("resolveMengantar — production Partner origin from the row (0127)", () => {
  const creds = { productionPartnerId: "row-prd", productionPartnerSecret: "row-prd-secret" };
  it("fills production's null origin from the row, normalised", () => {
    const c = resolveMengantar({ row: { ...creds, productionPartnerOrigin: " https://Partner.mengantar.com/ " }, env: { MENGANTAR_ENV: "production" } });
    expect(c.partnerBase).toBe(MENGANTAR_ORIGINS.production.partner ?? "https://partner.mengantar.com");
  });
  it("a row value that fails validation is ignored (never a guessed host)", () => {
    const c = resolveMengantar({ row: { ...creds, productionPartnerOrigin: "https://mengantar.com.evil.example" }, env: { MENGANTAR_ENV: "production" } });
    expect(c.partnerBase).toBe(MENGANTAR_ORIGINS.production.partner);
  });
  it("sandbox never reads the production origin column", () => {
    const c = resolveMengantar({ row: { productionPartnerOrigin: "https://other.mengantar.com" }, env: { MENGANTAR_ENV: "sandbox" } });
    expect(c.partnerBase).toBe(MENGANTAR_ORIGINS.sandbox.partner);
  });
});
