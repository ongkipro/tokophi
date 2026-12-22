import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";

/**
 * MCP-3a: the OAuth token flow against real Postgres (migration 0144).
 *
 * Claims proven here, each by a request that SHOULD work next to one that must not:
 *   · a code is spent ONCE, by one conditional update — a second presentation is `invalid_grant`;
 *   · every check after spending (client, redirect_uri, resource, PKCE verifier, live grant) refuses, and the
 *     code stays spent, so a stolen code cannot be retried with a better guess;
 *   · a refresh token ROTATES: the old one stops working, the new one works;
 *   · presenting a REPLACED refresh token is reuse → the whole grant and every token under it is revoked with
 *     `revoked_reason = 'refresh_reuse'`;
 *   · a revoked or idle (90 d) grant issues nothing.
 *
 * Rows are written for real (the functions own their transactions) into the throwaway `*_test` database, with
 * unique names, and removed in afterAll.
 */
const h = vi.hoisted(() => ({ db: null as unknown as PostgresJsDatabase }));
vi.mock("@tokophi/db", async () => ({
  get db() {
    return h.db;
  },
  schema: await import("@tokophi/db/schema"),
}));

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;

let client: Sql;
let store: typeof import("./oauth-store");
const created = { accounts: [] as string[], stores: [] as string[], users: [] as string[], clients: [] as string[] };

const RESOURCE = "https://app.tokophi.com/mcp";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

beforeAll(async () => {
  process.env.MCP_STORES = "*";
  if (!URL) return;
  client = postgres(URL, { max: 6 });
  h.db = drizzle(client, { casing: "snake_case" });
  store = await import("./oauth-store");
});
afterAll(async () => {
  delete process.env.MCP_STORES;
  if (!client) return;
  if (created.clients.length) await client`delete from mcp_clients where id = any(${created.clients})`;
  // revokeGrant writes an audit line per store; platform_activity's store FK has no cascade.
  if (created.stores.length) await client`delete from platform_activity where store_id = any(${created.stores})`;
  if (created.stores.length) await client`delete from stores where id = any(${created.stores})`;
  if (created.users.length) await client`delete from users where id = any(${created.users})`;
  if (created.accounts.length) await client`delete from accounts where id = any(${created.accounts})`;
  await client.end();
});

type Fx = { grantId: string; clientId: string; code: string };

/** A store, a user, a DCR client, a live grant and one fresh authorization code. */
async function fixture(opts: { codeAgeSec?: number; grantIdleDays?: number } = {}): Promise<Fx> {
  const n = randomUUID();
  const [a] = await client<{ id: string }[]>`insert into accounts (name) values ('OAuth Acc') returning id`;
  const [s] = await client<{ id: string }[]>`insert into stores (account_id, name, slug) values (${a.id}, 'OAuth Store', ${"oauth-" + n}) returning id`;
  const [u] = await client<{ id: string }[]>`insert into users (email, name) values (${"oauth-" + n + "@example.test"}, 'Pemilik') returning id`;
  const clientId = `dcr_test_${n}`;
  const [c] = await client<{ id: string }[]>`
    insert into mcp_clients (client_id, kind, name, redirect_uris) values (${clientId}, 'dcr', 'Uji', ${[REDIRECT]}) returning id`;
  created.accounts.push(a.id);
  created.stores.push(s.id);
  created.users.push(u.id);
  created.clients.push(c.id);
  const idle = opts.grantIdleDays ?? 0;
  const [g] = await client<{ id: string }[]>`
    insert into mcp_grants (store_id, user_id, client_id, scopes, resource, created_at)
    values (${s.id}, ${u.id}, ${c.id}, ${["orders:read", "catalog:read"]}, ${RESOURCE}, now() - make_interval(days => ${idle}))
    returning id`;
  const code = `code-${n}`;
  const age = opts.codeAgeSec ?? 0;
  await client`
    insert into mcp_auth_codes (code_hash, grant_id, code_challenge, redirect_uri, expires_at)
    values (${hash(code)}, ${g.id}, ${CHALLENGE}, ${REDIRECT}, now() + make_interval(secs => ${60 - age}))`;
  return { grantId: g.id, clientId, code };
}

const exchange = (fx: Fx, over: Partial<Parameters<typeof store.exchangeAuthorizationCode>[0]> = {}) =>
  store.exchangeAuthorizationCode({
    code: fx.code,
    codeVerifier: VERIFIER,
    redirectUri: REDIRECT,
    clientId: fx.clientId,
    resource: RESOURCE,
    ...over,
  });

suite("authorization_code exchange", () => {
  it("issues a Bearer pair with the grant's scopes, and only ONCE", async () => {
    const fx = await fixture();
    const first = await exchange(fx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.body.token_type).toBe("Bearer");
    expect(first.body.expires_in).toBe(3600);
    expect(first.body.scope).toBe("orders:read catalog:read");
    const [row] = await client<{ kind: string }[]>`select kind from mcp_tokens where token_hash = ${hash(first.body.access_token)}`;
    expect(row.kind).toBe("access");
    // Only hashes are stored.
    expect(await client`select 1 from mcp_tokens where token_hash = ${first.body.access_token}`).toHaveLength(0);

    const again = await exchange(fx);
    expect(again).toMatchObject({ ok: false, error: "invalid_grant" });
  });

  it("refuses a wrong verifier, client, redirect_uri or resource — and the code stays spent", async () => {
    for (const over of [
      { codeVerifier: VERIFIER.replace("d", "e") },
      { clientId: "dcr_someone_else" },
      { redirectUri: "https://claude.ai/api/mcp/auth_callback2" },
      { resource: "https://evil.example/mcp" },
    ]) {
      const fx = await fixture();
      expect(await exchange(fx, over)).toMatchObject({ ok: false, error: "invalid_grant" });
      // The right values now fail too: the first attempt spent the code.
      expect(await exchange(fx)).toMatchObject({ ok: false, error: "invalid_grant" });
    }
  });

  it("refuses an expired code and a revoked grant", async () => {
    const old = await fixture({ codeAgeSec: 61 });
    expect(await exchange(old)).toMatchObject({ ok: false, error: "invalid_grant" });
    const fx = await fixture();
    await client`update mcp_grants set revoked_at = now(), revoked_reason = 'seller' where id = ${fx.grantId}`;
    expect(await exchange(fx)).toMatchObject({ ok: false, error: "invalid_grant" });
  });

  it("is invalid_request when a required parameter is missing or EMPTY — and the code is not spent", async () => {
    const fx = await fixture();
    expect(await exchange(fx, { codeVerifier: null })).toMatchObject({ ok: false, error: "invalid_request" });
    expect(await exchange(fx, { resource: null })).toMatchObject({ ok: false, error: "invalid_request" });
    expect(await exchange(fx, { resource: "" })).toMatchObject({ ok: false, error: "invalid_request" });
    expect((await exchange(fx)).ok).toBe(true);
  });

  it("two CONCURRENT presentations of one code: exactly one gets tokens", async () => {
    for (let i = 0; i < 5; i++) {
      const fx = await fixture();
      const results = await Promise.all([exchange(fx), exchange(fx), exchange(fx)]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      const [{ n }] = await client<{ n: number }[]>`select count(*)::int as n from mcp_tokens where grant_id = ${fx.grantId}`;
      expect(n).toBe(2);
    }
  });
});

suite("refresh_token rotation and reuse detection", () => {
  it("rotates: the old refresh token stops working, the new one works", async () => {
    const fx = await fixture();
    const first = await exchange(fx);
    if (!first.ok) throw new Error("setup");
    const r1 = await store.rotateRefreshToken({ refreshToken: first.body.refresh_token, clientId: fx.clientId, resource: RESOURCE });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.body.refresh_token).not.toBe(first.body.refresh_token);
    const r2 = await store.rotateRefreshToken({ refreshToken: r1.body.refresh_token, clientId: fx.clientId, resource: RESOURCE });
    expect(r2.ok).toBe(true);
    // The retired token no longer refreshes (and presenting it is reuse — see the next test).
    expect(await store.rotateRefreshToken({ refreshToken: first.body.refresh_token, clientId: fx.clientId, resource: RESOURCE })).toMatchObject({
      ok: false,
      error: "invalid_grant",
    });
  });

  it("a store taken off MCP_STORES gets no tokens: neither its code nor its refresh token works", async () => {
    const pending = await fixture();
    const fx = await fixture();
    const first = await exchange(fx);
    if (!first.ok) throw new Error("setup");
    try {
      process.env.MCP_STORES = randomUUID();
      expect(await exchange(pending)).toMatchObject({ ok: false, error: "invalid_grant" });
      expect(await store.rotateRefreshToken({ refreshToken: first.body.refresh_token, clientId: fx.clientId, resource: RESOURCE })).toMatchObject({ ok: false, error: "invalid_grant" });
    } finally {
      process.env.MCP_STORES = "*";
    }
  });

  it("a REPLACED refresh token revokes the whole grant and every token under it", async () => {
    const fx = await fixture();
    const first = await exchange(fx);
    if (!first.ok) throw new Error("setup");
    const r1 = await store.rotateRefreshToken({ refreshToken: first.body.refresh_token, clientId: fx.clientId, resource: RESOURCE });
    if (!r1.ok) throw new Error("setup");

    const replay = await store.rotateRefreshToken({ refreshToken: first.body.refresh_token, clientId: fx.clientId, resource: RESOURCE });
    expect(replay).toMatchObject({ ok: false, error: "invalid_grant" });

    const [g] = await client<{ revoked_reason: string | null }[]>`select revoked_reason from mcp_grants where id = ${fx.grantId}`;
    expect(g.revoked_reason).toBe("refresh_reuse");
    const live = await client`select 1 from mcp_tokens where grant_id = ${fx.grantId} and revoked_at is null`;
    expect(live).toHaveLength(0);
    // Exactly one audit line for the store (plan §4.7), naming why — a second revoke of a dead grant adds none.
    await store.revokeGrant(fx.grantId, "seller");
    const audit = await client<{ text: string }[]>`
      select text from platform_activity where store_id = (select store_id from mcp_grants where id = ${fx.grantId})`;
    expect(audit).toHaveLength(1);
    expect(audit[0].text).toContain("dipakai ulang");
    // The newest refresh token — the legitimate client's — is dead too.
    expect(await store.rotateRefreshToken({ refreshToken: r1.body.refresh_token, clientId: fx.clientId, resource: RESOURCE })).toMatchObject({
      ok: false,
      error: "invalid_grant",
    });
  });

  it("refuses a refresh with the wrong client, an access token presented as refresh, and an idle grant", async () => {
    const fx = await fixture();
    const first = await exchange(fx);
    if (!first.ok) throw new Error("setup");
    expect(await store.rotateRefreshToken({ refreshToken: first.body.access_token, clientId: fx.clientId, resource: RESOURCE })).toMatchObject({
      ok: false,
      error: "invalid_grant",
    });
    expect(await store.rotateRefreshToken({ refreshToken: first.body.refresh_token, clientId: "dcr_other", resource: RESOURCE })).toMatchObject({
      ok: false,
      error: "invalid_grant",
    });

    const idle = await fixture({ grantIdleDays: 91 });
    expect(await exchange(idle)).toMatchObject({ ok: false, error: "invalid_grant" });
  });

  it("refuses a refresh for a revoked grant (tokens still live), an idle grant, an expired token, and a wrong/empty resource", async () => {
    const pair = async () => {
      const fx = await fixture();
      const first = await exchange(fx);
      if (!first.ok) throw new Error("setup");
      return { fx, rt: first.body.refresh_token };
    };
    const refresh = (rt: string, clientId: string, resource: string | null = RESOURCE) =>
      store.rotateRefreshToken({ refreshToken: rt, clientId, resource });

    // Revoked grant whose token rows were NOT touched: only the grant check can refuse it.
    const a = await pair();
    await client`update mcp_grants set revoked_at = now(), revoked_reason = 'seller' where id = ${a.fx.grantId}`;
    expect(await refresh(a.rt, a.fx.clientId)).toMatchObject({ ok: false, error: "invalid_grant" });

    // Idle for 91 days: only the idle predicate can refuse it.
    const b = await pair();
    await client`update mcp_grants set created_at = now() - interval '91 days', last_used_at = now() - interval '91 days' where id = ${b.fx.grantId}`;
    expect(await refresh(b.rt, b.fx.clientId)).toMatchObject({ ok: false, error: "invalid_grant" });

    // Expired refresh token.
    const c = await pair();
    await client`update mcp_tokens set expires_at = now() - interval '1 second' where token_hash = ${hash(c.rt)}`;
    expect(await refresh(c.rt, c.fx.clientId)).toMatchObject({ ok: false, error: "invalid_grant" });

    // Wrong resource, then empty and missing.
    const e = await pair();
    expect(await refresh(e.rt, e.fx.clientId, "https://evil.example/mcp")).toMatchObject({ ok: false, error: "invalid_grant" });
    const f = await pair();
    expect(await refresh(f.rt, f.fx.clientId, "")).toMatchObject({ ok: false, error: "invalid_request" });
    expect(await refresh(f.rt, f.fx.clientId, null)).toMatchObject({ ok: false, error: "invalid_request" });
    expect((await refresh(f.rt, f.fx.clientId)).ok).toBe(true);
  });

  it("rotation WAITS while another transaction holds the grant row (lock grant before any token write)", async () => {
    // Deterministic proof of the lock order: a second connection takes the grant's row lock (what revokeGrant's
    // first UPDATE does), and the rotation must not complete until it is released. Without `FOR UPDATE` in
    // liveGrant the rotation would finish — and mint tokens — while the revocation is mid-flight.
    const fx = await fixture();
    const first = await exchange(fx);
    if (!first.ok) throw new Error("setup");
    const holder = postgres(URL!, { max: 1 });
    try {
      let release!: () => void;
      const released = new Promise<void>((r) => (release = r));
      let locked!: () => void;
      const isLocked = new Promise<void>((r) => (locked = r));
      const held = holder.begin(async (tx) => {
        await tx`select id from mcp_grants where id = ${fx.grantId} for update`;
        locked();
        await released;
        await tx`update mcp_grants set revoked_at = now(), revoked_reason = 'seller' where id = ${fx.grantId}`;
        await tx`update mcp_tokens set revoked_at = now() where grant_id = ${fx.grantId} and revoked_at is null`;
      });
      await isLocked;
      let settled = false;
      const rotation = store
        .rotateRefreshToken({ refreshToken: first.body.refresh_token, clientId: fx.clientId, resource: RESOURCE })
        .then((r) => {
          settled = true;
          return r;
        });
      await new Promise((r) => setTimeout(r, 400));
      expect(settled, "rotation must block on the grant row lock").toBe(false);
      release();
      await held;
      expect(await rotation).toMatchObject({ ok: false, error: "invalid_grant" });
      expect(await client`select 1 from mcp_tokens where grant_id = ${fx.grantId} and revoked_at is null`).toHaveLength(0);
    } finally {
      await holder.end();
    }
  });

  it("smoke: a reuse racing a legitimate rotation never leaves a live token under the revoked grant", async () => {
    for (let i = 0; i < 8; i++) {
      const fx = await fixture();
      const first = await exchange(fx);
      if (!first.ok) throw new Error("setup");
      const r1 = await store.rotateRefreshToken({ refreshToken: first.body.refresh_token, clientId: fx.clientId, resource: RESOURCE });
      if (!r1.ok) throw new Error("setup");
      await Promise.all([
        store.rotateRefreshToken({ refreshToken: r1.body.refresh_token, clientId: fx.clientId, resource: RESOURCE }),
        store.rotateRefreshToken({ refreshToken: first.body.refresh_token, clientId: fx.clientId, resource: RESOURCE }),
      ]);
      const [g] = await client<{ revoked_reason: string | null }[]>`select revoked_reason from mcp_grants where id = ${fx.grantId}`;
      expect(g.revoked_reason).toBe("refresh_reuse");
      expect(await client`select 1 from mcp_tokens where grant_id = ${fx.grantId} and revoked_at is null`).toHaveLength(0);
    }
  });
});

suite("dynamic registration", () => {
  it("stores a dcr client with a random id and the redirect list", async () => {
    const row = await store.registerDcrClient({ name: "Asisten AI", redirectUris: [REDIRECT] });
    const [c] = await client<{ id: string; kind: string }[]>`select id, kind from mcp_clients where client_id = ${row.clientId}`;
    created.clients.push(c.id);
    expect(c.kind).toBe("dcr");
    expect(row.clientId).toMatch(/^dcr_[A-Za-z0-9_-]{43}$/);
    expect(row.redirectUris).toEqual([REDIRECT]);
  });
});
