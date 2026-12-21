# ADR 0024 — Seller MCP lives in `apps/admin`, with TokoΦ-issued opaque OAuth tokens bound to one store membership

**Status:** Accepted (owner 2026-12-21: "rekomendasmu kerjakan secara bertahap dan sempurnakan semyeluruh" (every recommended default Q1–Q9 accepted)) · **Date:** 2026-12-20 · **Asked by:** the owner, 2026-12-20 ("sekalian buat plant untuk
membangun mcp tokopgi seller").
**Task:** SELLER-MCP (`specs/docs/TASKS.md`). **Plan:** `specs/docs/tasks/2026-12-20-seller-mcp-plan.md`.

## 1. Context

A Seller wants to connect an AI assistant (Claude, ChatGPT) to their own store over the Model Context Protocol.
The MCP spec (2025-11-25) makes a remote server an OAuth 2.1 resource server: RFC 9728 protected-resource
metadata, audience-bound tokens, no token passthrough, PKCE S256, no session-based authentication. Claude and
ChatGPT both connect with authorization code + PKCE and register by Client ID Metadata Document or Dynamic Client
Registration; neither supports a machine-to-machine grant. Sources: plan §10.

Two choices are expensive to reverse once Sellers have connected assistants: **where the server runs** (its URL is
pasted into every client, and the token's audience is that URL) and **what a token is** (changing it logs every
connection out and changes the revocation story).

## 2. Decision (proposed)

1. **Host.** The MCP endpoint is a route of the Seller app: `https://app.tokophi.com/mcp`, with the authorization
   server on the same origin (`/.well-known/oauth-*`, `/oauth/authorize|token|register|revoke`). No new service.
   Reason: the rules a tool must obey (`requireCapability`, `withTenant`, billing read-only, the order state
   machine, the child-table rule) live in `apps/admin/lib`; a separate service would first need them extracted
   into a package, which is the riskiest refactor available, for isolation we do not yet need.
2. **Token.** TokoΦ is its own OAuth 2.1 authorization server. Access and refresh tokens are **opaque** 256-bit
   values; only `sha256` is stored. Access 1 h; refresh rotating with reuse detection (reuse revokes the grant);
   authorization code single-use, spent by one atomic `update … returning`.
3. **Binding.** A grant (`mcp_grants`) names exactly ONE `store_id` and ONE `user_id`. On every call the token is
   resolved on the owner pool to that membership; `role` is re-read from `store_users`; password rotation, 2FA
   enrolment or removal from the store ends the grant (the `getSession()` rules). Effective permission =
   role capability ∩ granted scope. The tenant comes only from the token — no tool input carries a store.
4. **Never from impersonation.** A session with `imp` cannot create a grant.
5. **Every tool body** runs inside `withTenant(storeId)` on the restricted pool through one gate (`mcpGate`) that
   shares a pure capability check with `requireCapability`; writes also pass the billing read-only check by
   `storeId` and leave a `platform_activity` line.

## 3. Alternatives considered

- **Separate `apps/mcp` at `mcp.tokophi.com`.** Better isolation; costs a package extraction of `lib/data`,
  `lib/actions`, RBAC and order status, a new container/router/CI job, and consent would still happen on `app.`.
  Revisit when MCP load is a measurable share of admin CPU or a public REST API needs the same package.
- **Signed JWT access tokens.** No per-call lookup, but no revocation before `exp`, and `getSession()` already
  pays one indexed lookup per request. Rejected.
- **Static API keys per store.** Simplest, and Claude custom connectors accept a header key, but a key cannot
  identify the individual user, ChatGPT does not support it, and a key is a standing credential pasted into a
  third party. Rejected.
- **An external IdP (Auth0/Keycloak/…) as authorization server.** Moves consent off our Seller login and 2FA, adds
  a vendor holding the store-membership decision. Rejected for phase 1.

## 4. Consequences

- New tables `mcp_clients`, `mcp_grants`, `mcp_auth_codes`, `mcp_tokens` (one hand-written migration).
- `requireCapability` is refactored around a pure `checkCapability`; phase-1 reads get a `…Rows(db, storeId)`
  half; `setOrderStatus` gets a `…InTenant` half carrying its lock and the O-10 guard.
- Admin `middleware.ts` gains exact-path exemptions; Cloudflare needs a WAF skip rule for those paths (owner).
- We now operate an OAuth authorization server: it needs an independent security review before the pilot.
- The URL `https://app.tokophi.com/mcp` and the token format become contracts with every connected client.
