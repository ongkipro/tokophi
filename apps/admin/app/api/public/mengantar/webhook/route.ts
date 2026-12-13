import { after, NextResponse } from "next/server";
import { markMengantarWebhook } from "@tokophi/db/provider-config";
import { getProviderRows, mengantarWebhookSecret, resolveMengantar } from "@tokophi/lib/provider-config";
import { readPublicBody } from "@/lib/public-guard";
import { MG_WEBHOOK_MAX_BYTES, parseMengantarWebhook, verifyMengantarWebhook } from "@tokophi/lib/mengantar-webhook";
import { refreshMengantarFromWebhook } from "@/lib/mengantar-tracking";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Mengantar PARTNER webhook (0137, partner docs 2.1/2.2): one URL for every seller TokoΦ registered.
//
// Dormant until an owner stores the environment's Webhook Secret in Super Admin (Pengiriman → Kurir & COD):
// without it the route answers 404 and does nothing. With it:
//   · the delivery must come from OUR environment (`x-environment: sandbox` only on a sandbox deployment);
//   · `x-signature` = HMAC-SHA256 of `${x-timestamp}.${raw body}` with the Webhook Secret, constant-time,
//     timestamp within 5 minutes — the secret is the ONLY thing separating a real update from a forged one;
//   · a test delivery (`x-webhook-test: true`) is verified and acknowledged, never acted on;
//   · a real one is acknowledged FIRST (Mengantar waits 5 s, no redirects) and processed in `after()`: the
//     order is PULLED with the seller's own key through the tracking writer (`refreshMengantarFromWebhook`).
//     The body's status is never written, so duplicates and out-of-order deliveries change nothing.
// Polling (`cron/tracking`) stays the reconciliation path — Mengantar does not resend a failed delivery.
// No body field ever reaches a log beyond the order reference and the outcome.

const empty = (status: number) => new NextResponse(null, { status });

// The "last delivery" stamp is for a human looking at Super Admin, not an audit trail: one write per
// kind per minute per process is plenty, and a burst of status changes does not hammer the singleton row.
const MARK_EVERY_MS = 60_000;
const lastMark = new Map<string, number>();
async function mark(kind: "test" | "update" | "unmatched") {
  const now = Date.now();
  if (kind !== "test" && now - (lastMark.get(kind) ?? 0) < MARK_EVERY_MS) return;
  lastMark.set(kind, now);
  await markMengantarWebhook(kind);
}

export async function POST(req: Request) {
  // Streamed with a hard cap (chunked bodies too), never `req.text()` on an unbounded stream.
  const body0 = await readPublicBody(req, {}, MG_WEBHOOK_MAX_BYTES);
  if (body0.res) return empty(413);
  const raw = body0.text;

  // The secret comes from the 60 s provider cache: an unauthenticated request costs an HMAC, not a DB read.
  const rows = await getProviderRows();
  const env = resolveMengantar({ row: rows?.mengantar, env: { MENGANTAR_ENV: process.env.MENGANTAR_ENV } }).env;
  const secret = mengantarWebhookSecret(rows?.mengantar, env);
  if (!secret) return empty(404);

  const fromSandbox = req.headers.get("x-environment")?.trim().toLowerCase() === "sandbox";
  if (fromSandbox !== (env === "sandbox")) {
    console.warn("[mengantar/webhook] refused: delivery environment does not match", `server=${env} sandboxHeader=${fromSandbox}`);
    return empty(400);
  }

  const check = verifyMengantarWebhook({ secret, rawBody: raw, timestamp: req.headers.get("x-timestamp"), signature: req.headers.get("x-signature") });
  if (!check.ok) {
    console.warn("[mengantar/webhook] refused:", check.reason);
    return empty(401);
  }

  if (req.headers.get("x-webhook-test")?.trim().toLowerCase() === "true") {
    await mark("test");
    console.log("[mengantar/webhook] test delivery verified");
    return empty(200);
  }

  const body = parseMengantarWebhook(raw);
  if (!body) {
    console.warn("[mengantar/webhook] refused: signed body without a seller or an order reference");
    return empty(400);
  }

  after(async () => {
    try {
      const r = await refreshMengantarFromWebhook({ env, sellerId: body.sellerId, externalUserId: body.externalUserId, orderId: body.orderId, cnoteNo: body.cnoteNo });
      await mark(r.matched ? "update" : "unmatched");
      console.log(
        "[mengantar/webhook]",
        `order=${JSON.stringify(body.orderId ?? body.cnoteNo)} status=${JSON.stringify(body.statusCategory)} matched=${r.matched}${r.reason ? ` reason=${r.reason}` : ""}${r.summary ? ` advanced=${r.summary.advanced} awb=${r.summary.awbFilled}` : ""}`,
      );
    } catch (err) {
      console.error("[mengantar/webhook] refresh failed", err instanceof Error ? err.name : err);
    }
  });
  return empty(200);
}
