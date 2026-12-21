import { issuerOr404, json, preflight } from "@/lib/mcp/http";
import { authorizationServerMetadata } from "@/lib/mcp/metadata";

export const dynamic = "force-dynamic";

/** RFC 8414 metadata for TokoΦ as the Seller MCP authorization server. 404 while MCP is dormant. */
export function GET() {
  const r = issuerOr404();
  if ("response" in r) return r.response;
  return json(authorizationServerMetadata(r.issuer));
}

export function OPTIONS() {
  const r = issuerOr404();
  if ("response" in r) return r.response;
  return preflight();
}
