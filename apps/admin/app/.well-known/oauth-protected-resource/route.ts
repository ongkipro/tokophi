import { issuerOr404, json, preflight } from "@/lib/mcp/http";
import { protectedResourceMetadata } from "@/lib/mcp/metadata";

export const dynamic = "force-dynamic";

/** RFC 9728 metadata for the Seller MCP resource. 404 while MCP is dormant. */
export function GET() {
  const r = issuerOr404();
  if ("response" in r) return r.response;
  return json(protectedResourceMetadata(r.issuer));
}

export function OPTIONS() {
  const r = issuerOr404();
  if ("response" in r) return r.response;
  return preflight();
}
