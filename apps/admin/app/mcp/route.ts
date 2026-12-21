import { createMcpHandler, type McpRequestContext } from "@modelcontextprotocol/server";
import { rateLimit } from "@tokophi/lib/cache";
import { CORS, issuerOr404, preflight } from "@/lib/mcp/http";
import { resourceMetadataUrl } from "@/lib/mcp/config";
import { resolveMcpPrincipal, touchGrant, type McpPrincipal } from "@/lib/mcp/principal";
import { buildMcpServer } from "@/lib/mcp/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * The Seller MCP endpoint (plan §3, MCP-4). The SDK's `createMcpHandler` serves BOTH protocol eras statelessly:
 * 2026-07-28 (per-request `_meta`, `server/discover`) and the 2025 `initialize` era through its stateless legacy
 * fallback. Every request gets a fresh server from `serverFor`; no `Mcp-Session-Id` is minted (sessions MUST NOT
 * authenticate); JSON responses only. The SDK validates the protocol headers.
 *
 * In order, before the SDK sees anything:
 *   dormant → 404 · foreign `Origin` → 403 · no/unknown bearer → 401 with the RFC 9728 pointer · over the per-grant
 *   rate → 429 · body over 64 KB or not JSON → 400/413.
 * The tenant comes ONLY from the token (`resolveMcpPrincipal`), never from the body.
 */
const MAX_BODY = 64 * 1024;
const PER_MINUTE = 60;
const PER_DAY = 2000;

const HEADERS = {
  ...CORS,
  "Access-Control-Allow-Headers": "Authorization, Content-Type, MCP-Protocol-Version, Mcp-Method, Mcp-Name, *",
  "Cache-Control": "no-store",
};

function respond(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: {
      ...HEADERS,
      ...(body === null ? {} : { "Content-Type": "application/json" }),
      ...extra,
    },
  });
}

/** A JSON-RPC error with no id (the transport-level refusals the spec allows a body for). */
const rpcError = (code: number, message: string) => ({
  jsonrpc: "2.0",
  error: { code, message },
});

function challenge(issuer: string, invalid: boolean): Response {
  const params = [`resource_metadata="${resourceMetadataUrl(issuer)}"`];
  if (invalid) params.unshift('error="invalid_token"');
  return respond(
    401,
    {
      error: invalid ? "invalid_token" : "unauthorized",
      error_description: invalid ? "the access token is not valid" : "authorization required",
    },
    { "WWW-Authenticate": `Bearer ${params.join(", ")}` },
  );
}

/** `Authorization: Bearer <token>` (scheme case-insensitive, RFC 6750 §2.1); null when absent or malformed. */
export function bearerToken(header: string | null): string | null {
  const m = header?.match(/^Bearer[ ]+([A-Za-z0-9\-._~+/]+=*)$/i);
  return m ? m[1] : null;
}

/** The Origin header is absent (server-to-server clients) or exactly ours; anything else is refused (DNS rebinding). */
export function originAllowed(origin: string | null, issuer: string): boolean {
  return origin === null || origin === new URL(issuer).origin;
}

/**
 * Each request's server is built for the principal the ROUTE resolved, carried in `authInfo.extra` — the SDK passes
 * it through untouched and never fills it from the request. No principal → no server (fail closed).
 */
function serverFor(ctx: McpRequestContext) {
  const principal = ctx.authInfo?.extra?.principal as McpPrincipal | undefined;
  if (!principal) throw new Error("mcp: request reached the SDK without a resolved principal");
  return buildMcpServer(principal);
}
const handler = createMcpHandler(serverFor, {
  legacy: "stateless",
  responseMode: "json",
});

export async function POST(req: Request) {
  const r = issuerOr404();
  if ("response" in r) return r.response;
  const { issuer } = r;

  if (!originAllowed(req.headers.get("origin"), issuer)) return respond(403, rpcError(-32600, "Forbidden origin"));

  const token = bearerToken(req.headers.get("authorization"));
  if (!token) return challenge(issuer, false);
  const who = await resolveMcpPrincipal(token, issuer);
  if (!who.ok) {
    console.warn(
      JSON.stringify({
        evt: "mcp",
        outcome: "denied",
        reason: who.reason,
        grant: who.grantId ?? null,
      }),
    );
    return challenge(issuer, true);
  }
  const p = who.principal;

  for (const [key, limit, windowMs] of [
    [`mcp_call:${p.grantId}`, PER_MINUTE, 60_000],
    [`mcp_call_day:${p.grantId}`, PER_DAY, 86_400_000],
  ] as const) {
    const rl = rateLimit(key, limit, windowMs);
    if (!rl.ok) {
      console.warn(
        JSON.stringify({
          evt: "mcp",
          outcome: "rate_limited",
          grant: p.grantId,
          store: p.storeId,
        }),
      );
      return respond(429, rpcError(-32000, "Too many requests"), {
        "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)),
      });
    }
  }

  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY) return respond(413, rpcError(-32600, "Request body too large"));
  const text = await req.text();
  if (text.length > MAX_BODY) return respond(413, rpcError(-32600, "Request body too large"));
  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(text);
  } catch {
    return respond(400, rpcError(-32700, "Parse error"));
  }

  void touchGrant(p.grantId).catch((e) => console.error("[mcp] touchGrant failed:", e));

  const started = Date.now();
  const res = await handler.fetch(req, {
    parsedBody,
    authInfo: {
      token,
      clientId: p.clientId,
      scopes: p.scopes,
      expiresAt: p.expiresAt,
      extra: { principal: p },
    },
  });
  const out = await res.text();
  const method = (parsedBody as { method?: unknown })?.method;
  const tool = method === "tools/call" ? (parsedBody as { params?: { name?: unknown } }).params?.name : undefined;
  // One line per call: who, what, outcome, cost. Never the arguments, never the result.
  console.info(
    JSON.stringify({
      evt: "mcp",
      outcome: res.status < 400 ? "ok" : "error",
      status: res.status,
      grant: p.grantId,
      store: p.storeId,
      method: typeof method === "string" ? method : null,
      tool: typeof tool === "string" ? tool : null,
      ms: Date.now() - started,
      bytes: out.length,
    }),
  );
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(HEADERS)) headers.set(k, v);
  headers.delete("mcp-session-id");
  return new Response(out || null, { status: res.status, headers });
}

/** No server-initiated stream and no session to end: 405 (2026-07-28 §Backward Compatibility). */
const methodNotAllowed = () => respond(405, null, { Allow: "POST, OPTIONS" });

export function GET() {
  const r = issuerOr404();
  if ("response" in r) return r.response;
  return methodNotAllowed();
}

export function DELETE() {
  const r = issuerOr404();
  if ("response" in r) return r.response;
  return methodNotAllowed();
}

export function OPTIONS() {
  const r = issuerOr404();
  if ("response" in r) return r.response;
  const res = preflight();
  res.headers.set("Access-Control-Allow-Headers", HEADERS["Access-Control-Allow-Headers"]);
  return res;
}
