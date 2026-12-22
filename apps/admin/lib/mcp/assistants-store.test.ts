import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";

/**
 * MCP-6: who sees which AI connection, and what ending one does, against real Postgres.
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
const RESOURCE = "https://app.tokophi.com/mcp";

let sql: Sql;
let store: typeof import("./assistants-store");
let principal: typeof import("./principal");
let shared: typeof import("@tokophi/db/mcp-grants");
let oauth: typeof import("./oauth");
const made = { accounts: [] as string[], stores: [] as string[], users: [] as string[], clients: [] as string[] };

beforeAll(async () => {
  process.env.MCP_STORES = "*";
  if (!URL) return;
  sql = postgres(URL, { max: 4 });
  h.db = drizzle(sql, { casing: "snake_case" });
  store = await import("./assistants-store");
  principal = await import("./principal");
  shared = await import("@tokophi/db/mcp-grants");
  oauth = await import("./oauth");
});
afterAll(async () => {
  delete process.env.MCP_STORES;
  if (!sql) return;
  await sql`delete from platform_activity where store_id = any(${made.stores})`;
  await sql`delete from mcp_clients where id = any(${made.clients})`;
  await sql`delete from store_users where store_id = any(${made.stores})`;
  await sql`delete from stores where id = any(${made.stores})`;
  await sql`delete from users where id = any(${made.users})`;
  await sql`delete from accounts where id = any(${made.accounts})`;
  await sql.end();
});

async function newStore() {
  const [a] = await sql<{ id: string }[]>`insert into accounts (name) values ('Asisten Acc') returning id`;
  const [s] = await sql<{ id: string }[]>`insert into stores (account_id, name, slug) values (${a.id}, 'Asisten', ${"asisten-" + randomUUID()}) returning id`;
  made.accounts.push(a.id);
  made.stores.push(s.id);
  return s.id;
}
async function member(storeId: string, role: string) {
  const [u] = await sql<{ id: string }[]>`insert into users (email, name) values (${randomUUID() + "@example.test"}, ${role}) returning id`;
  await sql`insert into store_users (store_id, user_id, role) values (${storeId}, ${u.id}, ${role})`;
  made.users.push(u.id);
  return { storeId, userId: u.id, role };
}
async function connect(v: { storeId: string; userId: string }) {
  const [c] = await sql<{ id: string }[]>`insert into mcp_clients (client_id, kind, name, redirect_uris) values (${"dcr_" + randomUUID()}, 'dcr', 'Asisten Uji', ${["https://example.test/cb"]}) returning id`;
  made.clients.push(c.id);
  const [g] = await sql<{ id: string }[]>`insert into mcp_grants (store_id, user_id, client_id, scopes, resource) values (${v.storeId}, ${v.userId}, ${c.id}, ${["orders:read"]}, ${RESOURCE}) returning id`;
  const token = oauth.newSecret();
  await sql`insert into mcp_tokens (token_hash, kind, grant_id, expires_at) values (${oauth.sha256Hex(token)}, 'access', ${g.id}, now() + interval '1 hour')`;
  return { id: g.id, works: async () => (await principal.resolveMcpPrincipal(token, "https://app.tokophi.com")).ok };
}
const ids = async (v: { storeId: string; userId: string; role: string }) => (await store.listAssistants(v, RESOURCE)).map((r) => r.id).sort();

suite("Asisten AI: the Seller's list (MCP-6)", () => {
  it("the owner sees every member's connection, an admin only their own, another store none", async () => {
    const s = await newStore();
    const owner = await member(s, "owner");
    const admin = await member(s, "admin");
    const stranger = await member(await newStore(), "owner");
    const a = await connect(owner);
    const b = await connect(admin);
    expect(await ids(owner)).toEqual([a.id, b.id].sort());
    expect(await ids(admin)).toEqual([b.id]);
    expect(await ids(stranger)).toEqual([]);
    expect(await store.disconnectAssistant(admin, a.id)).toBe(false);
    expect(await store.disconnectAssistant(stranger, a.id)).toBe(false);
    expect(await a.works()).toBe(true);
  });

  it("disconnecting ends the next call, names who did it, writes one audit line, and works once", async () => {
    const s = await newStore();
    const owner = await member(s, "owner");
    const g = await connect(await member(s, "admin"));
    expect(await g.works()).toBe(true);
    // Two tabs at once: exactly one of them ended it.
    const both = await Promise.all([store.disconnectAssistant(owner, g.id), store.disconnectAssistant(owner, g.id)]);
    expect(both.sort()).toEqual([false, true]);
    expect(await g.works()).toBe(false);
    expect(await store.disconnectAssistant(owner, g.id)).toBe(false);
    expect((await sql`select revoked_by, revoked_reason from mcp_grants where id = ${g.id}`)[0]).toMatchObject({ revoked_by: owner.userId, revoked_reason: "seller" });
    expect((await sql`select 1 from platform_activity where store_id = ${s}`).length).toBe(1);
  });

  it("a store taken off MCP_STORES: its token is refused at once, and it can still see and end the connection", async () => {
    const s = await newStore();
    const owner = await member(s, "owner");
    const g = await connect(owner);
    try {
      process.env.MCP_STORES = randomUUID();
      expect(await g.works()).toBe(false);
      expect(await ids(owner)).toEqual([g.id]);
      expect(await store.disconnectAssistant(owner, g.id)).toBe(true);
    } finally {
      process.env.MCP_STORES = "*";
    }
    expect(await g.works()).toBe(false);
  });

  it("does not list what the token check already refuses: demoted, password changed, idle, no live token, other address", async () => {
    const s = await newStore();
    const owner = await member(s, "owner");
    const demoted = await member(s, "admin");
    const rotated = await member(s, "admin");
    const idle = await member(s, "admin");
    await connect(demoted);
    await connect(rotated);
    const old = await connect(idle);
    const spent = await connect(owner);
    expect((await ids(owner)).length).toBe(4);
    expect(await store.listAssistants(owner, "https://staging.example.test/mcp")).toEqual([]);
    await sql`update mcp_tokens set expires_at = now() - interval '1 minute' where grant_id = ${spent.id}`;
    await sql`update store_users set role = 'staff' where user_id = ${demoted.userId}`;
    await sql`update users set password_hash = 'x:y' where id = ${rotated.userId}`;
    await sql`update mcp_grants set created_at = now() - interval '91 days' where id = ${old.id}`;
    expect(await ids(owner)).toEqual([]);
  });

  it("a removed member's assistant stays dead when the person is added back; others keep theirs", async () => {
    const s = await newStore();
    const owner = await member(s, "owner");
    const admin = await member(s, "admin");
    const kept = await connect(owner);
    const gone = await connect(admin);
    await sql`delete from store_users where user_id = ${admin.userId}`;
    expect(await shared.endStoreGrants(h.db, { storeId: s, userId: admin.userId }, "member_removed")).toBe(1);
    await sql`insert into store_users (store_id, user_id, role) values (${s}, ${admin.userId}, 'admin')`;
    expect(await gone.works()).toBe(false);
    expect(await kept.works()).toBe(true);
    // Super Admin's "Cabut semua" reaches this store only.
    const elsewhere = await connect(await member(await newStore(), "owner"));
    expect(await shared.endStoreGrants(h.db, { storeId: s }, "platform")).toBe(1);
    expect(await kept.works()).toBe(false);
    expect(await elsewhere.works()).toBe(true);
  });
});
