import { createHash, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres, { type Sql } from "postgres";
import { z } from "zod";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";

/**
 * MCP-4 against real Postgres (migration 0144) and the real SDK:
 *   · `resolveMcpPrincipal` reads store + role from the rows on EVERY call: demotion, removal, a password change,
 *     a revoked grant, a refresh token and a foreign audience all refuse;
 *   · `mcpGate` runs the body as `tokophi_app` with `app.store_id` = the TOKEN's store — another store's rows are
 *     invisible even when the body asks for them by id;
 *   · a tool the role or the grant lacks is not listed, and is refused if called anyway;
 *   · `/mcp`: 401 challenge, foreign Origin 403, GET/DELETE 405, both protocol eras answer, no session id is
 *     minted, the per-grant rate limit holds.
 */
const h = vi.hoisted(() => ({
  db: null as unknown as PostgresJsDatabase,
  tenants: [] as string[],
}));
vi.mock("@tokophi/db", async () => ({
  get db() {
    return h.db;
  },
  schema: await import("@tokophi/db/schema"),
}));
// The real `withTenant` shape (lib/tenant.ts → @tokophi/db rls.ts): GUC + restricted role in one transaction.
vi.mock("@/lib/tenant", () => ({
  withTenant: <T>(storeId: string, fn: (tx: PostgresJsDatabase) => Promise<T>) =>
    h.db.transaction(async (tx) => {
      h.tenants.push(storeId);
      await tx.execute(sql`select set_config('app.store_id', ${storeId}, true)`);
      await tx.execute(sql`set local role tokophi_app`);
      return fn(tx as unknown as PostgresJsDatabase);
    }),
  withCurrentTenant: () => {
    throw new Error("an MCP path read the cookie tenant");
  },
}));

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
const ISS = "https://app.tokophi.com";
const RESOURCE = `${ISS}/mcp`;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

let client: Sql;
let principalMod: typeof import("./principal");
let serverMod: typeof import("./server");
const created = {
  accounts: [] as string[],
  stores: [] as string[],
  users: [] as string[],
  clients: [] as string[],
};

beforeAll(async () => {
  process.env.MCP_STORES = "*";
  if (!URL) return;
  client = postgres(URL, { max: 4 });
  h.db = drizzle(client, { casing: "snake_case" });
  principalMod = await import("./principal");
  serverMod = await import("./server");
});
afterEach(() => {
  delete process.env.MCP_ISSUER;
  h.tenants.length = 0;
});
afterAll(async () => {
  delete process.env.MCP_STORES;
  if (!client) return;
  if (created.clients.length) await client`delete from mcp_clients where id = any(${created.clients})`;
  if (created.stores.length) await client`delete from platform_activity where store_id = any(${created.stores})`;
  if (created.stores.length) await client`delete from orders where store_id = any(${created.stores})`;
  if (created.stores.length) await client`delete from store_users where store_id = any(${created.stores})`;
  if (created.stores.length) await client`delete from stores where id = any(${created.stores})`;
  if (created.users.length) await client`delete from users where id = any(${created.users})`;
  if (created.accounts.length) await client`delete from accounts where id = any(${created.accounts})`;
  await client.end();
});

/** Store A (the token's), store B (a stranger's, with one order), an admin of A, a live grant + token pair. */
async function world(opts: { scopes?: string[]; role?: string; resource?: string } = {}) {
  const n = randomUUID();
  const [a] = await client<{ id: string }[]>`insert into accounts (name) values ('MCP Acc') returning id`;
  const [sA] = await client<
    { id: string }[]
  >`insert into stores (account_id, name, slug) values (${a.id}, 'MCP A', ${"mcp-a-" + n}) returning id`;
  const [sB] = await client<
    { id: string }[]
  >`insert into stores (account_id, name, slug) values (${a.id}, 'MCP B', ${"mcp-b-" + n}) returning id`;
  const [u] = await client<
    { id: string }[]
  >`insert into users (email, name) values (${"mcp-" + n + "@example.test"}, 'Admin') returning id`;
  await client`insert into store_users (store_id, user_id, role) values (${sA.id}::uuid, ${u.id}::uuid, ${opts.role ?? "admin"}::store_user_role)`;
  const [c] = await client<{ id: string }[]>`
    insert into mcp_clients (client_id, kind, name, redirect_uris) values (${"dcr_" + n}, 'dcr', 'Asisten Uji', ${["https://claude.ai/cb"]}) returning id`;
  const [g] = await client<{ id: string }[]>`
    insert into mcp_grants (store_id, user_id, client_id, scopes, resource)
    values (${sA.id}, ${u.id}, ${c.id}, ${opts.scopes ?? ["orders:read"]}, ${opts.resource ?? RESOURCE}) returning id`;
  const access = `at_${n}`;
  const refresh = `rt_${n}`;
  await client`insert into mcp_tokens (token_hash, grant_id, kind, expires_at) values
    (${sha(access)}, ${g.id}, 'access', now() + interval '1 hour'),
    (${sha(refresh)}, ${g.id}, 'refresh', now() + interval '30 days')`;
  const [o] = await client<{ id: string }[]>`
    insert into orders (store_id, number) values (${sB.id}, ${"B-" + n.slice(0, 8)}) returning id`;
  created.accounts.push(a.id);
  created.stores.push(sA.id, sB.id);
  created.users.push(u.id);
  created.clients.push(c.id);
  return {
    storeA: sA.id,
    storeB: sB.id,
    userId: u.id,
    grantId: g.id,
    access,
    refresh,
    foreignOrder: o.id,
  };
}

const resolve = (token: string) => principalMod.resolveMcpPrincipal(token, ISS);
const reasonOf = async (token: string) => {
  const r = await resolve(token);
  return r.ok ? "ok" : r.reason;
};

suite("resolveMcpPrincipal (real rows)", () => {
  it("resolves the token's store and the CURRENT role, and refuses as soon as the rows change", async () => {
    const w = await world();
    const r = await resolve(w.access);
    expect(r).toMatchObject({
      ok: true,
      principal: {
        storeId: w.storeA,
        userId: w.userId,
        role: "admin",
        grantId: w.grantId,
        scopes: ["orders:read"],
      },
    });
    expect(await reasonOf(w.refresh)).toBe("not_access");
    expect(await reasonOf("at_nobody")).toBe("unknown");

    await client`update store_users set role = 'staff' where store_id = ${w.storeA} and user_id = ${w.userId}`;
    expect(await reasonOf(w.access)).toBe("role_cannot_connect");
    await client`update store_users set role = 'admin' where store_id = ${w.storeA} and user_id = ${w.userId}`;
    expect(await reasonOf(w.access)).toBe("ok");

    await client`update users set password_hash = 'rotated' where id = ${w.userId}`; // trigger stamps password_changed_at
    expect(await reasonOf(w.access)).toBe("password_changed");
  });

  it("member removed, grant revoked, token revoked, foreign audience", async () => {
    const removed = await world();
    // Still an admin of ANOTHER store: that membership must not stand in for the grant's store.
    await client`insert into store_users (store_id, user_id, role) values (${removed.storeB}::uuid, ${removed.userId}::uuid, 'owner'::store_user_role)`;
    await client`delete from store_users where store_id = ${removed.storeA} and user_id = ${removed.userId}`;
    expect(await reasonOf(removed.access)).toBe("member_removed");

    const ended = await world();
    await client`update mcp_grants set revoked_at = now(), revoked_reason = 'seller' where id = ${ended.grantId}`;
    expect(await reasonOf(ended.access)).toBe("grant_revoked");

    const tok = await world();
    await client`update mcp_tokens set revoked_at = now() where token_hash = ${sha(tok.access)}`;
    expect(await reasonOf(tok.access)).toBe("revoked");

    const other = await world({ resource: "https://evil.example/mcp" });
    expect(await reasonOf(other.access)).toBe("wrong_resource");
  });
});

describe("toJsonText", () => {
  it("serialises bigint money as a number (safe) or a string (unsafe), and undefined as null", async () => {
    const { toJsonText } = await import("./server");
    expect(toJsonText({ total: BigInt(178500), huge: BigInt(2) ** BigInt(60), none: undefined })).toBe(
      '{"total":178500,"huge":"1152921504606846976"}',
    );
    expect(toJsonText(undefined)).toBe("null");
  });
});

suite("revokeUserGrants (2FA enrolment)", () => {
  it("ends every live grant the person holds, in every store, with one audit line each", async () => {
    const w = await world();
    const [c] = await client<{ id: string }[]>`select client_id as id from mcp_grants where id = ${w.grantId}`;
    const [g2] = await client<{ id: string }[]>`
      insert into mcp_grants (store_id, user_id, client_id, scopes, resource)
      values (${w.storeB}, ${w.userId}, ${c.id}, ${["orders:read"]}, ${RESOURCE}) returning id`;
    const { revokeUserGrants } = await import("./oauth-store");
    expect(await revokeUserGrants(w.userId, "second_factor")).toBe(2);
    expect(await reasonOf(w.access)).toBe("revoked"); // the grant's tokens die with it, checked first
    const rows = await client<{ id: string; reason: string }[]>`
      select id, revoked_reason as reason from mcp_grants where id in (${w.grantId}, ${g2.id}) order by id`;
    expect(rows.every((r) => r.reason === "second_factor")).toBe(true);
    const audit = await client<{ n: number }[]>`
      select count(*)::int as n from platform_activity
      where store_id in (${w.storeA}, ${w.storeB}) and text like '%verifikasi 2 langkah diaktifkan%'`;
    expect(audit[0].n).toBe(2);
    expect(await revokeUserGrants(w.userId, "second_factor")).toBe(0); // nothing live left, nothing written
  });
});

/** Drive a server built for `principal` with one JSON-RPC message, the way the route does. */
async function call(server: import("@modelcontextprotocol/server").McpServer, body: unknown) {
  const tx = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(tx);
  try {
    const res = await tx.handleRequest(
      new Request("http://in-process/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-11-25",
        },
        body: JSON.stringify(body),
      }),
    );
    return (await res.json()) as {
      result?: Record<string, unknown>;
      error?: { code: number; message: string };
    };
  } finally {
    await tx.close();
    await server.close();
  }
}

suite("mcpGate + tool visibility (real RLS)", () => {
  const probe = (storeB: string, orderId: string): import("./server").McpTool => ({
    name: "probe_orders",
    title: "Probe",
    description: "test tool",
    capability: "orders:read",
    inputSchema: z.object({}),
    run: async (_args, tx) => {
      const [me] = await tx.execute<{ who: string }>(sql`select current_user as who`);
      const byStore = await tx.execute(sql`select id from orders where store_id = ${storeB}`);
      const byId = await tx.execute(sql`select id from orders where id = ${orderId}`);
      return { who: me.who, byStore: byStore.length, byId: byId.length, totalIdr: BigInt(178500) };
    },
  });
  const money: import("./server").McpTool = {
    name: "probe_finance",
    title: "Finance",
    description: "test tool",
    capability: "finance:read",
    inputSchema: z.object({}),
    run: async () => ({ leaked: true }),
  };

  it("runs as tokophi_app in the TOKEN's store; another store's order is invisible by store and by id", async () => {
    const w = await world();
    const r = await resolve(w.access);
    if (!r.ok) throw new Error(r.reason);
    const server = serverMod.buildMcpServer(r.principal, [probe(w.storeB, w.foreignOrder), money]);
    const out = await call(server, {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "probe_orders", arguments: {} },
    });
    const text = (out.result?.content as { text: string }[])[0].text;
    expect(JSON.parse(text)).toEqual({
      who: "tokophi_app",
      byStore: 0,
      byId: 0,
      totalIdr: 178500, // bigint money crosses as a number (toJsonText), not a serialisation error
    });
    expect(h.tenants).toEqual([w.storeA]);
  });

  it("lists only tools the role AND the grant allow; a hidden one is refused, and its body never runs", async () => {
    const w = await world({ scopes: ["orders:read"] }); // admin may read finance, but the Seller did not grant it
    const r = await resolve(w.access);
    if (!r.ok) throw new Error(r.reason);
    const tools = [probe(w.storeB, w.foreignOrder), money];
    const listed = await call(serverMod.buildMcpServer(r.principal, tools), {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: {},
    });
    expect((listed.result?.tools as { name: string }[]).map((t) => t.name)).toEqual(["probe_orders"]);

    const refused = await call(serverMod.buildMcpServer(r.principal, tools), {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "probe_finance", arguments: {} },
    });
    expect(JSON.stringify(refused)).not.toContain("leaked");
    expect(refused.error ?? (refused.result as { isError?: boolean })?.isError).toBeTruthy();
    expect(h.tenants).toEqual([]);
  });

  it("mcpGate itself refuses a scope the grant lacks and a capability the role lacks, before any transaction", async () => {
    const { mcpGate, McpScopeError } = await import("./gate");
    const { ForbiddenError } = await import("@/lib/rbac");
    const p = {
      storeId: "s",
      userId: "u",
      role: "admin",
      scopes: ["orders:read"],
      grantId: "g",
      clientId: "c",
      expiresAt: 0,
    };
    await expect(mcpGate(p, "finance:read", async () => 1)).rejects.toBeInstanceOf(McpScopeError);
    await expect(
      mcpGate({ ...p, role: "gudang", scopes: ["orders:read"] }, "orders:read", async () => 1),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(h.tenants).toEqual([]);
  });
});

/** A JSON-RPC response body: plain JSON (modern era, `responseMode: json`) or one SSE `message` event (legacy era). */
async function rpcBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!(res.headers.get("content-type") ?? "").includes("text/event-stream")) return JSON.parse(text);
  const data = text.split("\n").find((l) => l.startsWith("data: "));
  return JSON.parse(data!.slice(6));
}

suite("/mcp route", () => {
  const post = async (init: { token?: string; origin?: string; body: unknown; version?: string; method?: string }) => {
    const { POST } = await import("../../app/mcp/route");
    const headers: Record<string, string> = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": init.version ?? "2025-11-25",
    };
    if (init.token) headers.authorization = `Bearer ${init.token}`;
    if (init.origin) headers.origin = init.origin;
    if (init.method) headers["mcp-method"] = init.method; // required by 2026-07-28 for every request
    return POST(
      new Request(RESOURCE, {
        method: "POST",
        headers,
        body: JSON.stringify(init.body),
      }),
    );
  };
  const INIT = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "t", version: "1" },
    },
  };

  it("401 with the RFC 9728 pointer; invalid_token for a bad bearer; 403 for a foreign Origin", async () => {
    process.env.MCP_ISSUER = ISS;
    const none = await post({ body: INIT });
    expect(none.status).toBe(401);
    expect(none.headers.get("www-authenticate")).toBe(
      `Bearer resource_metadata="${ISS}/.well-known/oauth-protected-resource/mcp"`,
    );
    const bad = await post({ token: "at_nobody", body: INIT });
    expect(bad.status).toBe(401);
    expect(bad.headers.get("www-authenticate")).toContain('error="invalid_token"');
    const w = await world();
    const foreign = await post({
      token: w.access,
      origin: "https://evil.example",
      body: INIT,
    });
    expect(foreign.status).toBe(403);
    const own = await post({ token: w.access, origin: ISS, body: INIT });
    expect(own.status).toBe(200);
  });

  it("answers the legacy initialize era and the 2026-07-28 discover era; never mints a session id", async () => {
    process.env.MCP_ISSUER = ISS;
    const w = await world();
    const legacy = await post({ token: w.access, body: INIT });
    expect(legacy.status).toBe(200);
    expect(legacy.headers.get("mcp-session-id")).toBeNull();
    expect(await rpcBody(legacy)).toMatchObject({
      result: {
        protocolVersion: "2025-11-25",
        serverInfo: { name: "tokophi-seller" },
      },
    });

    const modern = await post({
      token: w.access,
      version: "2026-07-28",
      method: "server/discover",
      body: {
        jsonrpc: "2.0",
        id: 2,
        method: "server/discover",
        params: {
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientInfo": { name: "t", version: "1" },
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        },
      },
    });
    const body = (await rpcBody(modern)) as {
      result?: { supportedVersions?: string[] };
    };
    expect(modern.status, JSON.stringify(body)).toBe(200);
    expect(body.result?.supportedVersions).toContain("2026-07-28");
    expect(modern.headers.get("mcp-session-id")).toBeNull();
  });

  it("a present but malformed Authorization header is invalid_token, not a plain challenge", async () => {
    process.env.MCP_ISSUER = ISS;
    const { POST } = await import("../../app/mcp/route");
    for (const authorization of [
      "Bearer bad token",
      "Bearer invalid!token",
      "Basic dXNlcjpwYXNz",
      "Bearer",
      // Well-formed but unknown — including values that look like the parser's own outcome names.
      "Bearer absent",
      "Bearer malformed",
    ]) {
      const res = await POST(new Request(RESOURCE, { method: "POST", headers: { authorization }, body: "{}" }));
      expect(res.status, authorization).toBe(401);
      expect(res.headers.get("www-authenticate"), authorization).toContain('error="invalid_token"');
    }
  });

  it("the 64 KB cap counts BYTES on the wire: multi-byte text and a chunked body with no length are refused", async () => {
    process.env.MCP_ISSUER = ISS;
    const w = await world();
    const { POST } = await import("../../app/mcp/route");
    const auth = { authorization: `Bearer ${w.access}`, "content-type": "application/json" };
    // 30 000 characters, 90 000 bytes: under the cap by length, over it by bytes.
    const wide = JSON.stringify({ ...INIT, params: { ...INIT.params, pad: "€".repeat(30_000) } });
    expect(wide.length).toBeLessThan(64 * 1024);
    expect((await POST(new Request(RESOURCE, { method: "POST", headers: auth, body: wide }))).status).toBe(413);
    // A stream with no Content-Length that never stops: refused once it passes the cap, not read to the end.
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(c) {
        pulled++;
        c.enqueue(new Uint8Array(16 * 1024).fill(0x20));
      },
    });
    const chunked = new Request(RESOURCE, {
      method: "POST",
      headers: auth,
      body: endless,
      duplex: "half",
    } as RequestInit);
    expect((await POST(chunked)).status).toBe(413);
    expect(pulled).toBeLessThan(10);
    // A Content-Length that is not a plain number is refused before reading.
    const lying = new Request(RESOURCE, { method: "POST", headers: { ...auth, "content-length": "1e9" }, body: "{}" });
    expect([400, 413]).toContain((await POST(lying)).status);
  });

  it("GET and DELETE are 405 when enabled; a non-JSON body is 400", async () => {
    process.env.MCP_ISSUER = ISS;
    const { GET, DELETE } = await import("../../app/mcp/route");
    expect(GET().status).toBe(405);
    expect(DELETE().status).toBe(405);
    const w = await world();
    const { POST } = await import("../../app/mcp/route");
    const res = await POST(
      new Request(RESOURCE, {
        method: "POST",
        headers: {
          authorization: `Bearer ${w.access}`,
          "content-type": "application/json",
        },
        body: "{",
      }),
    );
    expect(res.status).toBe(400);
  });

  it("the per-grant limit: the 61st call in a minute is 429, and another grant is unaffected", async () => {
    process.env.MCP_ISSUER = ISS;
    const w = await world();
    const other = await world();
    const statuses: number[] = [];
    for (let i = 0; i < 61; i++) statuses.push((await post({ token: w.access, body: { ...INIT, id: i } })).status);
    expect(statuses.slice(0, 60).every((s) => s === 200)).toBe(true);
    expect(statuses[60]).toBe(429);
    expect((await post({ token: other.access, body: INIT })).status).toBe(200);
  });
});
