import { NextResponse } from "next/server";
import { rateLimit } from "@tokophi/lib/cache";
import { clientIp } from "@/lib/public-guard";
import { mcpIssuer } from "./config";

/**
 * Shared HTTP shape for the Seller MCP metadata, OAuth and MCP routes.
 *
 * CORS is `*` WITHOUT credentials: these endpoints carry no cookie and grant nothing by being reachable from a
 * page (every secret travels in the body or the Authorization header). Browser-based clients such as MCP
 * Inspector need it; the consent page `/oauth/authorize` is NOT one of these routes and sends no CORS at all.
 */
export const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, MCP-Protocol-Version",
  "Access-Control-Expose-Headers": "WWW-Authenticate",
};

/** RFC 6749 §5.1: token responses MUST NOT be cached. */
const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" };

export function notFound(): NextResponse {
  return new NextResponse(null, { status: 404 });
}

/** The issuer, or a 404 response while MCP is dormant (`MCP_ISSUER` unset or invalid). */
export function issuerOr404(): { issuer: string } | { response: NextResponse } {
  const issuer = mcpIssuer();
  return issuer ? { issuer } : { response: notFound() };
}

export function json(body: unknown, status = 200, extra: Record<string, string> = {}): NextResponse {
  return NextResponse.json(body, { status, headers: { ...CORS, ...NO_STORE, ...extra } });
}

export function preflight(): NextResponse {
  return new NextResponse(null, { status: 204, headers: CORS });
}

/** Per-IP limit; `bucket` is in the strict (fail-closed) list of @tokophi/lib/rate-limit. */
export function limited(req: Request, bucket: "mcp_token" | "mcp_register" | "mcp_revoke", limit: number, windowMs: number): NextResponse | null {
  const r = rateLimit(`${bucket}:${clientIp(req)}`, limit, windowMs);
  if (r.ok) return null;
  return json(
    { error: "temporarily_unavailable", error_description: "too many requests" },
    429,
    { "Retry-After": String(Math.ceil(r.retryAfterMs / 1000)) },
  );
}

/** Largest OAuth request body we read. A token or registration request is well under 4 KB. */
export const MAX_OAUTH_BODY = 16 * 1024;

/**
 * The body as text, refused past `max` BYTES: counted on the wire while streaming, so neither a missing/false
 * `Content-Length` (chunked) nor multi-byte characters can carry more than `max` into memory. null = too large.
 */
export async function readBounded(req: Request, max: number): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/** An OAuth request body, or null when it is too large. */
export const readCapped = (req: Request): Promise<string | null> => readBounded(req, MAX_OAUTH_BODY);
