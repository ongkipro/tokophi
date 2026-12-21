import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";

/**
 * MCP-2 / migration 0144: the Seller MCP OAuth tables hold their isolation IN THE DATABASE.
 *
 *   · `mcp_grants` is store-scoped: under the restricted role a known grant id of ANOTHER store is worth
 *     nothing (SELECT / UPDATE / DELETE touch 0 rows) and WITH CHECK refuses writing one for it.
 *   · `mcp_clients`, `mcp_auth_codes`, `mcp_tokens` are platform rows with RLS on and NO policy: every Seller
 *     path (`tokophi_app`, whatever tenant it pins) sees ZERO of them — a token hash is never reachable
 *     from a Seller read, even by a bug.
 *   · The schema keeps the OAuth invariants a later code edit cannot skip: one LIVE grant per
 *     (store, user, client); PKCE S256 only; token kind access|refresh; revoked_at and revoked_reason
 *     set together; codes and tokens die with their grant.
 *
 * ISOLATION: every test runs inside a transaction that is ALWAYS rolled back, against the throwaway
 * `*_test` database `test/db-setup.ts` derives — never the shared dev one.
 */
const DB_URL = process.env.TEST_DATABASE_URL;
const suite = DB_URL ? describe : describe.skip;
type Sql = postgres.Sql<Record<string, never>>;

let sql: Sql;
beforeAll(() => {
  if (DB_URL) sql = postgres(DB_URL, { max: 1 });
});
afterAll(async () => {
  await sql?.end();
});

class Rollback extends Error {}
async function inTxn(fn: (tx: Sql) => Promise<void>) {
  try {
    await sql.begin(async (tx) => {
      await fn(tx as unknown as Sql);
      throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
}

let seq = 0;
type Fixture = { storeId: string; userId: string; clientId: string; grantId: string; tokenId: string; codeId: string };

/** One store with one member, one client, one live grant, one token and one code. Built as the OWNER. */
async function mkStore(tx: Sql): Promise<Fixture> {
  const n = `${++seq}-${Date.now()}`;
  const [a] = await tx<{ id: string }[]>`insert into accounts (name) values ('McpRLS Acc') returning id`;
  const [s] = await tx<{ id: string }[]>`
    insert into stores (account_id, name, slug) values (${a.id}, 'McpRLS Store', ${"mcp-rls-" + n}) returning id`;
  const [u] = await tx<{ id: string }[]>`
    insert into users (email, name) values (${"mcp-rls-" + n + "@example.test"}, 'Pemilik') returning id`;
  const [c] = await tx<{ id: string }[]>`
    insert into mcp_clients (client_id, kind, name, redirect_uris)
    values (${"https://client.example.test/" + n}, 'cimd', 'Asisten Uji', ${["https://client.example.test/cb"]})
    returning id`;
  const [g] = await tx<{ id: string }[]>`
    insert into mcp_grants (store_id, user_id, client_id, scopes, resource)
    values (${s.id}, ${u.id}, ${c.id}, ${["orders:read"]}, 'https://app.tokophi.com/mcp') returning id`;
  const [t] = await tx<{ id: string }[]>`
    insert into mcp_tokens (token_hash, grant_id, kind, expires_at)
    values (${"tok-" + n}, ${g.id}, 'access', now() + interval '1 hour') returning id`;
  const [k] = await tx<{ id: string }[]>`
    insert into mcp_auth_codes (code_hash, grant_id, code_challenge, redirect_uri, expires_at)
    values (${"code-" + n}, ${g.id}, 'challenge', 'https://client.example.test/cb', now() + interval '60 seconds')
    returning id`;
  return { storeId: s.id, userId: u.id, clientId: c.id, grantId: g.id, tokenId: t.id, codeId: k.id };
}

/** Exactly what `withTenant` does: pin the GUC, drop to the non-owner role, then run. */
async function asTenant<T>(tx: Sql, storeId: string, fn: () => Promise<T>): Promise<T> {
  await tx`select set_config('app.store_id', ${storeId}, true)`;
  await tx`set local role tokophi_app`;
  try {
    return await fn();
  } finally {
    await tx`reset role`;
  }
}

/** A statement EXPECTED to fail; a savepoint keeps the outer transaction usable (an error aborts it). */
async function refusal(tx: Sql, stmt: () => Promise<unknown>, storeId?: string): Promise<string> {
  await tx`savepoint mcp_probe`;
  if (storeId) {
    await tx`select set_config('app.store_id', ${storeId}, true)`;
    await tx`set local role tokophi_app`;
  }
  let message = "NO ERROR — the statement was ACCEPTED";
  try {
    await stmt();
  } catch (e) {
    message = (e as Error).message;
  }
  await tx`rollback to savepoint mcp_probe`;
  return message;
}

suite("mcp_grants: tenant isolation under the restricted role (0144)", () => {
  it("store B sees its own grant and none of A's; A's grant id cannot be read, updated or deleted", async () => {
    await inTxn(async (tx) => {
      const a = await mkStore(tx);
      const b = await mkStore(tx);
      await asTenant(tx, b.storeId, async () => {
        const mine = await tx<{ id: string }[]>`select id from mcp_grants`;
        expect(mine.map((r) => r.id)).toEqual([b.grantId]);
        expect(await tx`select id from mcp_grants where id = ${a.grantId}`).toHaveLength(0);
        const upd = await tx`update mcp_grants set revoked_at = now(), revoked_reason = 'seller' where id = ${a.grantId}`;
        expect(upd.count).toBe(0);
        const del = await tx`delete from mcp_grants where id = ${a.grantId}`;
        expect(del.count).toBe(0);
        // Revoking its OWN grant works — the Seller screen's "Putuskan".
        const own = await tx`update mcp_grants set revoked_at = now(), revoked_reason = 'seller' where id = ${b.grantId}`;
        expect(own.count).toBe(1);
      });
      const [stillLive] = await tx<{ revoked_at: Date | null }[]>`select revoked_at from mcp_grants where id = ${a.grantId}`;
      expect(stillLive.revoked_at).toBeNull();
    });
  });

  it("WITH CHECK refuses writing a grant for another store", async () => {
    await inTxn(async (tx) => {
      const a = await mkStore(tx);
      const b = await mkStore(tx);
      const msg = await refusal(
        tx,
        () => tx`insert into mcp_grants (store_id, user_id, client_id, scopes, resource)
                  values (${a.storeId}, ${b.userId}, ${b.clientId}, ${["orders:read"]}, 'https://app.tokophi.com/mcp')`,
        b.storeId,
      );
      expect(msg).toMatch(/row-level security/);
    });
  });
});

suite("mcp_clients / mcp_auth_codes / mcp_tokens: invisible to every Seller path (RLS on, no policy)", () => {
  it("under tokophi_app, even the store's OWN codes and tokens return 0 rows; the owner still sees them", async () => {
    await inTxn(async (tx) => {
      const a = await mkStore(tx);
      await asTenant(tx, a.storeId, async () => {
        expect(await tx`select id from mcp_tokens where id = ${a.tokenId}`).toHaveLength(0);
        expect(await tx`select id from mcp_auth_codes where id = ${a.codeId}`).toHaveLength(0);
        expect(await tx`select id from mcp_clients where id = ${a.clientId}`).toHaveLength(0);
        const upd = await tx`update mcp_tokens set revoked_at = now() where id = ${a.tokenId}`;
        expect(upd.count).toBe(0);
      });
      expect(await tx`select id from mcp_tokens where id = ${a.tokenId}`).toHaveLength(1);
      expect(await tx`select id from mcp_auth_codes where id = ${a.codeId}`).toHaveLength(1);
    });
  });

  it("a Seller path cannot mint a token or a client either", async () => {
    await inTxn(async (tx) => {
      const a = await mkStore(tx);
      const tok = await refusal(
        tx,
        () => tx`insert into mcp_tokens (token_hash, grant_id, kind, expires_at)
                  values ('forged', ${a.grantId}, 'access', now() + interval '1 hour')`,
        a.storeId,
      );
      expect(tok).toMatch(/row-level security/);
      const cli = await refusal(
        tx,
        () => tx`insert into mcp_clients (client_id, kind, name, redirect_uris)
                  values ('forged', 'dcr', 'x', ${["https://x.test/cb"]})`,
        a.storeId,
      );
      expect(cli).toMatch(/row-level security/);
      const code = await refusal(
        tx,
        () => tx`insert into mcp_auth_codes (code_hash, grant_id, code_challenge, redirect_uri, expires_at)
                  values ('forged', ${a.grantId}, 'c', 'https://client.example.test/cb', now())`,
        a.storeId,
      );
      expect(code).toMatch(/row-level security/);
    });
  });
});

suite("0144 schema invariants", () => {
  it("one LIVE grant per (store, user, client); a revoked one does not block re-consent", async () => {
    await inTxn(async (tx) => {
      const a = await mkStore(tx);
      const dup = await refusal(
        tx,
        () => tx`insert into mcp_grants (store_id, user_id, client_id, scopes, resource)
                  values (${a.storeId}, ${a.userId}, ${a.clientId}, ${["catalog:read"]}, 'https://app.tokophi.com/mcp')`,
      );
      expect(dup).toMatch(/mcp_grants_one_live_per_client/);
      await tx`update mcp_grants set revoked_at = now(), revoked_reason = 'seller' where id = ${a.grantId}`;
      const again = await tx`insert into mcp_grants (store_id, user_id, client_id, scopes, resource)
        values (${a.storeId}, ${a.userId}, ${a.clientId}, ${["catalog:read"]}, 'https://app.tokophi.com/mcp')`;
      expect(again.count).toBe(1);
    });
  });

  it("refuses PKCE plain, an unknown token kind, an empty scope list, and a half-stamped revocation", async () => {
    await inTxn(async (tx) => {
      const a = await mkStore(tx);
      expect(
        await refusal(tx, () => tx`insert into mcp_auth_codes (code_hash, grant_id, code_challenge, code_challenge_method, redirect_uri, expires_at)
          values ('plain-1', ${a.grantId}, 'c', 'plain', 'https://client.example.test/cb', now())`),
      ).toMatch(/mcp_auth_codes_method_check/);
      expect(
        await refusal(tx, () => tx`insert into mcp_tokens (token_hash, grant_id, kind, expires_at)
          values ('id-1', ${a.grantId}, 'id', now())`),
      ).toMatch(/mcp_tokens_kind_check/);
      expect(
        await refusal(tx, () => tx`update mcp_grants set scopes = '{}' where id = ${a.grantId}`),
      ).toMatch(/mcp_grants_scopes_check/);
      expect(
        await refusal(tx, () => tx`update mcp_grants set revoked_at = now() where id = ${a.grantId}`),
      ).toMatch(/mcp_grants_revoked_pair_check/);
      expect(
        await refusal(tx, () => tx`update mcp_grants set revoked_reason = 'seller' where id = ${a.grantId}`),
      ).toMatch(/mcp_grants_revoked_pair_check/);
      expect(
        await refusal(tx, () => tx`update mcp_grants set revoked_at = now(), revoked_reason = 'bosan' where id = ${a.grantId}`),
      ).toMatch(/mcp_grants_revoked_reason_check/);
    });
  });

  it("a hash is unique, and codes and tokens die with their grant", async () => {
    await inTxn(async (tx) => {
      const a = await mkStore(tx);
      const [{ token_hash }] = await tx<{ token_hash: string }[]>`select token_hash from mcp_tokens where id = ${a.tokenId}`;
      expect(
        await refusal(tx, () => tx`insert into mcp_tokens (token_hash, grant_id, kind, expires_at)
          values (${token_hash}, ${a.grantId}, 'refresh', now())`),
      ).toMatch(/mcp_tokens_token_hash_unique/);
      const [{ code_hash }] = await tx<{ code_hash: string }[]>`select code_hash from mcp_auth_codes where id = ${a.codeId}`;
      expect(
        await refusal(tx, () => tx`insert into mcp_auth_codes (code_hash, grant_id, code_challenge, redirect_uri, expires_at)
          values (${code_hash}, ${a.grantId}, 'c', 'https://client.example.test/cb', now())`),
      ).toMatch(/mcp_auth_codes_code_hash_unique/);
      await tx`delete from mcp_grants where id = ${a.grantId}`;
      expect(await tx`select id from mcp_tokens where grant_id = ${a.grantId}`).toHaveLength(0);
      expect(await tx`select id from mcp_auth_codes where grant_id = ${a.grantId}`).toHaveLength(0);
    });
  });
});
