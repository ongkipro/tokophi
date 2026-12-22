import "server-only";
import { db, schema } from "@tokophi/db";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { grantIsLive } from "@tokophi/db/mcp-grants";
import { ACCESS_TTL_S, REFRESH_TTL_S, mcpStoreOpen } from "./config";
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
 *
 * LOCK ORDER — grant row FIRST, then token rows — in every transaction that issues or revokes. `liveGrant` takes
 * `FOR UPDATE` on the grant before any token is written, and `revokeGrant` updates the grant before its tokens. So
 * a revocation either waits for an in-flight issuance to commit (and its next statement then sees, and revokes,
 * the tokens just minted), or commits first (and the issuance re-reads the grant as revoked and mints nothing).
 * Without it, a refresh-reuse revocation racing a legitimate rotation could leave the freshly minted pair alive
 * under a revoked grant (independent review of MCP-3a).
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

/**
 * The live grant + its client, LOCKED (`FOR UPDATE OF` the grant row), or null. A grant idle for
 * GRANT_IDLE_DAYS is treated as gone (owner Q4), and so is one whose store left `MCP_STORES`. Must run before any token write in the transaction.
 */
async function liveGrant(tx: Db, grantId: string) {
  const [g] = await tx
    .select({ id: G.id, storeId: G.storeId, scopes: G.scopes, resource: G.resource, clientId: C.clientId })
    .from(G)
    .innerJoin(C, eq(C.id, G.clientId))
    .where(
      and(
        eq(G.id, grantId),
        grantIsLive(),
      ),
    )
    .for("update", { of: G });
  return g && mcpStoreOpen(g.storeId) ? g : null;
}

/** `resource` is REQUIRED on every token request (MCP spec 2025-11-25: clients MUST send it); "" counts as absent. */
const present = (v: string | null): v is string => typeof v === "string" && v.length > 0;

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
  if (!present(x.code) || !present(x.codeVerifier) || !present(x.redirectUri) || !present(x.clientId) || !present(x.resource)) {
    return { ok: false, error: "invalid_request", error_description: "code, code_verifier, redirect_uri, client_id and resource are required" };
  }
  const resource = x.resource;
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
    if (resource !== grant.resource) return bad("resource does not match the grant");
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
  if (!present(x.refreshToken) || !present(x.clientId) || !present(x.resource)) {
    return { ok: false, error: "invalid_request", error_description: "refresh_token, client_id and resource are required" };
  }
  const hash = sha256Hex(x.refreshToken);
  const clientId = x.clientId;
  const resource = x.resource;
  type Outcome = { reuse: string } | { result: TokenResult };
  const outcome: Outcome = await d.transaction(async (tx): Promise<Outcome> => {
    // Lock order: find the grant, lock it, THEN retire the token (see the file header).
    const [owner] = await tx.select({ grantId: T.grantId }).from(T).where(eq(T.tokenHash, hash));
    const grant = owner ? await liveGrant(tx as unknown as Db, owner.grantId) : null;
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
    if (!grant || grant.id !== old.grantId) return { result: bad("the connection was revoked") };
    if (grant.clientId !== clientId) return { result: bad("client_id does not match the refresh token") };
    if (resource !== grant.resource) return { result: bad("resource does not match the grant") };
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
export type RevokeReason = "seller" | "platform" | "refresh_reuse" | "password_changed" | "member_removed" | "second_factor";

const REVOKE_REASON_TEXT: Record<RevokeReason, string> = {
  seller: "diputus oleh Seller",
  platform: "dicabut oleh tim TokoΦ",
  refresh_reuse: "token lama dipakai ulang, koneksi dicabut otomatis",
  password_changed: "kata sandi diganti",
  member_removed: "anggota dikeluarkan dari toko",
  second_factor: "verifikasi 2 langkah diaktifkan",
};

/**
 * End a grant and every token under it, and write the audit line (plan §4.7) — in ONE transaction, grant row
 * first (the lock order in the file header). The audit line reports what the UPDATE actually did: a grant that
 * was already revoked writes nothing, and the answer is false.
 */
export async function revokeGrant(grantId: string, reason: RevokeReason, d: Db = db, revokedBy: string | null = null): Promise<boolean> {
  return d.transaction(async (tx) => {
    const [done] = await tx
      .update(G)
      .set({ revokedAt: sql`now()`, revokedReason: reason, revokedBy })
      .where(and(eq(G.id, grantId), isNull(G.revokedAt)))
      .returning({ storeId: G.storeId, clientId: G.clientId });
    await tx.update(T).set({ revokedAt: sql`now()` }).where(and(eq(T.grantId, grantId), isNull(T.revokedAt)));
    if (done) {
      const [c] = await tx.select({ name: C.name }).from(C).where(eq(C.id, done.clientId));
      await tx.insert(schema.platformActivity).values({
        kind: "admin",
        storeId: done.storeId,
        text: `Koneksi asisten AI "${c?.name ?? "?"}" berakhir: ${REVOKE_REASON_TEXT[reason]}.`,
      });
    }
    return !!done;
  });
}

/**
 * End every live connection this person holds, in every store — e.g. when they enrol a second factor (a grant made
 * on a password alone must not outlive the switch to 2FA, the same rule `sessionHoldsSecondFactor` applies to
 * browser sessions). ALL OR NOTHING: one transaction (a savepoint inside a caller's), grant rows locked first as the
 * file's lock order requires, one `revokeGrant` per grant so each keeps its audit line. Pass the caller's transaction
 * to make it atomic with the change that triggered it (`enable2FA`). Returns how many were ended.
 */
export async function revokeUserGrants(userId: string, reason: RevokeReason, d: Db = db): Promise<number> {
  return d.transaction(async (tx) => {
    const live = await tx
      .select({ id: G.id })
      .from(G)
      .where(and(eq(G.userId, userId), isNull(G.revokedAt)))
      .for("update");
    for (const g of live) await revokeGrant(g.id, reason, tx as unknown as Db, userId);
    return live.length;
  });
}

/**
 * RFC 7009 revocation for a public client. Only a token issued to `clientId` is touched; anything else
 * (unknown, foreign, already revoked) is silently a no-op — the endpoint answers 200 either way, so it is no
 * oracle. A refresh token ends the whole grant (its access tokens included, RFC 7009 §2.1); an access token
 * ends only itself.
 */
export async function revokeToken(x: { token: string | null; clientId: string | null }, d: Db = db): Promise<void> {
  if (!present(x.token) || !present(x.clientId)) return;
  const [row] = await d
    .select({ id: T.id, kind: T.kind, grantId: T.grantId, clientId: C.clientId })
    .from(T)
    .innerJoin(G, eq(G.id, T.grantId))
    .innerJoin(C, eq(C.id, G.clientId))
    .where(eq(T.tokenHash, sha256Hex(x.token)));
  if (!row || row.clientId !== x.clientId) return;
  if (row.kind === "refresh") {
    await revokeGrant(row.grantId, "seller", d);
    return;
  }
  await d.update(T).set({ revokedAt: sql`now()` }).where(and(eq(T.id, row.id), isNull(T.revokedAt)));
}
