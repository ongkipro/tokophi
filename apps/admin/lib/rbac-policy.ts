// Client-safe RBAC policy: the role→capability matrix + can(). No server-only
// imports, so both the server guard (lib/rbac.ts) and client UI (usePermissions)
// share ONE source of truth. Keep the roles in sync with the `store_user_role`
// enum in packages/db (owner | admin | staff | gudang | advertiser | cs).

export type Role = "owner" | "admin" | "staff" | "gudang" | "advertiser" | "cs";

export type Capability =
  | "products:write"
  | "products:delete"
  | "discounts:write"
  // Store affiliate programme (0125, ADR 0022): switch it on, approve affiliates, set rates, invite, mark
  // commissions paid. The money itself moves outside TokoΦ, so this is record-keeping, not a payout.
  | "affiliates:write"
  | "content:write" // pages, blog/articles, collections, menus
  | "orders:write"
  | "inventory:write"
  | "purchases:write"
  | "customers:write"
  | "crm:write" // follow-ups, segments
  | "media:write"
  | "settings:write"
  | "support:write" // Bantuan — open/reply/close platform support tickets
  // Obrolan — shopper ⇄ merchant chat (specs/docs/CHAT_SPEC.md §6). `chat:read` is the FIRST read
  // capability in this matrix: the /obrolan route guards on it too, not just the sidebar, because
  // hiding a nav item is not access control.
  | "chat:read"
  | "chat:write"
  | "theme:write" // Store Builder (ADR 0009) — homepage/category/product section templates
  | "integrations:write" // marketing pixels / CAPI / Meta connection (ADR 0012) — owner-only, like settings
  // Landing HTML — pasting RAW MARKUP that the storefront renders with `set:html`, i.e. it is emitted
  // into the SSR response body and PARSED by the browser: a `<script>` tag in it RUNS, on the shop's
  // own origin, on a page that carries the COD order form (name, WhatsApp, full address). There is no
  // sanitizer and no CSP. It used to need only `content:write`, which `staff` holds in EVERY tenant.
  // Owner-only (2026-07-30 decision) — the narrowest fix that does not pretend a regex sanitizer is
  // one. Editing the REST of a landing (title, slug, product, funnel config) still needs only
  // `content:write`: the escalation is on the executable markup, not on the feature.
  | "landing:html"
  // First-party plugins (ADR 0021, KEL-001) — activating one and pasting its credential. Owner-only
  // and DELIBERATELY NOT `integrations:write`: that one is held by `advertiser` (pixels), while a
  // plugin like Kelola ships every order's shopper name, WhatsApp and address to a third party.
  | "plugins:manage"
  // A seller's own Google Tag Manager container (0140, MKT-GTM). The container runs WHATEVER its GTM
  // account publishes, on the shop's origin, on the checkout page — the same class of power as
  // `landing:html`, held by whoever controls that GTM account. Owner-only and DELIBERATELY NOT
  // `integrations:write`, which `advertiser` holds for pixel ids (ids that run only the vendor's code).
  | "integrations:script"
  // Seller MCP (ADR 0024, plan §4.4). `mcp:connect` = may connect an AI assistant to the store at all
  // (owner + admin, Q1). The five READ capabilities are the OAuth scopes of the same names: an MCP token
  // can do something only when the role holds the capability AND the grant holds the scope, so a scope
  // only ever NARROWS the role. Since 2026-12-22 the panel's own
  // pages use them too: `lib/read-gate.tsx` refuses Pesanan, Pelanggan and Keuangan without them.
  | "mcp:connect"
  | "orders:read"
  | "catalog:read"
  | "customers:read" // PII — names, cities; phone numbers masked by the tools
  | "finance:read" // money — the transaction report
  | "support:read";

// ⚠️ ADDING A CAPABILITY HERE GRANTS IT TO `admin` BY DEFAULT — see the `admin` row below, which is
// built by SUBTRACTION. `apps/admin/lib/rbac-census.test.ts` holds a `Record<Capability, …>` naming
// who is meant to hold each one, so a new entry fails `tsc` AND `vitest` until it is classified
// deliberately. That test is the reason the default cannot leak silently; keep it in step.
export const ALL_CAPABILITIES: Capability[] = [
  "products:write",
  "products:delete",
  "discounts:write",
  "affiliates:write",
  "content:write",
  "orders:write",
  "inventory:write",
  "purchases:write",
  "customers:write",
  "crm:write",
  "media:write",
  "settings:write",
  "support:write",
  "chat:read",
  "chat:write",
  "theme:write",
  "integrations:write",
  "landing:html",
  "plugins:manage",
  "integrations:script",
  "mcp:connect",
  "orders:read",
  "catalog:read",
  "customers:read",
  "finance:read",
  "support:read",
];

// Who can do what.
// - owner  : full control (incl. store settings).
// - admin  : full operational control, minus store-level settings.
// - staff  : run the shop (produk/pesanan/pelanggan/konten/diskon/crm) — no destructive
//            product delete, no warehouse (inventori/pembelian), no settings.
// - gudang : warehouse only — stok + purchase orders.
// `support:write` (Bantuan) is granted to EVERY role — anyone working in the store must be
// able to ask the platform for help; the tenant boundary is RLS, not the role.
export const ROLE_CAPS: Record<Role, readonly Capability[]> = {
  owner: ALL_CAPABILITIES,
  // A tracking/Meta connection stores tenant secrets + is a store-level setting → owner-only, like settings.
  admin: ALL_CAPABILITIES.filter(
    (c) =>
      c !== "settings:write" &&
      c !== "integrations:write" &&
      c !== "landing:html" &&
      c !== "plugins:manage" &&
      c !== "integrations:script",
  ),
  staff: [
    "products:write",
    "discounts:write",
    "content:write",
    "orders:write",
    "customers:write",
    "crm:write",
    "media:write",
    "support:write",
    // Staff answer shoppers — that IS the job. Gudang does not (spec §6): a warehouse role has no
    // business reading customer conversations.
    "chat:read",
    "chat:write",
    // MCP reads (plan §4.4) — what this role already sees in the panel. Without `mcp:connect` a staff
    // member cannot create a connection in phase 1 (Q1); the reads are classified now so the matrix is
    // complete when that decision changes.
    "orders:read",
    "customers:read",
  ],
  gudang: ["inventory:write", "purchases:write", "support:write", "catalog:read"],
  // Advertiser (2026-08-24): the marketing hire. `integrations:write` is DELIBERATE — configuring
  // pixels/CAPI/feeds IS this role's job, so the owner-only stance on that capability becomes
  // "owner and the role hired for it". No settings, no orders, no landing:html (the raw-markup
  // escalation stays owner-only), no product writes — campaigns, not catalog.
  advertiser: [
    "discounts:write",
    // Running the affiliate programme is marketing work — the role hired for campaigns.
    "affiliates:write",
    "content:write",
    "media:write",
    "integrations:write",
    "support:write",
    "catalog:read",
  ],
  // Customer service (2026-08-24): the service desk. Orders (status moves), customers, CRM
  // follow-ups, and the shopper chat — and nothing that changes what the shop sells or charges.
  cs: [
    "orders:write",
    "customers:write",
    "crm:write",
    "chat:read",
    "chat:write",
    "support:write",
    "orders:read",
    "customers:read",
  ],
};

export function can(role: Role | string | undefined, cap: Capability): boolean {
  const caps = ROLE_CAPS[role as Role];
  return !!caps && caps.includes(cap);
}

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Pemilik",
  admin: "Admin",
  staff: "Staf",
  gudang: "Gudang",
  advertiser: "Advertiser",
  cs: "Customer Service",
};
