import { createHmac, timingSafeEqual } from "node:crypto";

// Mengantar PARTNER webhook (0137) — the pure half: signature check + body parse. The route
// (`apps/admin/app/api/public/mengantar/webhook`) owns I/O; this file owns every decision it can test.
//
// The signature is HMAC-SHA256 (hex) of `${x-timestamp}.${raw body}`, keyed with the partner Webhook
// Secret — the same layout as a seller's own webhook in Mengantar's public docs. Over the RAW body bytes
// exactly as received: re-serialised JSON reorders keys and never matches.

/** A delivery older (or further in the future) than this is refused: a captured request cannot be replayed later. */
export const MG_WEBHOOK_MAX_SKEW_MS = 5 * 60_000;
/** The body is seven short fields; anything far larger is not Mengantar. */
export const MG_WEBHOOK_MAX_BYTES = 16 * 1024;

export type WebhookCheck = { ok: true } | { ok: false; reason: "missing" | "stale" | "signature" };

export function signMengantarWebhook(secret: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

/** Verify one delivery. Constant-time compare; the timestamp must be a millisecond epoch within the skew. */
export function verifyMengantarWebhook(input: {
  secret: string;
  rawBody: string;
  timestamp: string | null;
  signature: string | null;
  now?: number;
}): WebhookCheck {
  const ts = input.timestamp?.trim() ?? "";
  const sig = input.signature?.trim().toLowerCase() ?? "";
  if (!input.secret || !/^\d{10,16}$/.test(ts) || !/^[0-9a-f]{64}$/.test(sig)) return { ok: false, reason: "missing" };
  const expected = Buffer.from(signMengantarWebhook(input.secret, ts, input.rawBody), "hex");
  const got = Buffer.from(sig, "hex");
  // Signature BEFORE freshness: a forged request learns nothing about the clock window.
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return { ok: false, reason: "signature" };
  const now = input.now ?? Date.now();
  if (Math.abs(now - Number(ts)) > MG_WEBHOOK_MAX_SKEW_MS) return { ok: false, reason: "stale" };
  return { ok: true };
}

export type MengantarWebhookBody = {
  cnoteNo: string | null;
  orderId: string | null;
  courier: string | null;
  serviceCode: string | null;
  statusCategory: string | null;
  sellerId: string;
  externalUserId: string | null;
};

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, 128) : null);

/** Parse the JSON body; null when it is not an object carrying a seller and at least one order reference. */
export function parseMengantarWebhook(rawBody: string): MengantarWebhookBody | null {
  let j: unknown;
  try {
    j = JSON.parse(rawBody);
  } catch {
    return null;
  }
  if (!j || typeof j !== "object" || Array.isArray(j)) return null;
  const o = j as Record<string, unknown>;
  const body: MengantarWebhookBody = {
    cnoteNo: str(o.cnote_no),
    orderId: str(o.order_id),
    courier: str(o.courier),
    serviceCode: str(o.service_code),
    statusCategory: str(o.status_category),
    sellerId: str(o.sellerId) ?? "",
    externalUserId: str(o.externalUserId),
  };
  if (!body.sellerId || (!body.cnoteNo && !body.orderId)) return null;
  return body;
}
