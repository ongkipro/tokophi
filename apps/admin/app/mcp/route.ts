import { CORS, issuerOr404, preflight } from "@/lib/mcp/http";
import { resourceMetadataUrl } from "@/lib/mcp/config";

export const dynamic = "force-dynamic";

/**
 * Seller MCP endpoint — PLACEHOLDER until MCP-4 (`resolveMcpPrincipal` + tools). Today every request is answered
 * 401 with the RFC 9728 pointer, which is exactly what starts a client's OAuth discovery (MCP spec 2025-11-25:
 * `WWW-Authenticate: Bearer resource_metadata="…"`). It accepts NO token yet, so it can leak nothing.
 */
function challenge(issuer: string) {
  return new Response(JSON.stringify({ error: "invalid_token", error_description: "authorization required" }), {
    status: 401,
    headers: {
      ...CORS,
      "Content-Type": "application/json",
      "WWW-Authenticate": `Bearer resource_metadata="${resourceMetadataUrl(issuer)}"`,
    },
  });
}

export function POST() {
  const r = issuerOr404();
  if ("response" in r) return r.response;
  return challenge(r.issuer);
}

export function GET() {
  const r = issuerOr404();
  if ("response" in r) return r.response;
  return challenge(r.issuer);
}

export function OPTIONS() {
  const r = issuerOr404();
  if ("response" in r) return r.response;
  return preflight();
}
