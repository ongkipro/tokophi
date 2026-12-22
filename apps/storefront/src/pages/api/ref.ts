// An affiliate link was opened (F-A20). Sent once per tab session and link by the `?ref=` capture script in
// components/MarketingPixels.astro. It adds 1 to a daily counter and stores nothing about the visitor. It never
// decides who is credited: that happens in the order route. Same rules as api/track.ts: tenant from the Host header,
// bots and floods dropped quietly, and a failure is never shown to the shopper.
import type { APIRoute } from "astro";
import { db } from "@tokophi/db";
import { countAffiliateClick } from "../../lib/affiliate-click";
import { clientIp, isBot, rateLimit } from "../../lib/visitor-gate";

const quiet = () => new Response(null, { status: 204 });
const MAX_BODY = 2_048;

export const POST: APIRoute = async ({ request, locals, clientAddress }) => {
  if (!locals.store || isBot(request.headers.get("user-agent") ?? "")) return quiet();
  if (!rateLimit(`ref:${clientIp(request, clientAddress)}`)) return quiet();
  if (Number(request.headers.get("content-length") ?? "0") > MAX_BODY) return quiet();
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return quiet();
    const body: unknown = JSON.parse(raw);
    if (body && typeof body === "object") await countAffiliateClick(db, locals.store.id, body);
  } catch (err) {
    if (!(err instanceof SyntaxError)) console.error("[ref] count failed", err);
  }
  return quiet();
};

export const GET: APIRoute = () => new Response("Method Not Allowed", { status: 405 });
