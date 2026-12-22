import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";

/**
 * MCP-3b: what the consent screen writes, and token revocation, against real Postgres (migration 0144).
 *
 *   · approving mints a grant with exactly the approved scopes and a code the TOKEN endpoint accepts with the
 *     matching PKCE verifier — the whole authorize → token handshake, end to end;
 *   · approving again for the same store + user + client REPLACES the connection: the old grant is revoked and
 *     its tokens die with it;
 *   · each approval writes one audit line naming the person and the client;
 *   · RFC 7009: a refresh token ends the grant (audit line), an access token ends only itself, and a token
 *     presented by a different client is left alone.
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
let consent: typeof import("./consent-store");
let oauth: typeof import("./oauth-store");
const created = { accounts: [] as string[], stores: [] as string[], users: [] as string[], clients: [] as string[] };

const RESOURCE = "https://app.tokophi.com/mcp";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

beforeAll(async () => {
  process.env.MCP_STORES = "*";
  if (!URL) return;
  client = postgres(URL, { max: 4 });
  h.db = drizzle(client, { casing: "snake_case" });
  consent = await import("./consent-store");
  oauth = await import("./oauth-store");
});
afterAll(async () => {
  delete process.env.MCP_STORES;
  if (!client) return;
  if (created.clients.length) await client`delete from mcp_clients where id = any(${created.clients})`;
  if (created.stores.length) await client`delete from platform_activity where store_id = any(${created.stores})`;
  if (created.stores.length) await client`delete from stores where id = any(${created.stores})`;
  if (created.users.length) await client`delete from users where id = any(${created.users})`;
  if (created.accounts.length) await client`delete from accounts where id = any(${created.accounts})`;
  await client.end();
});

async function world() {
  const n = randomUUID();
  const [a] = await client<{ id: string }[]>`insert into accounts (name) values ('Consent Acc') returning id`;
  const [s] = await client<{ id: string }[]>`insert into stores (account_id, name, slug) values (${a.id}, 'Consent Store', ${"consent-" + n}) returning id`;
  const [u] = await client<{ id: string }[]>`insert into users (email, name) values (${"consent-" + n + "@example.test"}, 'Pemilik') returning id`;
  const clientId = `dcr_test_${n}`;
  const [c] = await client<{ id: string }[]>`
    insert into mcp_clients (client_id, kind, name, redirect_uris) values (${clientId}, 'dcr', 'Asisten Uji', ${[REDIRECT]}) returning id`;
  created.accounts.push(a.id);
  created.stores.push(s.id);
  created.users.push(u.id);
  created.clients.push(c.id);
  return { storeId: s.id, userId: u.id, clientId, email: `consent-${n}@example.test` };
}

const approve = (w: Awaited<ReturnType<typeof world>>, scopes: ("orders:read" | "finance:read")[] = ["orders:read"]) =>
  consent.approveAuthorization({
    storeId: w.storeId,
    userId: w.userId,
    actor: w.email,
    clientId: w.clientId,
    scopes,
    resource: RESOURCE,
    redirectUri: REDIRECT,
    codeChallenge: CHALLENGE,
    sessionMfa: false,
  });
const exchange = (w: Awaited<ReturnType<typeof world>>, code: string) =>
  oauth.exchangeAuthorizationCode({ code, codeVerifier: VERIFIER, redirectUri: REDIRECT, clientId: w.clientId, resource: RESOURCE });

suite("approveAuthorization", () => {
  it("mints a grant with the approved scopes and a code the token endpoint accepts", async () => {
    const w = await world();
    const code = await approve(w, ["orders:read", "finance:read"]);
    expect(code).toEqual(expect.any(String));
    const t = await exchange(w, code!);
    expect(t).toMatchObject({ ok: true, body: { token_type: "Bearer", scope: "orders:read finance:read" } });
    const [g] = await client<{ store_id: string; user_id: string }[]>`
      select store_id, user_id from mcp_grants g join mcp_clients c on c.id = g.client_id where c.client_id = ${w.clientId}`;
    expect(g).toEqual({ store_id: w.storeId, user_id: w.userId });
    const audit = await client<{ text: string }[]>`select text from platform_activity where store_id = ${w.storeId}`;
    expect(audit).toHaveLength(1);
    expect(audit[0].text).toContain(w.email);
    expect(audit[0].text).toContain("Asisten Uji");
  });

  it("approving again replaces the connection: the old grant and its tokens are revoked", async () => {
    const w = await world();
    const first = await exchange(w, (await approve(w))!);
    if (!first.ok) throw new Error("setup");
    await approve(w);
    const grants = await client<{ revoked_reason: string | null }[]>`
      select g.revoked_reason from mcp_grants g join mcp_clients c on c.id = g.client_id
       where c.client_id = ${w.clientId} order by g.created_at, g.id`;
    expect(grants.map((g) => g.revoked_reason).sort()).toEqual(["seller", null].sort());
    // The old grant's token ROWS are revoked too, not merely unusable through the dead grant.
    const oldLive = await client`
      select 1 from mcp_tokens t join mcp_grants g on g.id = t.grant_id join mcp_clients c on c.id = g.client_id
       where c.client_id = ${w.clientId} and g.revoked_at is not null and t.revoked_at is null`;
    expect(oldLive).toHaveLength(0);
    expect(
      await oauth.rotateRefreshToken({ refreshToken: first.body.refresh_token, clientId: w.clientId, resource: RESOURCE }),
    ).toMatchObject({ ok: false, error: "invalid_grant" });
  });

  it("replacing touches ONLY the same store + user + client — another user's, store's or client's grant stays live", async () => {
    const w = await world();
    const n = randomUUID();
    // Another user in the same store, same client.
    const [u2] = await client<{ id: string }[]>`insert into users (email, name) values (${"consent2-" + n + "@example.test"}, 'Admin') returning id`;
    created.users.push(u2.id);
    // Another store of the same account, same user, same client.
    const [a] = await client<{ id: string }[]>`select account_id as id from stores where id = ${w.storeId}`;
    const [s2] = await client<{ id: string }[]>`insert into stores (account_id, name, slug) values (${a.id}, 'Toko Dua', ${"consent2-" + n}) returning id`;
    created.stores.push(s2.id);
    // Another client, same store and user.
    const otherClient = `dcr_test_other_${n}`;
    const [c2] = await client<{ id: string }[]>`
      insert into mcp_clients (client_id, kind, name, redirect_uris) values (${otherClient}, 'dcr', 'Lain', ${[REDIRECT]}) returning id`;
    created.clients.push(c2.id);

    await approve({ ...w, userId: u2.id });
    await approve({ ...w, storeId: s2.id });
    await approve({ ...w, clientId: otherClient });
    await approve(w); // the first connection of (store, user, client)
    await approve(w); // replaces exactly that one

    const live = await client<{ store_id: string; user_id: string; client_id: string }[]>`
      select g.store_id, g.user_id, c.client_id from mcp_grants g join mcp_clients c on c.id = g.client_id
       where g.revoked_at is null and g.store_id = any(${[w.storeId, s2.id]})`;
    const key = (r: { store_id: string; user_id: string; client_id: string }) => `${r.store_id}|${r.user_id}|${r.client_id}`;
    expect(live.map(key).sort()).toEqual(
      [
        `${w.storeId}|${u2.id}|${w.clientId}`,
        `${s2.id}|${w.userId}|${w.clientId}`,
        `${w.storeId}|${w.userId}|${otherClient}`,
        `${w.storeId}|${w.userId}|${w.clientId}`,
      ].sort(),
    );
  });

  it("returns null for a client that no longer exists, writing nothing", async () => {
    const w = await world();
    expect(await approve({ ...w, clientId: "dcr_gone" })).toBeNull();
    expect(await client`select 1 from mcp_grants where store_id = ${w.storeId}`).toHaveLength(0);
  });
});

suite("approveAuthorization — second factor (MCP-4 review)", () => {
  it("refuses a consent from a session without the factor once 2FA is on, writing nothing; with it, approves", async () => {
    const w = await world();
    await client`update users set totp_enabled = true where id = ${w.userId}`;
    await expect(approve(w)).rejects.toThrow(/Verifikasi 2 langkah/);
    const [n] = await client<{ n: number }[]>`select count(*)::int as n from mcp_grants where user_id = ${w.userId}`;
    expect(n.n).toBe(0);
    const ok = await consent.approveAuthorization({
      storeId: w.storeId,
      userId: w.userId,
      actor: w.email,
      clientId: w.clientId,
      scopes: ["orders:read"],
      resource: RESOURCE,
      redirectUri: REDIRECT,
      codeChallenge: CHALLENGE,
      sessionMfa: true,
    });
    expect(typeof ok).toBe("string");
  });
});

suite("findClient — CIMD (MCP-3c)", () => {
  const ok = (id: string, name: string, uris = [REDIRECT]) => async () => ({ ok: true as const, client: { clientId: id, name, redirectUris: uris } });
  const cimdId = () => `https://client-${randomUUID()}.example/oauth/metadata.json`;
  const cleanup = async (id: string) => {
    const [row] = await client<{ id: string }[]>`select id from mcp_clients where client_id = ${id}`;
    if (row) created.clients.push(row.id);
  };

  it("fetches, stores as kind cimd, and refreshes name + redirects on the next consent", async () => {
    const id = cimdId();
    expect(await consent.findClient(id, { fetchCimd: true, resolve: ok(id, "Satu") })).toEqual({ clientId: id, name: "Satu", redirectUris: [REDIRECT] });
    await cleanup(id);
    const again = await consent.findClient(id, { fetchCimd: true, resolve: ok(id, "Dua", ["https://client.example/new"]) });
    expect(again).toEqual({ clientId: id, name: "Dua", redirectUris: ["https://client.example/new"] });
    const rows = await client<{ kind: string }[]>`select kind from mcp_clients where client_id = ${id}`;
    expect(rows).toEqual([{ kind: "cimd" }]);
    // Without fetchCimd (the approve action, the token endpoint) the stored row is read, nothing is fetched.
    const never = vi.fn();
    expect(await consent.findClient(id, { resolve: never })).toMatchObject({ name: "Dua" });
    expect(never).not.toHaveBeenCalled();
  });

  it("a failed fetch refuses — it never falls back to the stored row", async () => {
    const id = cimdId();
    await consent.findClient(id, { fetchCimd: true, resolve: ok(id, "Lama") });
    await cleanup(id);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(await consent.findClient(id, { fetchCimd: true, resolve: async () => ({ ok: false, reason: "status 500" }) })).toBeNull();
    } finally {
      warn.mockRestore();
    }
  });

  it("never overwrites a registered (dcr) client that happens to share the id", async () => {
    const id = cimdId();
    const [c] = await client<{ id: string }[]>`
      insert into mcp_clients (client_id, kind, name, redirect_uris) values (${id}, 'dcr', 'Terdaftar', ${[REDIRECT]}) returning id`;
    created.clients.push(c.id);
    expect(await consent.findClient(id, { fetchCimd: true, resolve: ok(id, "Penyusup", ["https://evil.example/cb"]) })).toBeNull();
    const [row] = await client<{ name: string; kind: string }[]>`select name, kind from mcp_clients where id = ${c.id}`;
    expect(row).toEqual({ name: "Terdaftar", kind: "dcr" });
  });
});

suite("revokeToken (RFC 7009)", () => {
  async function connected() {
    const w = await world();
    const t = await exchange(w, (await approve(w))!);
    if (!t.ok) throw new Error("setup");
    return { w, access: t.body.access_token, refresh: t.body.refresh_token };
  }
  const liveTokens = (w: { clientId: string }) => client`
    select t.kind from mcp_tokens t join mcp_grants g on g.id = t.grant_id join mcp_clients c on c.id = g.client_id
     where c.client_id = ${w.clientId} and t.revoked_at is null`;

  it("a refresh token ends the whole grant, with an audit line", async () => {
    const { w, refresh } = await connected();
    await oauth.revokeToken({ token: refresh, clientId: w.clientId });
    expect(await liveTokens(w)).toHaveLength(0);
    const audit = await client<{ text: string }[]>`select text from platform_activity where store_id = ${w.storeId} order by ts`;
    expect(audit.map((a) => a.text).at(-1)).toContain("diputus oleh Seller");
  });

  it("an access token ends only itself", async () => {
    const { w, access } = await connected();
    await oauth.revokeToken({ token: access, clientId: w.clientId });
    expect((await liveTokens(w)).map((r) => r.kind)).toEqual(["refresh"]);
  });

  it("a token presented by another client, or no client, is left alone", async () => {
    const { w, refresh } = await connected();
    await oauth.revokeToken({ token: refresh, clientId: "dcr_someone_else" });
    await oauth.revokeToken({ token: refresh, clientId: null });
    await oauth.revokeToken({ token: refresh, clientId: "" });
    expect(await liveTokens(w)).toHaveLength(2);
  });
});
