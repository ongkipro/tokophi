import "server-only";
import { createHash, createSign } from "node:crypto";
import { classify, sanitize } from "./capi-sanitize";
import type { SendResult, ServerEvent, ProbeResult } from "./capi";

// Google Ads conversions from the SERVER (TRACK-ENGINE T1, owner 2026-12-20) — Google's Data Manager API.
//
// WHY: Google Ads used to receive a store's purchase from the browser tag only. A shopper whose browser
// blocked gtag (or who closed the tab before it loaded) was a sale Google Ads never saw, while Meta and
// TikTok already had a server copy. This sends the SAME purchase from the order row.
//
// CONTRACT (read 2026-12-20 from developers.google.com/data-manager/api):
//   • `POST https://datamanager.googleapis.com/v1/events:ingest`, OAuth scope
//     `https://www.googleapis.com/auth/datamanager`, service accounts supported.
//   • Destination = `operatingAccount {accountType: GOOGLE_ADS, accountId: <10-digit customer id>}` +
//     `productDestinationId` = the conversion action id, which must be a Website-source action.
//   • As an additional data source for the tag, `transactionId` is REQUIRED and is what Google
//     de-duplicates on. The storefront tag sends `transaction_id: order.number`
//     (MarketingPixels.astro), so this sends `orderNumber` — change one and every sale counts twice.
//   • On a matched transaction, value + currency override the tag's; userData only supplements a tag
//     that captured none; gclid is ignored. Unmatched → a new conversion attributed by the identifiers.
//   • `userIdentifiers` hashed SHA-256, request-level `encoding: HEX`; phone E.164 (`+62…`), email
//     trimmed + lowercased (and Gmail dots removed, the same rule `capi.ts` applies for GA4).
//
// ONE platform credential: TokoΦ's own service account (`GOOGLE_ADS_DM_CREDENTIALS`, JSON or base64 of
// it). The SELLER grants it access by adding its email as a user on their Ads account — no seller
// OAuth and no token stored per store. Unset env = dormant: nothing is queued (tracking-events.ts).

const INGEST_URL = "https://datamanager.googleapis.com/v1/events:ingest";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/datamanager";
const TIMEOUT_MS = 10_000;

type ServiceAccount = { client_email: string; private_key: string };

/** The platform service account, or null when the feature is not set up on this deployment. */
export function adsCredentials(): ServiceAccount | null {
  const raw = (process.env.GOOGLE_ADS_DM_CREDENTIALS ?? "").trim();
  if (!raw) return null;
  try {
    const json = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    const sa = JSON.parse(json) as Partial<ServiceAccount>;
    // A placeholder (`""`) is "not set up", not a key that fails every order on attempt 1.
    if (typeof sa.client_email !== "string" || !sa.client_email.includes("@")) return null;
    if (typeof sa.private_key !== "string" || !sa.private_key.includes("PRIVATE KEY")) return null;
    return { client_email: sa.client_email, private_key: sa.private_key };
  } catch {
    return null;
  }
}

/** The address a Seller adds as a user on their Google Ads account. Public — it is an email, not a key. */
export function adsServiceAccountEmail(): string | null {
  return adsCredentials()?.client_email ?? null;
}

/** Customer id as Google wants it: 10 digits, no hyphens. `null` = not a customer id. */
export function normalizeAdsCustomerId(raw: string): string | null {
  const d = raw.replace(/[\s-]/g, "");
  return /^\d{10}$/.test(d) ? d : null;
}

/** Conversion action id (the `ctId` in the Ads UI): digits only. */
export function normalizeConversionActionId(raw: string): string | null {
  const d = raw.trim();
  return /^\d{3,20}$/.test(d) ? d : null;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function hashEmail(v?: string | null): string | null {
  let e = (v ?? "").trim().toLowerCase().replace(/\s+/g, "");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return null; // "@" or "buyer@" would hash to a digest that matches no one
  const at = e.lastIndexOf("@");
  const domain = e.slice(at + 1);
  if (domain === "gmail.com" || domain === "googlemail.com") e = `${e.slice(0, at).replace(/\./g, "")}@${domain}`;
  return sha256(e);
}

/** E.164 with the `+`. Stored phones are canonical `62…` (`normalizePhone`); a stray `08…` is mapped too. */
function hashPhone(v?: string | null): string | null {
  let d = (v ?? "").replace(/\D/g, "");
  if (d.startsWith("0")) d = `62${d.slice(1)}`;
  if (d.length < 8) return null;
  return sha256(`+${d}`);
}

/** The request body. Pure, so the field contract is tested without a network (google-ads-server.test.ts). */
export function adsIngestBody(args: { customerId: string; conversionActionId: string; event: ServerEvent; validateOnly?: boolean }) {
  const { event } = args;
  const ids: { emailAddress?: string; phoneNumber?: string }[] = [];
  const email = hashEmail(event.identity?.email);
  const phone = hashPhone(event.identity?.phone);
  if (email) ids.push({ emailAddress: email });
  if (phone) ids.push({ phoneNumber: phone });
  const adIdentifiers: Record<string, string> = {};
  if (event.client?.gclid) adIdentifiers.gclid = event.client.gclid;
  if (event.client?.gbraid) adIdentifiers.gbraid = event.client.gbraid;
  return {
    destinations: [{ operatingAccount: { accountType: "GOOGLE_ADS", accountId: args.customerId }, productDestinationId: args.conversionActionId }],
    encoding: "HEX",
    ...(args.validateOnly ? { validateOnly: true } : {}),
    events: [
      {
        transactionId: event.orderNumber,
        eventTimestamp: new Date(event.eventTime * 1000).toISOString(),
        eventSource: "WEB",
        // GOODS, like every other destination (owner ruling 2026-08-24) and like the browser tag's
        // `conversion` value — a different number here would OVERRIDE the tag's on the matched sale.
        conversionValue: event.goods,
        currency: event.currency,
        ...(Object.keys(adIdentifiers).length ? { adIdentifiers } : {}),
        ...(ids.length ? { userData: { userIdentifiers: ids } } : {}),
      },
    ],
  };
}

// ── Access token: the documented service-account JWT bearer flow, cached until shortly before expiry ──
let cached: { token: string; exp: number; who: string } | null = null;

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

async function accessToken(sa: ServiceAccount): Promise<{ token: string } | { error: string; retryable: boolean }> {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.who === sa.client_email && cached.exp - 60 > now) return { token: cached.token };
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }));
  let signature: string;
  try {
    signature = b64url(createSign("RSA-SHA256").update(`${header}.${claim}`).sign(sa.private_key));
  } catch {
    return { error: "Kunci service account Google tidak terbaca.", retryable: false };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${header}.${claim}.${signature}` }),
      signal: ctrl.signal,
    });
    const text = await res.text();
    if (!res.ok) return { error: sanitize(`token ${res.status}: ${text}`), retryable: res.status >= 500 || res.status === 429 };
    let j: { access_token?: string; expires_in?: number };
    try {
      j = JSON.parse(text);
    } catch {
      // Never surface the parser's message: it quotes the body, and the body is a bearer token.
      return { error: "token response not JSON", retryable: true };
    }
    if (!j.access_token) return { error: "token response without access_token", retryable: true };
    cached = { token: j.access_token, exp: now + Number(j.expires_in ?? 3600), who: sa.client_email };
    return { token: j.access_token };
  } catch (err) {
    return { error: sanitize(err instanceof Error ? err.message : "network error"), retryable: true };
  } finally {
    clearTimeout(timer);
  }
}

async function ingest(body: unknown): Promise<SendResult> {
  const sa = adsCredentials();
  // Retryable: the env can be briefly absent (a deploy), and a held row must not die for it. If it
  // stays unset the row backs off to dead_letter like any other failure.
  if (!sa) return { ok: false, retryable: true, errorCode: "not_configured", errorMessage: "Google Ads server belum disiapkan di TokoΦ." };
  const t = await accessToken(sa);
  if ("error" in t) return { ok: false, retryable: t.retryable, errorCode: "auth", errorMessage: t.error };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(INGEST_URL, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${t.token}` },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = (await res.text()).slice(0, 2000);
    if (res.status === 401) {
      // An expired/revoked token: drop it and retry — the next tick mints a fresh one.
      cached = null;
      return { ok: false, retryable: true, errorCode: "auth", errorMessage: "Token Google kedaluwarsa, dicoba lagi." };
    }
    if (res.status === 403) {
      // The usual cause by far: the Seller has not added TokoΦ's service account to the Ads account yet.
      return {
        ok: false,
        retryable: false,
        errorCode: "permission",
        errorMessage: "Google Ads menolak akses. Tambahkan email service account TokoΦ sebagai pengguna di akun Google Ads Anda.",
      };
    }
    return classify(res.status, text);
  } catch (err) {
    return { ok: false, retryable: true, errorCode: "network", errorMessage: sanitize(err instanceof Error ? err.message : "network error") };
  } finally {
    clearTimeout(timer);
  }
}

export async function sendGoogleAdsPurchase(args: { customerId: string; conversionActionId: string; event: ServerEvent }): Promise<SendResult> {
  const body = adsIngestBody(args);
  // Google requires at least one identifier; with none the event is refused, every time.
  const ev = body.events[0];
  // No transaction id = Google cannot match it to the tag's conversion and counts the sale TWICE.
  if (!args.event.orderNumber) return { ok: false, retryable: false, errorCode: "no_transaction_id", errorMessage: "Kiriman tanpa nomor pesanan." };
  // GOODS only. A missing goods figure is refused, never replaced by the all-in total.
  if (typeof args.event.goods !== "number" || !Number.isFinite(args.event.goods)) return { ok: false, retryable: false, errorCode: "no_value", errorMessage: "Kiriman tanpa nilai barang." };
  if (!ev.adIdentifiers && !ev.userData) return { ok: false, retryable: false, errorCode: "no_identifiers", errorMessage: "Pesanan tanpa email, no. HP, atau klik iklan Google." };
  return ingest(body);
}

/** "Tes koneksi": a `validateOnly` request — Google checks access and the destination, records nothing. */
export async function probeGoogleAds(customerId: string, conversionActionId: string): Promise<ProbeResult> {
  const event: ServerEvent = {
    eventName: "Purchase",
    eventId: "probe",
    eventTime: Math.floor(Date.now() / 1000),
    value: 1,
    goods: 1,
    currency: "IDR",
    contentIds: [],
    numItems: 1,
    orderNumber: "TOKOPHI-TEST",
    identity: { phone: "6281234567890" },
  };
  const res = await ingest(adsIngestBody({ customerId, conversionActionId, event, validateOnly: true }));
  if (res.ok) return { ok: true, message: "Terhubung. Google Ads menerima format kiriman dari TokoΦ." };
  return { ok: false, message: res.errorMessage || res.errorCode || "Google Ads menolak permintaan." };
}
