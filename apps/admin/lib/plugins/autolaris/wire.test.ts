import { describe, expect, it } from "vitest";
import { isAutolarisAuthError } from "@tokophi/lib/autolaris";
import {
  pluginPayCallbackUrl,
  signPayCallbackRef,
  signPluginCallbackRef,
  verifyPayCallbackRef,
  verifyPluginCallbackRef,
} from "@tokophi/lib/pay-callback";
import {
  autolarisPluginBase,
  classifyPluginAdvice,
  extractAutolarisCallbackFields,
  filterOnlineChannels,
  isValidStoreHandle,
  mapAutolarisPaymentMethod,
  maskAutolarisKey,
  normalizeAutolarisApiKey,
  parseAutolarisCallbackOutcome,
  readAvailableChannels,
  readEnabledChannels,
  reconcileEnabledChannels,
  redactAutolaris,
  sanitizePhoneDigits,
} from "./wire";

describe("autolaris plugin wire helpers (SOM-4)", () => {
  it("normalizes and masks API keys safely without leaking secrets", () => {
    expect(normalizeAutolarisApiKey("  al_live_secret_987654321  ")).toBe("al_live_secret_987654321");
    expect(normalizeAutolarisApiKey("short")).toBeNull();
    expect(normalizeAutolarisApiKey("has space inside")).toBeNull();
    expect(normalizeAutolarisApiKey("line1\nline2")).toBeNull();
    expect(normalizeAutolarisApiKey(null)).toBeNull();

    expect(maskAutolarisKey("al_live_secret_9876")).toBe("9876");
    expect(redactAutolaris("Auth failed for al_live_secret_9876 on server", "al_live_secret_9876")).toBe(
      "Auth failed for [REDACTED] on server",
    );
  });

  it("validates HTTPS base URL and falls back to production H2H host", () => {
    expect(autolarisPluginBase(undefined)).toBe("https://api-h2h.autolaris.com");
    expect(autolarisPluginBase("https://sandbox-h2h.autolaris.com/")).toBe("https://sandbox-h2h.autolaris.com");
    expect(autolarisPluginBase("http://insecure.example")).toBe("https://api-h2h.autolaris.com");
    expect(autolarisPluginBase("not-a-url")).toBe("https://api-h2h.autolaris.com");
  });

  it("filters out COD while preserving all online channels including unknown codes", () => {
    const out = filterOnlineChannels([
      { code: "COD", providerName: "COD", feeType: "flat", feeValue: 0, rawAdmin: "0.0", rawTipeAdmin: "fix" },
      { code: "QRIS", providerName: "QRIS", feeType: "pct", feeValue: 0.007, rawAdmin: "0.7", rawTipeAdmin: "persen" },
      { code: "VABCA", providerName: "Bank BCA", feeType: "flat", feeValue: 6500, rawAdmin: "6500", rawTipeAdmin: "fix" },
      { code: "VABARU", providerName: "Bank Baru", feeType: "flat", feeValue: 2500, rawAdmin: "2500", rawTipeAdmin: "fix" },
      { code: "QRIS", providerName: "Duplicate QRIS", feeType: "pct", feeValue: 0.007, rawAdmin: "0.7", rawTipeAdmin: "persen" },
    ]);
    expect(out.map((c) => c.code)).toEqual(["QRIS", "VABCA", "VABARU"]);
    expect(out[1]).toMatchObject({ code: "VABCA", label: "Virtual Account BCA", kind: "va" });
    expect(out[2]).toMatchObject({ code: "VABARU", label: "Bank Baru", kind: "va" });
  });

  it("reconciles enabled channels: all on first connect, preserves switches on later syncs", () => {
    const avail = filterOnlineChannels([
      { code: "QRIS", providerName: "QRIS", feeType: "pct", feeValue: 0.007, rawAdmin: "0.7", rawTipeAdmin: "persen" },
      { code: "VABCA", providerName: "Bank BCA", feeType: "flat", feeValue: 6500, rawAdmin: "6500", rawTipeAdmin: "fix" },
      { code: "VABNI", providerName: "Bank BNI", feeType: "flat", feeValue: 3000, rawAdmin: "3000", rawTipeAdmin: "fix" },
    ]);
    expect(reconcileEnabledChannels(avail, undefined)).toEqual(["QRIS", "VABCA", "VABNI"]);
    expect(reconcileEnabledChannels(avail, ["QRIS", "VABRI"])).toEqual(["QRIS"]);
    expect(reconcileEnabledChannels(avail, [])).toEqual([]);
  });

  it("reads settings JSONB defensively and ignores COD or malformed entries", () => {
    const settings = {
      available_channels: [
        { code: "COD", label: "COD", kind: "va" },
        { code: "QRIS", label: "QRIS", kind: "qris", feeType: "pct", feeValue: 0.007 },
        { code: "VAMANDIRI", label: "Virtual Account Mandiri", kind: "va", feeType: "flat", feeValue: 3000 },
      ],
      enabled_channels: ["QRIS", "COD"],
    };
    expect(readAvailableChannels(settings).map((c) => c.code)).toEqual(["QRIS", "VAMANDIRI"]);
    expect(readEnabledChannels(settings).map((c) => c.code)).toEqual(["QRIS"]);
  });

  it("maps payment methods and callback outcomes strictly (never treats generic/shipping words as paid)", () => {
    expect(mapAutolarisPaymentMethod("QRIS")).toBe("qris");
    expect(mapAutolarisPaymentMethod("OVO")).toBe("ovo");
    expect(mapAutolarisPaymentMethod("GOPAY")).toBe("gopay");
    expect(mapAutolarisPaymentMethod("DANA")).toBe("dana");
    expect(mapAutolarisPaymentMethod("VABCA")).toBe("va");

    expect(parseAutolarisCallbackOutcome("PAID")).toBe("paid");
    expect(parseAutolarisCallbackOutcome("expired")).toBe("expired");
    expect(parseAutolarisCallbackOutcome("FAILED")).toBe("failed");
    expect(parseAutolarisCallbackOutcome("CANCELLED")).toBe("failed");
    for (const ignored of ["PENDING", "SUCCESS", "BERHASIL", "DELIVERED", "TERKIRIM", "", null]) {
      expect(parseAutolarisCallbackOutcome(ignored)).toBeNull();
    }
  });

  it("validates store handle format and classifies AutoLaris auth errors accurately", () => {
    expect(isValidStoreHandle("a1b2c3d4e5f60718293a4b5c")).toBe(true);
    expect(isValidStoreHandle("batiknusantara")).toBe(false);
    expect(isValidStoreHandle("short")).toBe(false);

    expect(isAutolarisAuthError(401, undefined)).toBe(true);
    expect(isAutolarisAuthError(403, undefined)).toBe(true);
    expect(isAutolarisAuthError(200, "Unauthorized.")).toBe(true);
    expect(isAutolarisAuthError(200, "Invalid API key")).toBe(true);
    expect(isAutolarisAuthError(200, "Invalid parameter")).toBe(false);
    expect(isAutolarisAuthError(502, "Bad gateway")).toBe(false);
  });

  it("domain-separates plugin callback signatures from platform signatures and across stores", () => {
    const secret = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    const storeA = "11111111-1111-4111-8111-111111111111";
    const storeB = "22222222-2222-4222-8222-222222222222";
    const ref = "PHI-SOM4-001";

    const pluginSig = signPluginCallbackRef("autolaris", storeA, ref, secret);
    const platformSig = signPayCallbackRef(ref, secret);
    expect(pluginSig).not.toBe(platformSig);

    // Valid for Store A, rejected for Store B and rejected by platform verifier.
    expect(verifyPluginCallbackRef(`${ref}.${pluginSig}`, "autolaris", storeA, secret)).toBe(ref);
    expect(verifyPluginCallbackRef(`${ref}.${pluginSig}`, "autolaris", storeB, secret)).toBeNull();
    expect(verifyPayCallbackRef(`${ref}.${pluginSig}`, secret)).toBeNull();
    expect(verifyPluginCallbackRef(`${ref}.${platformSig}`, "autolaris", storeA, secret)).toBeNull();

    const url = new URL(
      pluginPayCallbackUrl({
        pluginId: "autolaris",
        storeHandle: "a1b2c3d4e5f60718293a4b5c",
        storeId: storeA,
        reffId: ref,
        secret,
        baseUrl: "https://app.tokophi.com",
      }),
    );
    expect(url.pathname).toBe("/api/public/pay/callback/autolaris/a1b2c3d4e5f60718293a4b5c");
    expect(verifyPluginCallbackRef(url.searchParams.get("cb"), "autolaris", storeA, secret)).toBe(ref);
  });

  it("extracts callback fields from both flat and nested { data } payloads and numeric IDs", () => {
    expect(
      extractAutolarisCallbackFields({
        data: { transaction_id: 987654, reference_id: "PHI-001", status: "PAID", total: "150000" },
      }),
    ).toEqual({ trx: "987654", reff: "PHI-001", status: "PAID", amount: "150000" });
    expect(sanitizePhoneDigits("+62 812-3456-7890")).toBe("6281234567890");
    expect(sanitizePhoneDigits("123")).toBeUndefined();
  });

  it("classifies Advice per live repo contract (2d3a937): 00/PAID within expiry only; post-expiry needs manual; 02 stays pending; generic/shipping stays unproven", () => {
    expect(classifyPluginAdvice("00", "PAID", { withinExpiry: true }).outcome).toBe("paid");
    expect(classifyPluginAdvice("00", "PAID", { withinExpiry: false }).outcome).toBe("needs_manual");
    expect(classifyPluginAdvice("02", "PENDING", { withinExpiry: true }).outcome).toBe("pending");
    expect(classifyPluginAdvice("02", "FAILED", { withinExpiry: true }).outcome).toBe("pending");
    for (const bad of ["SUCCESS", "BERHASIL", "DELIVERED", "TERKIRIM", "LUNAS", "SETTLED"]) {
      expect(classifyPluginAdvice("00", bad, { withinExpiry: true }).outcome).toBe("unproven");
    }
  });
});
