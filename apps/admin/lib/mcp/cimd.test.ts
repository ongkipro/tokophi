import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createServer, request as httpRequest, type Server } from "node:http";
import { lookup as realLookup, type LookupAddress } from "node:dns";
import type { AddressInfo } from "node:net";
import {
  CIMD_MAX_BYTES,
  cimdGet,
  isPublicAddress,
  parseCimdClientId,
  publicOnlyLookup,
  resolveCimdClient,
  type CimdResponse,
} from "./cimd";

/**
 * MCP-3c: the CIMD fetcher is an outbound request to a URL a stranger chose. Proven here:
 *   · special-use addresses (private, loopback, link-local/metadata, CGNAT, mapped, ULA, …) are refused, public
 *     ones pass;
 *   · a client_id that would skip the address check (IP literal, single-label name, odd port) is never fetched;
 *   · the lookup refuses a name if ANY of its addresses is special-use, in both lookup modes;
 *   · a real socket to `localhost` is refused inside lookup, before any connection;
 *   · against a real local server: redirects are not followed, >5 KB is cut off, a stalled server times out;
 *   · the document must name itself, have a name, and pass the dynamic-registration rules.
 */
describe("isPublicAddress", () => {
  it("refuses special-use addresses", () => {
    for (const a of [
      "0.0.0.0",
      "10.1.2.3",
      "100.64.0.1",
      "127.0.0.1",
      "169.254.169.254", // cloud metadata
      "172.16.5.4",
      "172.31.255.255",
      "192.168.1.1",
      "192.0.2.1",
      "198.18.0.1",
      "224.0.0.1",
      "255.255.255.255",
      "::",
      "::1",
      "::ffff:127.0.0.1",
      "::ffff:8.8.8.8", // mapped addresses are refused wholesale
      "::ffff:0:7f00:1", // SIIT IPv4-translated 127.0.0.1
      "::7f00:1", // deprecated IPv4-compatible 127.0.0.1
      "::a9fe:a9fe", // IPv4-compatible link-local
      "fec0::1", // deprecated site-local
      "3fff::1", // documentation (RFC 9637)
      "5f00::1", // SRv6 SIDs
      "100:0:0:1::1", // dummy prefix
      "2001:0:4136:e378::1", // Teredo
      "64:ff9b::a00:1",
      "2001:db8::1",
      "2002:a00:1::1",
      "fc00::1",
      "fd12:3456::1",
      "fe80::1",
      "ff02::1",
      "not-an-ip",
      "",
    ]) {
      expect(isPublicAddress(a), a).toBe(false);
    }
  });
  it("accepts public unicast addresses", () => {
    for (const a of ["8.8.8.8", "1.1.1.1", "104.18.0.1", "172.32.0.1", "2606:4700:4700::1111", "2a00:1450:4001::1"]) {
      expect(isPublicAddress(a), a).toBe(true);
    }
  });
});

describe("parseCimdClientId", () => {
  it("accepts a canonical https URL with a path on a dotted DNS name", () => {
    expect(parseCimdClientId("https://claude.ai/oauth/claude-code-client-metadata")?.hostname).toBe("claude.ai");
  });
  it("refuses anything that could skip the address check or is not canonical", () => {
    for (const id of [
      null,
      "",
      "dcr_abc",
      "http://claude.ai/meta",
      "https://claude.ai",
      "https://claude.ai/",
      "https://127.0.0.1/meta",
      "https://[::1]/meta",
      "https://2130706433/meta", // integer IPv4 — the URL parser turns it into 127.0.0.1
      "https://localhost/meta",
      "https://metadata/computeMetadata",
      "https://claude.ai:8443/meta",
      "https://u:p@claude.ai/meta",
      "https://claude.ai/meta#x",
      "https://claude.ai/meta#",
      "https://CLAUDE.ai/meta",
      "https://claude.ai/a/../meta",
      "https://claude.ai./meta",
      `https://claude.ai/${"x".repeat(2000)}`,
    ]) {
      expect(parseCimdClientId(id), String(id)).toBeNull();
    }
  });
});

describe("publicOnlyLookup", () => {
  const fake = (addresses: LookupAddress[]) =>
    ((_h: string, _o: unknown, cb: (e: Error | null, a: LookupAddress[]) => void) => cb(null, addresses)) as unknown as typeof realLookup;
  const run = (addresses: LookupAddress[], all: boolean) =>
    new Promise<{ err: NodeJS.ErrnoException | null; a?: unknown; f?: number }>((resolve) =>
      publicOnlyLookup(fake(addresses))("x.example", { all }, (err, a, f) => resolve({ err, a, f })),
    );

  it("refuses when ANY address is special-use (rebinding-style mixed answers)", async () => {
    for (const all of [true, false]) {
      const r = await run([{ address: "8.8.8.8", family: 4 }, { address: "10.0.0.5", family: 4 }], all);
      expect(r.err?.code, `all=${all}`).toBe("ESPECIALUSE");
    }
    expect((await run([], false)).err?.code).toBe("ESPECIALUSE");
  });
  it("passes public answers through in both modes", async () => {
    const list = [{ address: "8.8.8.8", family: 4 }, { address: "2606:4700:4700::1111", family: 6 }];
    expect(await run(list, true)).toEqual({ err: null, a: list, f: undefined });
    expect(await run(list, false)).toEqual({ err: null, a: "8.8.8.8", f: 4 });
  });
  it("narrows to the requested family only AFTER checking every address", async () => {
    const list = [{ address: "2606:4700:4700::1111", family: 6 }, { address: "8.8.8.8", family: 4 }];
    const r = await new Promise<{ a?: unknown; f?: number }>((resolve) =>
      publicOnlyLookup(fake(list))("x.example", { family: 4 }, (_e, a, f) => resolve({ a, f })),
    );
    expect(r).toEqual({ a: "8.8.8.8", f: 4 });
    const mixed = [{ address: "8.8.8.8", family: 4 }, { address: "fd00::1", family: 6 }];
    const m = await new Promise<NodeJS.ErrnoException | null>((resolve) =>
      publicOnlyLookup(fake(mixed))("x.example", { family: 4 }, (e) => resolve(e)),
    );
    expect(m?.code).toBe("ESPECIALUSE"); // the private AAAA still refuses an IPv4-only connect
  });
  it("a real https request to localhost is refused inside lookup, before connecting", async () => {
    await expect(cimdGet(new URL("https://localhost/meta"))).rejects.toMatchObject({ code: "ESPECIALUSE" });
  });
  it("a direct cimdGet to an IP-literal host is refused (Node would skip lookup)", async () => {
    for (const u of ["https://127.0.0.1/meta", "https://[::1]/meta", "https://169.254.169.254/latest/meta-data/"]) {
      await expect(cimdGet(new URL(u)), u).rejects.toMatchObject({ code: "ESPECIALUSE" });
    }
  });
});

describe("cimdGet against a real local server", () => {
  let server: Server;
  let base: string;
  const drips: import("node:http").ServerResponse[] = [];
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === "/redirect") {
        res.writeHead(302, { location: "http://127.0.0.1:1/elsewhere" });
        return res.end();
      }
      if (req.url === "/redirect-drip") {
        // A redirect whose body never ends: must not keep the socket (or the 5 s budget) alive.
        res.writeHead(302, { location: "http://127.0.0.1:1/elsewhere" });
        res.write("x");
        drips.push(res);
        return;
      }
      if (req.url === "/big") {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end("x".repeat(CIMD_MAX_BYTES + 1));
      }
      if (req.url === "/stall") {
        res.writeHead(200, { "content-type": "application/json" });
        return res.write("{"); // never ends
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"ok":true}');
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });
  // Plain http + the system resolver, ONLY to reach the local server; production is https + publicOnlyLookup.
  const get = (path: string) => cimdGet(new URL(base + path), { request: httpRequest as never, lookup: realLookup as never });

  it("reads a small JSON body", async () => {
    expect(await get("/ok")).toEqual({ status: 200, contentType: "application/json", body: '{"ok":true}' });
  });
  it("does NOT follow a redirect", async () => {
    expect(await get("/redirect")).toMatchObject({ status: 302, body: "" });
  });
  it("drops the socket of a non-200 response instead of draining an endless body", async () => {
    expect(await get("/redirect-drip")).toMatchObject({ status: 302, body: "" });
    const res = drips.at(-1)!;
    await vi.waitFor(() => expect(res.socket?.destroyed ?? true).toBe(true), { timeout: 2_000 });
  });
  it("cuts off a body over 5 KB", async () => {
    await expect(get("/big")).rejects.toThrow(/5 KB/);
  });
  it("times out a stalled response", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const p = get("/stall");
      const settled = expect(p).rejects.toThrow(/timed out/);
      await vi.advanceTimersByTimeAsync(5_001);
      await settled;
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("resolveCimdClient", () => {
  const ID = "https://client.example/oauth/metadata.json";
  const doc = (over: Record<string, unknown> = {}) =>
    JSON.stringify({ client_id: ID, client_name: "Asisten Uji", redirect_uris: ["https://client.example/cb"], token_endpoint_auth_method: "none", ...over });
  const fetcher = (r: Partial<CimdResponse>) => async () => ({ status: 200, contentType: "application/json", body: doc(), ...r });

  it("accepts application/json with parameters and +json suffixes", async () => {
    for (const contentType of ["application/json; charset=utf-8", "Application/JSON", "application/oauth-client+json"]) {
      expect((await resolveCimdClient(ID, fetcher({ contentType }))).ok, contentType).toBe(true);
    }
  });
  it("accepts a valid self-describing document", async () => {
    expect(await resolveCimdClient(ID, fetcher({}))).toEqual({
      ok: true,
      client: { clientId: ID, name: "Asisten Uji", redirectUris: ["https://client.example/cb"] },
    });
  });
  it("refuses every malformed or mismatched document, and transport failures", async () => {
    const cases: [string, Partial<CimdResponse> | (() => Promise<CimdResponse>)][] = [
      ["redirect", { status: 302, body: "" }],
      ["not json type", { contentType: "text/html" }],
      ["json only as a parameter", { contentType: "text/html; profile=json" }],
      ["json as a subtype word", { contentType: "text/json-ish" }],
      ["not json body", { body: "<html>" }],
      ["array", { body: "[]" }],
      ["other client_id", { body: doc({ client_id: "https://evil.example/meta" }) }],
      ["no name", { body: doc({ client_name: undefined }) }],
      ["blank name", { body: doc({ client_name: "  " }) }],
      ["bad redirect", { body: doc({ redirect_uris: ["http://client.example/cb"] }) }],
      ["no redirects", { body: doc({ redirect_uris: [] }) }],
      ["confidential client", { body: doc({ token_endpoint_auth_method: "client_secret_basic" }) }],
      ["throws", async () => Promise.reject(new Error("ECONNRESET"))],
    ];
    for (const [name, r] of cases) {
      const res = await resolveCimdClient(ID, typeof r === "function" ? r : fetcher(r));
      expect(res.ok, name).toBe(false);
    }
  });
  it("never fetches an id that is not a CIMD URL", async () => {
    const spy = vi.fn(fetcher({}));
    expect((await resolveCimdClient("https://127.0.0.1/meta", spy)).ok).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });
});
