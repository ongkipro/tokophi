/**
 * Seller MCP — switch, identity and lifetimes (ADR 0024, plan specs/docs/tasks/2026-12-20-seller-mcp-plan.md).
 *
 * ONE variable is both the switch and the identity: `MCP_ISSUER` = the public origin of this app as the
 * OAuth issuer, e.g. `https://app.tokophi.com`. Empty or invalid = DORMANT: every MCP / OAuth / metadata route
 * answers 404 and nothing is advertised.
 *
 * Why an explicit origin instead of the request's Host: Claude requires the protected-resource `resource` to
 * match the URL it connected to EXACTLY, and a Host header behind Cloudflare + Traefik is a value a caller can
 * influence. The issuer, the resource and every endpoint URL are therefore derived from configuration, never
 * from the request.
 */

/** Read scopes advertised in metadata. Writes are requested later by step-up, never advertised (plan §4.4). */
export const MCP_READ_SCOPES = ["orders:read", "catalog:read", "customers:read", "finance:read", "support:read"] as const;
export type McpScope = (typeof MCP_READ_SCOPES)[number];

/** What each scope lets the assistant see, in the Seller's words — the consent screen's checkbox labels. */
export const MCP_SCOPE_LABEL: Record<McpScope, { title: string; detail: string }> = {
  "orders:read": { title: "Lihat pesanan", detail: "Daftar dan detail pesanan, status, pembayaran, dan pengiriman." },
  "catalog:read": { title: "Lihat produk dan stok", detail: "Produk, varian, harga, dan jumlah stok." },
  "customers:read": { title: "Lihat data pelanggan", detail: "Nama dan kota pelanggan; nomor HP disamarkan." },
  "finance:read": { title: "Lihat laporan keuangan", detail: "Laporan transaksi penjualan, ongkir, diskon, dan biaya." },
  "support:read": { title: "Lihat tiket bantuan", detail: "Tiket bantuan toko ke tim TokoΦ beserta balasannya." },
};

/** Owner decision Q4 (2026-12-21): access 1 h, refresh 30 d rotating, grant idle-expires after 90 d (`@tokophi/db/mcp-grants`). Code 60 s. */
export const ACCESS_TTL_S = 60 * 60;
export const REFRESH_TTL_S = 30 * 24 * 60 * 60;
export const CODE_TTL_S = 60;

/**
 * The issuer origin, or null when MCP is dormant. Accepts an https origin with no path, query or fragment;
 * plain http only for a loopback host (local development). Anything else is treated as unset (fail closed).
 */
export function parseIssuer(raw: string | undefined | null): string | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return null;
  }
  if (u.username || u.password || u.search || u.hash) return null;
  if (u.pathname !== "/" && u.pathname !== "") return null;
  const loopback = u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && loopback)) return null;
  return u.origin;
}

export function mcpIssuer(): string | null {
  return parseIssuer(process.env.MCP_ISSUER);
}

/**
 * Which stores may use the feature while `MCP_ISSUER` is on: `MCP_STORES` = store ids separated by commas, or `*`
 * for every store. Empty = NO store, so switching the issuer on alone never opens it to everyone. Ids, not slugs:
 * a slug can be renamed and taken by another store.
 */
export function mcpStoreOpen(storeId: string, raw: string | undefined = process.env.MCP_STORES): boolean {
  const list = (raw ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return storeId !== "" && (list.includes("*") || list.includes(storeId.toLowerCase()));
}

/** The protected resource (RFC 8707 audience) for an issuer: the MCP endpoint URL, exactly. */
export function mcpResource(issuer: string): string {
  return `${issuer}/mcp`;
}

/** RFC 9728 metadata URL for the resource at path `/mcp` (path inserted after the well-known prefix). */
export function resourceMetadataUrl(issuer: string): string {
  return `${issuer}/.well-known/oauth-protected-resource/mcp`;
}
