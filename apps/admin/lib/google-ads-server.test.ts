import { createHash, generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ServerEvent } from "./capi";

// TRACK-ENGINE T1 — Google Ads from the server via the Data Manager API. The contract this pins (read
// 2026-12-20 from developers.google.com/data-manager/api): POST …/v1/events:ingest; destination =
// GOOGLE_ADS customer id + productDestinationId; `transactionId` = the order number the storefront tag
// sends as `transaction_id` (Google de-duplicates on it); identifiers SHA-256 hex with `encoding: HEX`;
// phone E.164 with the `+`; value = GOODS (owner ruling 2026-08-24).
vi.mock("server-only", () => ({}));

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const SA = { client_email: "tokophi-ads@example-project.iam.gserviceaccount.com", private_key: privateKey };

const event = (over: Partial<ServerEvent> = {}): ServerEvent => ({
  eventName: "Purchase",
  eventId: "purchase:TP-1001",
  eventTime: Date.UTC(2026, 11, 20, 7, 0, 0) / 1000,
  value: 295600,
  goods: 280000,
  currency: "IDR",
  contentIds: ["12-1"],
  numItems: 1,
  orderNumber: "TP-1001",
  identity: { email: " Budi.Santoso@Gmail.com ", phone: "6281234567890" },
  client: { gclid: "Cj0KCQ-gclid", gbraid: "GB-1" },
  ...over,
});

let mod: typeof import("./google-ads-server");
beforeEach(async () => {
  vi.resetModules();
  process.env.GOOGLE_ADS_DM_CREDENTIALS = JSON.stringify(SA);
  mod = await import("./google-ads-server");
});
afterEach(() => {
  delete process.env.GOOGLE_ADS_DM_CREDENTIALS;
  vi.unstubAllGlobals();
});

describe("adsIngestBody", () => {
  it("builds the documented destination and event, deduplicated on the order number", () => {
    const b = mod.adsIngestBody({ customerId: "1234567890", conversionActionId: "987654321", event: event() });
    expect(b.destinations).toEqual([{ operatingAccount: { accountType: "GOOGLE_ADS", accountId: "1234567890" }, productDestinationId: "987654321" }]);
    expect(b.encoding).toBe("HEX");
    expect("validateOnly" in b).toBe(false);
    const e = b.events[0];
    expect(e.transactionId).toBe("TP-1001");
    expect(e.eventTimestamp).toBe("2026-12-20T07:00:00.000Z");
    expect(e.eventSource).toBe("WEB");
    expect(e.conversionValue).toBe(280000); // goods, not the 295.600 total
    expect(e.currency).toBe("IDR");
    expect(e.adIdentifiers).toEqual({ gclid: "Cj0KCQ-gclid", gbraid: "GB-1" });
    expect(e.userData?.userIdentifiers).toEqual([{ emailAddress: sha("budisantoso@gmail.com") }, { phoneNumber: sha("+6281234567890") }]);
  });

  it("maps a stray 08… phone to +62, and omits what it does not have", () => {
    const b = mod.adsIngestBody({ customerId: "1234567890", conversionActionId: "1", event: event({ identity: { phone: "0812-3456-7890" }, client: {} }) });
    const e = b.events[0];
    expect(e.userData?.userIdentifiers).toEqual([{ phoneNumber: sha("+6281234567890") }]);
    expect(e.adIdentifiers).toBeUndefined();
  });

});

describe("ids and credentials", () => {
  it("normalises a customer id to 10 digits and refuses anything else", () => {
    expect(mod.normalizeAdsCustomerId("123-456-7890")).toBe("1234567890");
    expect(mod.normalizeAdsCustomerId(" 1234567890 ")).toBe("1234567890");
    for (const bad of ["12345", "AW-123456789", "123-456-78901", ""]) expect(mod.normalizeAdsCustomerId(bad)).toBeNull();
    expect(mod.normalizeConversionActionId("6543210987")).toBe("6543210987");
    for (const bad of ["AbC-D_ef", "12", "", "1 2 3"]) expect(mod.normalizeConversionActionId(bad)).toBeNull();
  });

  it("reads the service account as JSON or base64, and is dormant otherwise", async () => {
    expect(mod.adsServiceAccountEmail()).toBe(SA.client_email);
    process.env.GOOGLE_ADS_DM_CREDENTIALS = Buffer.from(JSON.stringify(SA)).toString("base64");
    expect(mod.adsCredentials()?.client_email).toBe(SA.client_email);
    for (const v of ["", "not json", JSON.stringify({ client_email: "x" })]) {
      process.env.GOOGLE_ADS_DM_CREDENTIALS = v;
      expect(mod.adsCredentials()).toBeNull();
    }
  });
});

describe("sendGoogleAdsPurchase", () => {
  function stubFetch(ingestStatus: number) {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        if (url === "https://oauth2.googleapis.com/token") return new Response(JSON.stringify({ access_token: "ya29.test", expires_in: 3600 }), { status: 200 });
        return new Response(ingestStatus === 200 ? JSON.stringify({ requestId: "r1" }) : "{}", { status: ingestStatus });
      }),
    );
    return calls;
  }

  it("signs a JWT for the datamanager scope and posts the body with the bearer token", async () => {
    const calls = stubFetch(200);
    const r = await mod.sendGoogleAdsPurchase({ customerId: "1234567890", conversionActionId: "987654321", event: event() });
    expect(r).toEqual({ ok: true, retryable: false });
    expect(calls.map((c) => c.url)).toEqual(["https://oauth2.googleapis.com/token", "https://datamanager.googleapis.com/v1/events:ingest"]);
    const form = new URLSearchParams(String(calls[0].init.body));
    expect(form.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
    const claim = JSON.parse(Buffer.from(form.get("assertion")!.split(".")[1], "base64url").toString());
    expect(claim).toMatchObject({ iss: SA.client_email, scope: "https://www.googleapis.com/auth/datamanager", aud: "https://oauth2.googleapis.com/token" });
    expect((calls[1].init.headers as Record<string, string>).authorization).toBe("Bearer ya29.test");
    expect(JSON.parse(String(calls[1].init.body)).events[0].transactionId).toBe("TP-1001");
    // The token is cached: a second send is one request, not two.
    await mod.sendGoogleAdsPurchase({ customerId: "1234567890", conversionActionId: "987654321", event: event() });
    expect(calls).toHaveLength(3);
  });

  it("names a missing Ads-account grant, and does not retry it", async () => {
    stubFetch(403);
    const r = await mod.sendGoogleAdsPurchase({ customerId: "1234567890", conversionActionId: "1", event: event() });
    expect(r).toMatchObject({ ok: false, retryable: false, errorCode: "permission" });
  });

  it("retries an expired token (401) with a fresh one instead of dead-lettering", async () => {
    stubFetch(401);
    expect(await mod.sendGoogleAdsPurchase({ customerId: "1234567890", conversionActionId: "1", event: event() })).toMatchObject({ ok: false, retryable: true, errorCode: "auth" });
  });

  it("treats a placeholder credential as not set up", () => {
    process.env.GOOGLE_ADS_DM_CREDENTIALS = JSON.stringify({ client_email: "", private_key: "" });
    expect(mod.adsCredentials()).toBeNull();
  });

  it("retries a provider outage, dead-letters a bad request", async () => {
    stubFetch(503);
    expect(await mod.sendGoogleAdsPurchase({ customerId: "1234567890", conversionActionId: "1", event: event() })).toMatchObject({ ok: false, retryable: true });
    vi.unstubAllGlobals();
    stubFetch(400);
    expect(await mod.sendGoogleAdsPurchase({ customerId: "1234567890", conversionActionId: "1", event: event() })).toMatchObject({ ok: false, retryable: false });
  });

  it("refuses an event with no identifier without calling Google", async () => {
    const calls = stubFetch(200);
    const r = await mod.sendGoogleAdsPurchase({ customerId: "1234567890", conversionActionId: "1", event: event({ identity: {}, client: {} }) });
    expect(r).toMatchObject({ ok: false, retryable: false, errorCode: "no_identifiers" });
    expect(calls).toHaveLength(0);
  });

  it("refuses a row with no goods figure or no order number instead of guessing", async () => {
    const calls = stubFetch(200);
    // The all-in total would OVERRIDE the tag's goods value; a missing transactionId counts the sale twice.
    expect(await mod.sendGoogleAdsPurchase({ customerId: "1234567890", conversionActionId: "1", event: event({ goods: undefined }) })).toMatchObject({ ok: false, errorCode: "no_value" });
    expect(await mod.sendGoogleAdsPurchase({ customerId: "1234567890", conversionActionId: "1", event: event({ orderNumber: undefined }) })).toMatchObject({ ok: false, errorCode: "no_transaction_id" });
    expect(calls).toHaveLength(0);
  });

  it("is a clean not_configured result when the deployment has no service account", async () => {
    delete process.env.GOOGLE_ADS_DM_CREDENTIALS;
    const calls = stubFetch(200);
    const r = await mod.sendGoogleAdsPurchase({ customerId: "1234567890", conversionActionId: "1", event: event() });
    // Retryable: the env can be briefly absent during a deploy; a held row must not die for it.
    expect(r).toMatchObject({ ok: false, retryable: true, errorCode: "not_configured" });
    expect(calls).toHaveLength(0);
  });
});
