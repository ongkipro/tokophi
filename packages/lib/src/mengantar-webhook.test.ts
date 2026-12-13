import { describe, expect, it } from "vitest";
import { MG_WEBHOOK_MAX_SKEW_MS, parseMengantarWebhook, signMengantarWebhook, verifyMengantarWebhook } from "./mengantar-webhook";

// A vector computed OUTSIDE this code (openssl), so the test cannot agree with a bug by construction:
//   echo -n "$T.$B" | openssl dgst -sha256 -hmac 'unit-test-secret'
const SECRET = "unit-test-secret";
const T = "1787548800000";
const B = '{"cnote_no":"JX1","order_id":"MG-1","courier":"JNE","service_code":"REG","status_category":"DELIVERED","sellerId":"s1","externalUserId":"tokophi:store:x"}';
const SIG = "3d2925a088c647d5b904833386e9294cf1cc38b66719ca65280ddec1d96aa559";
const NOW = Number(T) + 1000;

describe("verifyMengantarWebhook", () => {
  it("matches an independently computed HMAC over `${timestamp}.${raw body}`", () => {
    expect(signMengantarWebhook(SECRET, T, B)).toBe(SIG);
    expect(verifyMengantarWebhook({ secret: SECRET, rawBody: B, timestamp: T, signature: SIG, now: NOW })).toEqual({ ok: true });
    expect(verifyMengantarWebhook({ secret: SECRET, rawBody: B, timestamp: T, signature: SIG.toUpperCase(), now: NOW }).ok).toBe(true);
  });
  it("refuses a body that differs by one byte (re-serialised JSON never matches)", () => {
    expect(verifyMengantarWebhook({ secret: SECRET, rawBody: B.replace('"JX1"', '"JX2"'), timestamp: T, signature: SIG, now: NOW })).toEqual({ ok: false, reason: "signature" });
    expect(verifyMengantarWebhook({ secret: SECRET, rawBody: JSON.stringify(JSON.parse(B), null, 1), timestamp: T, signature: SIG, now: NOW }).ok).toBe(false);
  });
  it("refuses another secret, another timestamp, a malformed signature and missing headers", () => {
    expect(verifyMengantarWebhook({ secret: "other", rawBody: B, timestamp: T, signature: SIG, now: NOW }).ok).toBe(false);
    expect(verifyMengantarWebhook({ secret: SECRET, rawBody: B, timestamp: String(Number(T) + 1), signature: SIG, now: NOW }).ok).toBe(false);
    expect(verifyMengantarWebhook({ secret: SECRET, rawBody: B, timestamp: T, signature: "abc", now: NOW })).toEqual({ ok: false, reason: "missing" });
    expect(verifyMengantarWebhook({ secret: SECRET, rawBody: B, timestamp: null, signature: SIG, now: NOW })).toEqual({ ok: false, reason: "missing" });
    expect(verifyMengantarWebhook({ secret: "", rawBody: B, timestamp: T, signature: SIG, now: NOW })).toEqual({ ok: false, reason: "missing" });
  });
  it("refuses a correctly signed but stale (replayed) or far-future delivery", () => {
    expect(verifyMengantarWebhook({ secret: SECRET, rawBody: B, timestamp: T, signature: SIG, now: Number(T) + MG_WEBHOOK_MAX_SKEW_MS + 1 })).toEqual({ ok: false, reason: "stale" });
    expect(verifyMengantarWebhook({ secret: SECRET, rawBody: B, timestamp: T, signature: SIG, now: Number(T) - MG_WEBHOOK_MAX_SKEW_MS - 1 })).toEqual({ ok: false, reason: "stale" });
    expect(verifyMengantarWebhook({ secret: SECRET, rawBody: B, timestamp: T, signature: SIG, now: Number(T) + MG_WEBHOOK_MAX_SKEW_MS }).ok).toBe(true);
  });
});

describe("parseMengantarWebhook", () => {
  it("reads the seven fields", () => {
    expect(parseMengantarWebhook(B)).toEqual({ cnoteNo: "JX1", orderId: "MG-1", courier: "JNE", serviceCode: "REG", statusCategory: "DELIVERED", sellerId: "s1", externalUserId: "tokophi:store:x" });
  });
  it("service_code may be null; one order reference is enough", () => {
    expect(parseMengantarWebhook('{"cnote_no":null,"order_id":"MG-2","service_code":null,"sellerId":"s"}')?.orderId).toBe("MG-2");
  });
  it("is null without a seller, without any order reference, or for non-objects", () => {
    expect(parseMengantarWebhook('{"cnote_no":"X"}')).toBeNull();
    expect(parseMengantarWebhook('{"sellerId":"s"}')).toBeNull();
    expect(parseMengantarWebhook("[1]")).toBeNull();
    expect(parseMengantarWebhook("not json")).toBeNull();
  });
});
