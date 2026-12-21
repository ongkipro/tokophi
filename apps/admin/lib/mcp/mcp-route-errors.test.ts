import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * MCP-4 review round 2: a failure INSIDE the SDK — `fetch()` rejecting, or its streamed body erroring after
 * `fetch()` resolved — must come back as our own 500 (JSON-RPC -32603, `Cache-Control: no-store`), never as the
 * framework's bare error page. No database: the principal, the rate limiter and the SDK are stubbed.
 */
const h = vi.hoisted(() => ({ fetch: null as null | (() => Promise<Response>) }));

vi.mock("@modelcontextprotocol/server", () => ({
  createMcpHandler: () => ({ fetch: () => h.fetch!() }),
}));
vi.mock("@/lib/mcp/principal", () => ({
  resolveMcpPrincipal: async () => ({
    ok: true,
    principal: {
      storeId: "s",
      userId: "u",
      role: "owner",
      scopes: ["orders:read"],
      grantId: "g",
      clientId: "c",
      expiresAt: 0,
    },
  }),
  touchGrant: async () => {},
}));
vi.mock("@tokophi/lib/cache", () => ({ rateLimit: () => ({ ok: true, retryAfterMs: 0 }) }));
vi.mock("@/lib/mcp/server", () => ({ buildMcpServer: () => ({}) }));

const ISS = "https://app.example.test";
const call = async () => {
  const { POST } = await import("../../app/mcp/route");
  return POST(
    new Request(`${ISS}/mcp`, {
      method: "POST",
      headers: { authorization: "Bearer t0ken", "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    }),
  );
};

describe("/mcp — an SDK failure is our 500", () => {
  afterEach(() => {
    delete process.env.MCP_ISSUER;
    vi.restoreAllMocks();
  });

  for (const [name, make] of [
    ["fetch() rejects", () => Promise.reject(new Error("boom"))],
    [
      "the body stream errors after fetch() resolved",
      async () =>
        new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(new TextEncoder().encode('{"jsonrpc"'));
              c.error(new Error("stream broke"));
            },
          }),
        ),
    ],
  ] as const) {
    it(name, async () => {
      process.env.MCP_ISSUER = ISS;
      vi.spyOn(console, "error").mockImplementation(() => {});
      h.fetch = make;
      const res = await call();
      expect(res.status).toBe(500);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.json()).toMatchObject({ jsonrpc: "2.0", error: { code: -32603 } });
    });
  }
});
