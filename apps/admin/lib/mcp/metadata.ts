import { MCP_READ_SCOPES, mcpResource } from "./config";

/**
 * RFC 9728 protected-resource metadata. `resource` must equal the URL the client connected to EXACTLY (Claude
 * compares strings), and the MCP spec requires `authorization_servers`. Claude uses only the FIRST entry.
 */
export function protectedResourceMetadata(issuer: string) {
  return {
    resource: mcpResource(issuer),
    authorization_servers: [issuer],
    scopes_supported: [...MCP_READ_SCOPES],
    bearer_methods_supported: ["header"],
    resource_name: "TokoΦ Seller",
  };
}

/**
 * RFC 8414 authorization-server metadata. `code_challenge_methods_supported` is REQUIRED by the MCP spec (a client
 * MUST refuse to proceed without it). Public clients only (`none`).
 *
 * `client_id_metadata_document_supported` stays false until the CIMD fetcher ships (MCP-3b): Claude picks CIMD
 * only when this is true AND `none` is listed, and otherwise falls back to dynamic registration, which works now.
 * `authorization_endpoint` is advertised already; the consent page that answers it is MCP-3b — until then the
 * whole surface stays dormant in production (`MCP_ISSUER` unset).
 */
export function authorizationServerMetadata(issuer: string) {
  return {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    registration_endpoint: `${issuer}/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [...MCP_READ_SCOPES],
    client_id_metadata_document_supported: false,
  };
}
