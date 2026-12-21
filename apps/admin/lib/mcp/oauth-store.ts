import "server-only";
import { db, schema } from "@tokophi/db";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { ACCESS_TTL_S, GRANT_IDLE_DAYS, REFRESH_TTL_S } from "./config";
import { newSecret, pkceS256Matches, scopeString, sha256Hex, type DcrInput } from "./oauth";

/**
 * The Seller MCP authorization server's storage half (plan §4.1, migration 0144).
 *
 * 🔴 OWNER POOL on purpose: `mcp_clients`, `mcp_auth_codes` and `mcp_tokens` have RLS on with NO policy, so the
 * restricted `tokophi_app` role sees none of them, and before a token is resolved there is no tenant to scope by.
 * Every statement here therefore carries an explicit hash / id predicate. Nothing in this file may take a store
 * id from a request: the store always comes from the grant row.
 *
 * Single-use is enforced by ONE conditional `update … returning` (the code, the refresh token) — never a read
 * followed by a write, which two concurrent requests could both pass.
 */

type Db = typeof db;
const { mcpClients: C, mcpGrants: G, mcpAuthCodes: K, mcpTokens: T } = schema;

export type TokenResponse = {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
};
export type OAuthError = { error: "invalid_grant" | "invalid_request" | "invalid_client"; error_description: string };
export type TokenResult = { ok: true; body: TokenResponse } | ({ ok: false } & OAuthError);

const bad = (error_description: string): TokenResult => ({ ok: false, error: "invalid_grant", error_description });

/** RFC 7591 dynamic registration of a public client. The client id is random; nothing about it is secret. */
export async function registerDcrClient(input: DcrInput, d: Db = db) {
  const [row] = await d
    .insert(C)
    .values({ clientId: `dcr_${newSecret()}`, kind: "dcr", name: input.name, redirectUris: input.redirectUris })
    .returning({ clientId: C.clientId, name: C.name, redirectUris: C.redirectUris, createdAt: C.createdAt });
  return row;
}

/** The live grant + its client, or null. A grant idle for GRANT_IDLE_DAYS is treated as gone (owner Q4). */
async function liveGrant(tx: Db, grantId: string) {
  const [g] = await tx
    .select({ id: G.id, scopes: G.scopes, resource: G.resource, clientId: C.clientId })
    .from(G)
    .innerJoin(C, eq(C.id, G.clientId))
    .where(
      and(
        eq(G.id, grantId),
        isNull(G.revokedAt),
        sql`coalesce(${G.lastUsedAt}, ${G.createdAt}) > now() - make_interval(days => ${GRANT_IDLE_DAYS})`,
      ),
    );
  return g ?? null;
}

/** Mint an access + refresh pair for a grant; returns the wire body and the refresh row id. */
async function issuePair(tx: Db, grant: { id: string; scopes: string[] }) {
  const access = newSecret();
  const refresh = newSecret();
  await tx.insert(T).values({
    tokenHash: sha256Hex(access),
    grantId: grant.id,
    kind: "access",
    expiresAt: sql`now() + make_interval(secs => ${ACCESS_TTL_S})`,
  });
  const [r] = await tx
    .insert(T)
    .values({
      tokenHash: sha256Hex(refresh),
      grantId: grant.id,
      kind: "refresh",
      expiresAt: sql`now() + make_interval(secs => ${REFRESH_TTL_S})`,
    })
    .returning({ id: T.id });
  await tx.update(G).set({ lastUsedAt: sql`now()` }).where(eq(G.id, grant.id));
  const body: TokenResponse = {
    access_token: access,
    token_type: "Bearer",
    expires_in: ACCESS_TTL_S,
    refresh_token: refresh,
    scope: scopeString(grant.scopes),
  };
  return { body, refreshId: r.id };
}

export type CodeExchange = {
  code: string | null;
  codeVerifier: string | null;
  redirectUri: string | null;
  clientId: string | null;
  /** RFC 8707. Required by the MCP spec on the token request; must equal the grant's audience. */
  resource: string | null;
};

/**
 * `grant_type=authorization_code`. The code is spent FIRST (one conditional update), then checked: a code that
 * fails any check is still spent, so a stolen code cannot be retried with a better guess at the verifier.
 */
export async function exchangeAuthorizationCode(x: CodeExchange, d: Db = db): Promise<TokenResult> {
  if (!x.code || !x.codeVerifier || !x.redirectUri || !x.clientId) {
    return { ok: false, error: "invalid_request", error_description: "code, code_verifier, redirect_uri and client_id are required" };
  }
  const code = x.code;
  return d.transaction(async (tx) => {
    const [spent] = await tx
      .update(K)
      .set({ usedAt: sql`now()` })
      .where(and(eq(K.codeHash, sha256Hex(code)), isNull(K.usedAt), gt(K.expiresAt, sql`now()`)))
      .returning({ grantId: K.grantId, challenge: K.codeChallenge, redirectUri: K.redirectUri });
    // lazy: a REPLAYED code is refused but its grant is not revoked (OAuth 2.1 says SHOULD). Upgrade when
    // `mcp_grants.revoked_reason` gains a value for it; refresh-token reuse below already revokes.
    if (!spent) return bad("authorization code is invalid, expired or already used");
    const grant = await liveGrant(tx as unknown as Db, spent.grantId);
    if (!grant) return bad("the connection was revoked");
    if (grant.clientId !== x.clientId) return bad("client_id does not match the code");
    if (spent.redirectUri !== x.redirectUri) return bad("redirect_uri does not match the authorization request");
    if (x.resource && x.resource !== grant.resource) return bad("resource does not match the grant");
    if (!pkceS256Matches(x.codeVerifier, spent.challenge)) return bad("code_verifier does not match the code challenge");
    const { body } = await issuePair(tx as unknown as Db, grant);
    await tx.update(C).set({ lastUsedAt: sql`now()` }).where(eq(C.clientId, grant.clientId));
    return { ok: true as const, body };
  });
}

export type RefreshExchange = { refreshToken: string | null; clientId: string | null; resource: string | null };

/**
 * `grant_type=refresh_token` with ROTATION (MUST for public clients, MCP spec). The presented token is retired by
 * one conditional update; its successor is linked through `replaced_by`. Presenting a token that was already
 * REPLACED is reuse — someone holds a copy — so the whole grant and every token under it is revoked
 * (`revoked_reason = 'refresh_reuse'`) and the answer is `invalid_grant`, the code Claude expects.
 */
export async function rotateRefreshToken(x: RefreshExchange, d: Db = db): Promise<TokenResult> {
  if (!x.refreshToken || !x.clientId) {
    return { ok: false, error: "invalid_request", error_description: "refresh_token and client_id are required" };
  }
  const hash = sha256Hex(x.refreshToken);
  const clientId = x.clientId;
  type Outcome = { reuse: string } | { result: TokenResult };
  const outcome: Outcome = await d.transaction(async (tx): Promise<Outcome> => {
    const [old] = await tx
      .update(T)
      .set({ revokedAt: sql`now()` })
      .where(and(eq(T.tokenHash, hash), eq(T.kind, "refresh"), isNull(T.revokedAt), isNull(T.replacedBy), gt(T.expiresAt, sql`now()`)))
      .returning({ id: T.id, grantId: T.grantId });
    if (!old) {
      const [seen] = await tx
        .select({ grantId: T.grantId, replacedBy: T.replacedBy, kind: T.kind })
        .from(T)
        .where(eq(T.tokenHash, hash));
      if (seen && seen.kind === "refresh" && seen.replacedBy) return { reuse: seen.grantId };
      return { result: bad("refresh token is invalid, expired or revoked") };
    }
    const grant = await liveGrant(tx as unknown as Db, old.grantId);
    if (!grant) return { result: bad("the connection was revoked") };
    if (grant.clientId !== clientId) return { result: bad("client_id does not match the refresh token") };
    if (x.resource && x.resource !== grant.resource) return { result: bad("resource does not match the grant") };
    const { body, refreshId } = await issuePair(tx as unknown as Db, grant);
    await tx.update(T).set({ replacedBy: refreshId }).where(eq(T.id, old.id));
    return { result: { ok: true as const, body } };
  });
  if ("reuse" in outcome) {
    await revokeGrant(outcome.reuse, "refresh_reuse", d);
    return bad("refresh token was already used; the connection has been revoked");
  }
  return outcome.result;
}

/** End a grant and every token under it. Idempotent: an already-revoked grant keeps its first reason. */
export async function revokeGrant(
  grantId: string,
  reason: "seller" | "platform" | "refresh_reuse" | "password_changed" | "member_removed" | "second_factor",
  d: Db = db,
): Promise<void> {
  await d.transaction(async (tx) => {
    await tx
      .update(G)
      .set({ revokedAt: sql`now()`, revokedReason: reason })
      .where(and(eq(G.id, grantId), isNull(G.revokedAt)));
    await tx.update(T).set({ revokedAt: sql`now()` }).where(and(eq(T.grantId, grantId), isNull(T.revokedAt)));
  });
}
