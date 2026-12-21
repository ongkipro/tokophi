import "server-only";
import { db, schema } from "@tokophi/db";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { CODE_TTL_S, type McpScope } from "./config";
import { newSecret, sha256Hex } from "./oauth";
import type { AuthorizeClient } from "./authorize";
import { parseCimdClientId, resolveCimdClient, type CimdResult } from "./cimd";

/**
 * Seller MCP — what the consent screen reads and writes (plan §4.5, §4.7). OWNER POOL, like the rest of
 * `lib/mcp`: `mcp_clients` and `mcp_auth_codes` have RLS on and no policy, so the restricted role cannot see
 * them at all. The tenant is never taken from the request — `storeId` here is a membership the CALLER has
 * already verified for the signed-in user (`resolveMembership` in the approve action).
 */
type Db = typeof db;
const { mcpClients: C, mcpGrants: G, mcpAuthCodes: K, mcpTokens: T } = schema;

/**
 * The client behind a `client_id`. A dynamically registered client is read from `mcp_clients`. A CIMD client
 * (`client_id` is an https URL) is FETCHED when `fetchCimd` is set — the consent page does, so what the Seller
 * approves is the document as it is now — and upserted, so the approve action and the token endpoint, which
 * never fetch, read the same row. A failed fetch is a refusal (null), never a fallback to a stale row.
 */
export async function findClient(
  clientId: string | null,
  opts: { fetchCimd?: boolean; resolve?: (id: string) => Promise<CimdResult> } = {},
  d: Db = db,
): Promise<AuthorizeClient | null> {
  if (!clientId) return null;
  if (opts.fetchCimd && parseCimdClientId(clientId)) {
    const r = await (opts.resolve ?? resolveCimdClient)(clientId);
    if (!r.ok) {
      console.warn(`[mcp] CIMD client refused (${clientId}): ${r.reason}`);
      return null;
    }
    const [row] = await d
      .insert(C)
      .values({ clientId, kind: "cimd", name: r.client.name, redirectUris: r.client.redirectUris })
      .onConflictDoUpdate({
        target: C.clientId,
        set: { name: r.client.name, redirectUris: r.client.redirectUris },
        // Never let a document overwrite a registered (`dcr`) client; their ids cannot collide, this makes it certain.
        setWhere: eq(C.kind, "cimd"),
      })
      .returning({ clientId: C.clientId, name: C.name, redirectUris: C.redirectUris });
    return row ?? null;
  }
  const [c] = await d
    .select({ clientId: C.clientId, name: C.name, redirectUris: C.redirectUris })
    .from(C)
    .where(eq(C.clientId, clientId));
  return c ?? null;
}

/**
 * The Seller said yes: replace this user's live connection to this client in this store, mint a grant with
 * exactly the approved scopes, and a 60-second single-use code bound to the PKCE challenge and redirect URI.
 * Returns the code (shown to the client once, never stored), or null when the client vanished meanwhile.
 *
 * One transaction, grant rows before token rows (the lock order in oauth-store.ts). The audit line names the
 * person, the client and the scopes actually written.
 */
/** 2FA is on for this person but the approving session did not prove it (enrolled after this tab signed in). */
export class SecondFactorRequiredError extends Error {
  constructor() {
    super("Verifikasi 2 langkah aktif di akun ini. Masuk ulang, lalu hubungkan asisten AI lagi.");
    this.name = "SecondFactorRequiredError";
  }
}

export async function approveAuthorization(
  x: {
    storeId: string;
    userId: string;
    actor: string;
    clientId: string;
    scopes: McpScope[];
    resource: string;
    redirectUri: string;
    codeChallenge: string;
    /** The approving session proved a second factor (`session.mfa`). */
    sessionMfa: boolean;
  },
  d: Db = db,
): Promise<string | null> {
  return d.transaction(async (tx) => {
    // 🔴 Re-read the factor under a row lock: enrolment (`enable2FA`) UPDATEs this row and then revokes the
    // person's grants in the same transaction. The lock serialises the two, so a consent submitted from a
    // password-only session either commits first (and is revoked by the enrolment) or sees 2FA on and is refused.
    const [person] = await tx
      .select({ totpEnabled: schema.users.totpEnabled })
      .from(schema.users)
      .where(eq(schema.users.id, x.userId))
      .for("share");
    if (!person) return null;
    if (person.totpEnabled && !x.sessionMfa) throw new SecondFactorRequiredError();

    const [client] = await tx.select({ id: C.id, name: C.name }).from(C).where(eq(C.clientId, x.clientId));
    if (!client) return null;

    const replaced = await tx
      .update(G)
      .set({ revokedAt: sql`now()`, revokedReason: "seller", revokedBy: x.userId })
      .where(and(eq(G.storeId, x.storeId), eq(G.userId, x.userId), eq(G.clientId, client.id), isNull(G.revokedAt)))
      .returning({ id: G.id });
    if (replaced.length > 0) {
      await tx
        .update(T)
        .set({ revokedAt: sql`now()` })
        .where(and(inArray(T.grantId, replaced.map((r) => r.id)), isNull(T.revokedAt)));
    }

    const [grant] = await tx
      .insert(G)
      .values({ storeId: x.storeId, userId: x.userId, clientId: client.id, scopes: x.scopes, resource: x.resource })
      .returning({ id: G.id, scopes: G.scopes });

    const code = newSecret();
    await tx.insert(K).values({
      codeHash: sha256Hex(code),
      grantId: grant.id,
      codeChallenge: x.codeChallenge,
      redirectUri: x.redirectUri,
      expiresAt: sql`now() + make_interval(secs => ${CODE_TTL_S})`,
    });

    await tx.insert(schema.platformActivity).values({
      kind: "admin",
      storeId: x.storeId,
      text:
        `Asisten AI "${client.name}" dihubungkan oleh ${x.actor} (${grant.scopes.join(", ")})` +
        (replaced.length > 0 ? ", menggantikan koneksi sebelumnya." : "."),
    });
    return code;
  });
}
