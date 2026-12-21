/**
 * Seller MCP — Client ID Metadata Documents (CIMD, draft-ietf-oauth-client-id-metadata-document; plan §4.1).
 *
 * A CIMD client's `client_id` IS an https URL; the authorization server fetches the JSON document there to learn
 * the client's name and redirect URIs. That is an OUTBOUND request to a URL a stranger chose, made from inside
 * the admin container — server-side request forgery unless every one of these holds:
 *
 *   · the URL: https, default port, a dotted DNS name (no IP literal: Node connects to an IP literal WITHOUT
 *     calling `lookup`, so it would skip the address check below), no userinfo/fragment, a real path, canonical;
 *   · the address: resolved inside the socket's own `lookup`, and EVERY address the name resolves to must be
 *     public (`isPublicAddress`). The socket then connects to exactly the address that was checked — a second,
 *     separate resolution (check-then-fetch) is what DNS rebinding exploits;
 *   · the response: status 200 only — redirects are NOT followed (the draft: MUST NOT); at most 5 KB; 5 s
 *     total; JSON;
 *   · the document: `client_id` equals the URL exactly, a `client_name`, and redirect URIs that pass the same
 *     rules as dynamic registration (`validateDcrBody`), public client (`none`) only.
 *
 * `server-only` is deliberately NOT imported here: the module has no secrets and the pure parts are unit-tested.
 * Its only caller is `consent-store.ts`, which is server-only.
 */
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request as httpsRequest, type RequestOptions } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { validateDcrBody } from "./oauth";

export const CIMD_MAX_BYTES = 5 * 1024;
export const CIMD_TIMEOUT_MS = 5_000;

/**
 * Special-use ranges (IANA IPv4/IPv6 Special-Purpose Address Registries) — anything not globally reachable, plus
 * the translation/tunnel prefixes that can carry an embedded private IPv4 address. Refusing a few rarely-used
 * global ranges with them is the safe direction.
 */
// TWO lists, one per family, on purpose: Node's BlockList matches an IPv4 address against IPv6 rules through its
// IPv4-mapped form, so one shared list holding `::ffff:0:0/96` refused EVERY IPv4 address (caught by
// cimd.test.ts — 8.8.8.8 came back "not public").
const SPECIAL_V4 = new BlockList();
const SPECIAL_V6 = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8], // "this network"
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // CGNAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local — includes the cloud metadata address 169.254.169.254
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.88.99.0", 24], // 6to4 relay anycast
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved + broadcast
] as const) {
  SPECIAL_V4.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [
  ["::", 127], // unspecified + loopback
  ["::ffff:0:0", 96], // IPv4-mapped — would smuggle any IPv4 past the IPv4 list
  ["64:ff9b::", 96], // NAT64
  ["64:ff9b:1::", 48], // local-use NAT64
  ["100::", 64], // discard
  ["2001::", 23], // IETF protocol assignments (Teredo included)
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4 — embeds an IPv4 address
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["ff00::", 8], // multicast
] as const) {
  SPECIAL_V6.addSubnet(net, prefix, "ipv6");
}

/** True only for a syntactically valid, globally reachable unicast address. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return false;
  return family === 4 ? !SPECIAL_V4.check(address, "ipv4") : !SPECIAL_V6.check(address, "ipv6");
}

/** The client_id as a fetchable CIMD URL, or null when it is not one we will fetch. */
export function parseCimdClientId(clientId: string | null | undefined): URL | null {
  if (typeof clientId !== "string" || clientId.length === 0 || clientId.length > 2000) return null;
  let u: URL;
  try {
    u = new URL(clientId);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.port !== "" || u.username || u.password || u.hash || clientId.includes("#")) return null;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) !== 0) return null; // an IP literal bypasses `lookup`
  if (!host.includes(".") || host.endsWith(".")) return null; // single-label (localhost, internal names) or FQDN dot
  if (u.pathname === "/" || u.pathname === "") return null; // the draft requires a path component
  if (u.href !== clientId) return null; // canonical only — the stored id is the exact string compared later
  return u;
}

/**
 * A `lookup` for the socket that refuses unless EVERY address the name resolves to is public. Because the socket
 * connects to the address this returns, the check and the connection cannot disagree (no rebinding window).
 */
export function publicOnlyLookup(resolve: typeof dnsLookup = dnsLookup): LookupFunction {
  return (hostname, options, callback) => {
    resolve(hostname, { all: true, verbatim: true }, (err, addresses) => {
      const cb = callback as (e: NodeJS.ErrnoException | null, a?: string | LookupAddress[], f?: number) => void;
      if (err) return cb(err);
      const list = addresses as LookupAddress[];
      if (list.length === 0 || list.some((a) => !isPublicAddress(a.address))) {
        return cb(Object.assign(new Error(`refused: ${hostname} resolves to a non-public address`), { code: "ESPECIALUSE" }));
      }
      if (options.all) return cb(null, list);
      return cb(null, list[0].address, list[0].family);
    });
  };
}

export type CimdResponse = { status: number; contentType: string; body: string };

/**
 * One GET, under every transport rule above. `request` and `lookup` are injectable ONLY so the tests can drive
 * the size cap, the redirect refusal and the timeout against a local plain-http server; production uses https
 * and `publicOnlyLookup()`.
 */
export function cimdGet(
  url: URL,
  deps: { request?: (url: URL, opts: RequestOptions, cb: (res: import("node:http").IncomingMessage) => void) => import("node:http").ClientRequest; lookup?: LookupFunction } = {},
): Promise<CimdResponse> {
  const doRequest = deps.request ?? httpsRequest;
  return new Promise((resolve, reject) => {
    // Settle exactly once: after an over-size or timeout abort, a late `end` must not resolve a truncated body.
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const fail = (e: Error) => {
      done(() => reject(e));
      req.destroy();
    };
    const req = doRequest(
      url,
      { method: "GET", headers: { accept: "application/json" }, lookup: deps.lookup ?? publicOnlyLookup(), agent: false },
      (res) => {
        const status = res.statusCode ?? 0;
        const contentType = String(res.headers["content-type"] ?? "");
        if (status !== 200) {
          res.resume();
          return done(() => resolve({ status, contentType, body: "" }));
        }
        let size = 0;
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > CIMD_MAX_BYTES) return fail(new Error("client metadata document is larger than 5 KB"));
          chunks.push(chunk);
        });
        res.on("end", () => done(() => resolve({ status, contentType, body: Buffer.concat(chunks).toString("utf8") })));
        res.on("error", (e) => fail(e));
      },
    );
    const timer = setTimeout(() => fail(new Error("client metadata document timed out")), CIMD_TIMEOUT_MS);
    req.on("error", (e) => done(() => reject(e)));
    req.end();
  });
}

export type CimdClient = { clientId: string; name: string; redirectUris: string[] };
export type CimdResult = { ok: true; client: CimdClient } | { ok: false; reason: string };

/** Fetch and validate a CIMD client. Every failure is a reason string for the server log, never shown raw. */
export async function resolveCimdClient(
  clientId: string,
  get: (url: URL) => Promise<CimdResponse> = (u) => cimdGet(u),
): Promise<CimdResult> {
  const url = parseCimdClientId(clientId);
  if (!url) return { ok: false, reason: "not a fetchable CIMD client_id" };
  let res: CimdResponse;
  try {
    res = await get(url);
  } catch (e) {
    return { ok: false, reason: `fetch failed: ${(e as Error).message}` };
  }
  if (res.status !== 200) return { ok: false, reason: `status ${res.status} (redirects are not followed)` };
  if (!/\bjson\b/i.test(res.contentType)) return { ok: false, reason: `content-type ${res.contentType || "(none)"}` };
  let doc: unknown;
  try {
    doc = JSON.parse(res.body);
  } catch {
    return { ok: false, reason: "body is not JSON" };
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return { ok: false, reason: "document is not an object" };
  const d = doc as Record<string, unknown>;
  if (d.client_id !== clientId) return { ok: false, reason: "client_id in the document does not equal its URL" };
  if (typeof d.client_name !== "string" || d.client_name.trim() === "") return { ok: false, reason: "client_name is missing" };
  const checked = validateDcrBody(d);
  if ("error" in checked) return { ok: false, reason: `${checked.error}: ${checked.error_description}` };
  return { ok: true, client: { clientId, name: checked.name, redirectUris: checked.redirectUris } };
}
