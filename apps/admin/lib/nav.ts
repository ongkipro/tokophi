import { LayoutDashboard, ShoppingBag, Wallet, Package, Users, TicketPercent, BarChart3, Megaphone, Settings, FileText, Newspaper, ListTree, MessageSquare, MessagesSquare, LifeBuoy, Palette, Plug, FolderOpen, type LucideIcon } from "lucide-react";
import { CHAT_ENABLED } from "@tokophi/lib/features";
import { can, type Capability, type Role } from "@/lib/rbac-policy";

export type NavChild = { label: string; href: string; badgeKey?: NavBadgeKey };

/** Counts the nav can show. A key, never a literal: `badge: "7"` used to live here — a hardcoded
 *  string that had counted nothing, was wrong for every store, and would have stayed wrong forever.
 *  The value is fetched server-side and passed into <NavLinks counts=… />. */
export type NavBadgeKey = "perluDikirim" | "affiliateMenunggu" | "bantuanBelumDibaca";
export type NavItem = { label: string; href: string; icon: LucideIcon; badgeKey?: NavBadgeKey; children?: NavChild[] };
export type NavGroup = { label?: string; items: NavItem[] };

// Shopify-core IA minus Themes & Apps/Plugins; Produk & Pelanggan have submenus.
export const NAV_GROUPS: NavGroup[] = [
  {
    items: [
      { label: "Dashboard", href: "/", icon: LayoutDashboard },
      // Shopee's Pesanan submenu is four items; ours is three, because two of theirs
      // ("Pengiriman Massal", "Serah Terima Pesanan") are features TokoΦ does not have — a nav row
      // that opens onto nothing is worse than a nav row that isn't there. What is left are the two
      // views a seller actually lives in, as saved links onto the real list: the queue of parcels
      // to pack, and the pile of orders that went wrong.
      {
          // href lands on the tab the BADGE counts, not on the full list: a badge that says "12"
          // and then shows you 685 orders is a broken promise — the seller still has to find the
          // twelve. The whole list is one row below ("Pesanan Saya"), so nothing is lost.
          label: "Pesanan", href: "/pesanan?tab=perlu_dikirim", icon: ShoppingBag, badgeKey: "perluDikirim",
        children: [
          { label: "Pesanan Saya", href: "/pesanan" },
          // "Perlu Dikirim" used to sit here as a saved link to ?tab=perlu_dikirim. It was removed:
          // the LIST already has that tab, and the parent row above now points at it too (it is what
          // the badge counts), so the sub-item was the same view offered three times.
          { label: "Pengiriman Massal", href: "/pesanan/massal" },
          { label: "Pengembalian/Pembatalan", href: "/pesanan?tab=pengembalian" },
          { label: "Tiket Kurir", href: "/pesanan/tiket" },
        ],
      },
      // Keuangan. This REVERSES the old "Saldo is deliberately not in the sidebar" rule (Shopify's
      // restraint: money is a thing you glance at, not a place you navigate to). That reasoning is
      // sound — for Shopify's market. It is wrong for this one: Shopee, Tokopedia and TikTok Shop
      // Seller all put **Keuangan** in the sidebar, so an Indonesian seller looks for it there and
      // finds nothing. (There is no Saldo: TokoΦ holds no seller money since SOM-6a, and the frozen
      // ledger's screens were removed on 2026-12-20.)
      //
      // Every row points at a view that EXISTS — the nav rule that killed "Pengiriman Massal" and
      // "Serah Terima" until they were built. Each row answers a DIFFERENT question. A sub-menu is not a
      // tab bar with more clicks.
      //   Keuangan    → is my money healthy?
      //   Penghasilan → what did I earn, and why is it not cash yet?
      //
      // ⚠️ **Tagihan & Langganan is deliberately NOT here** (removed 2026-07-17, user's call).
      // Keuangan is money the shop EARNED from shoppers; Langganan is money the merchant PAYS US.
      // Filing our invoice beside their revenue reads as a deduction from earnings — i.e. exactly the
      // take-rate model TokoΦ does not have and is differentiating against (we charge a subscription,
      // never a commission). It also gave /akun/langganan a second nav door next to the avatar menu's.
      // The cross-link survives where it has context: the "Langganan TokoΦ" card on /keuangan.
      {
        label: "Keuangan", href: "/keuangan", icon: Wallet,
        children: [
          { label: "Ringkasan", href: "/keuangan" },
          { label: "Penghasilan", href: "/keuangan/penghasilan" },
          { label: "Laporan", href: "/keuangan/laporan" },
        ],
      },
      {
        label: "Produk", href: "/produk", icon: Package,
        children: [
          { label: "Kategori", href: "/produk/kategori" },
          { label: "Inventori", href: "/produk/inventori" },
          { label: "Pembelian", href: "/produk/pembelian" },
        ],
      },
      {
        label: "Pelanggan", href: "/pelanggan", icon: Users,
        children: [
          // The carts that never became orders — ~80% of them, in this market. They belong under
          // Pelanggan and not under Pesanan: an abandoned checkout is a PERSON you can still call,
          // not an order you can fulfil.
          { label: "Keranjang Ditinggal", href: "/pelanggan/keranjang" },
          { label: "Segmen", href: "/pelanggan/segmen" },
          { label: "Ulasan", href: "/pelanggan/ulasan" },
          // TokoΦ Account (ADR 0016): which customers saved this store's orders to their account.
          { label: "Akun Pembeli", href: "/pelanggan/akun" },
          // Store affiliate programme (ADR 0022). Moved here from Promo on 2026-11-16 (owner: "affiliate
          // dan customer terdaftar taruh di tree pelanggan"): an affiliate is a PERSON the store works
          // with, like a customer, not a discount mechanic. The badge counts applicants waiting for a
          // yes/no, and still rolls up onto the collapsed parent (nav-links.tsx).
          { label: "Affiliate", href: "/affiliate", badgeKey: "affiliateMenunggu" },
        ],
      },
      // Obrolan = shopper ⇄ merchant chat (specs/docs/CHAT_SPEC.md). It sits with Pesanan/Pelanggan
      // because that is the axis it belongs to — Bantuan (merchant ⇄ platform) deliberately stays
      // at the bottom, a different axis entirely. HIDDEN while `CHAT_ENABLED` is off (owner 2026-11-16).
      ...(CHAT_ENABLED ? [{ label: "Obrolan", href: "/obrolan", icon: MessageSquare }] : []),
      {
        label: "CRM", href: "/crm", icon: MessagesSquare,
        children: [
          { label: "Follow-up WA", href: "/crm/followup" },
          { label: "Pipeline", href: "/crm/pipeline" },
          { label: "Template", href: "/crm/template" },
        ],
      },
      // Promo — one parent for every "make people buy now" tool, so the sidebar isn't three near-
      // identical rows (Diskon, Flash Sale, Landing Page were all top-level). Grouped, not renamed: the
      // routes (/diskon, /flash-sale, /promo) are unchanged; only the IA is. The parent row lands on
      // Voucher (the everyday promo tool) and the chevron opens the rest — same pattern as Produk/CRM,
      // where clicking the section goes to its main page and one child repeats it. Pemasaran/Analitik
      // stay top-level: they are broader than "a promo".
      {
        label: "Promo", href: "/diskon", icon: TicketPercent,
        children: [
          { label: "Voucher", href: "/diskon" },
          { label: "Flash Sale", href: "/flash-sale" },
          { label: "Landing Page", href: "/promo" },
        ],
      },
      { label: "Analitik", href: "/analitik", icon: BarChart3 },
      { label: "Pemasaran", href: "/pemasaran", icon: Megaphone },
    ],
  },
  {
    label: "Toko Online",
    items: [
      { label: "Tema", href: "/tema", icon: Palette },
      // First-party plugins (ADR 0021 §5, PLUG-NAV): owner 2026-11-15 "di bawah tema". Was a section of
      // Pengaturan; `/pengaturan?section=plugin` now redirects here.
      { label: "Plugin", href: "/plugin", icon: Plug },
      { label: "Halaman", href: "/halaman", icon: FileText },
      // Landing Page (/promo) moved up into the Promo group — it is a promo funnel, not store chrome.
      { label: "Blog", href: "/blog", icon: Newspaper },
      { label: "Files", href: "/files", icon: FolderOpen },
      { label: "Navigasi", href: "/navigasi", icon: ListTree },
    ],
  },
  {
    items: [
      { label: "Bantuan", href: "/bantuan", icon: LifeBuoy, badgeKey: "bantuanBelumDibaca" },
      { label: "Pengaturan", href: "/pengaturan", icon: Settings },
    ],
  },
];

/**
 * CRM (Follow-up WA, Pipeline, Template) is shown ONLY on these stores until it runs on WhatsApp
 * Business (WABA). Owner ruling 2026-11-03: hide it from every merchant except the demo store.
 * Keyed by slug because that is what the layout already holds for every chrome surface.
 * To open CRM to everyone later, delete this gate and its two callers (`navGroupsFor`, `crm/layout.tsx`).
 */
export const CRM_STORE_SLUGS: ReadonlySet<string> = new Set(["batiknusantara"]);

export function crmEnabled(slug: string | null | undefined): boolean {
  return !!slug && CRM_STORE_SLUGS.has(slug);
}

/**
 * TokoΦ Account (ADR 0016) Seller surfaces — dormant until the platform switches the feature ON
 * (`buyerAccountEnabled()` in `@tokophi/lib/claim-token`, read on the server by the admin layout and
 * handed down as a boolean). The pages refuse on their own too (`/pelanggan/akun` → 404, the
 * Pengaturan section falls back to Profil, the save actions refuse): hiding a row is not a gate.
 */
export const BUYER_ACCOUNT_NAV_HREFS: ReadonlySet<string> = new Set(["/pelanggan/akun"]);
export const BUYER_ACCOUNT_SETTINGS_SECTIONS: ReadonlySet<string> = new Set(["pembeli"]);

/** The read a nav destination needs; the page itself refuses too (`lib/read-gate.tsx`). */
const NAV_READ: [prefix: string, cap: Capability][] = [
  ["/pesanan", "orders:read"],
  ["/keuangan", "finance:read"],
  ["/pelanggan", "customers:read"],
  ["/crm", "customers:read"],
];
/** Kept under Pelanggan in the menu but not buyer data: they stay reachable for the roles that run them. */
const NAV_READ_OPEN: ReadonlySet<string> = new Set(["/pelanggan/ulasan"]);

export function mayOpen(href: string, role: Role | string | undefined): boolean {
  const path = href.split(/[?#]/)[0];
  if (role === undefined || NAV_READ_OPEN.has(path)) return true;
  const need = NAV_READ.find(([p]) => path === p || path.startsWith(`${p}/`));
  return !need || can(role, need[1]);
}

/** Whether a Pengaturan section may be shown/opened. */
export const settingsSectionVisible = (id: string, buyerAccounts: boolean): boolean =>
  buyerAccounts || !BUYER_ACCOUNT_SETTINGS_SECTIONS.has(id);

/** A row the role cannot open disappears; if some of its children stay open, it leads to the first of those. */
function navForRole(item: NavItem, role: Role | string | undefined): NavItem[] {
  const children = item.children?.filter((c) => mayOpen(c.href, role));
  if (mayOpen(item.href, role)) return [children ? { ...item, children } : item];
  return children?.length ? [{ ...item, href: children[0].href, children }] : [];
}

/** `NAV_GROUPS` as one store sees it — the sidebar, the phone drawer and the Ctrl/Cmd+K palette all read this. */
export function navGroupsFor(
  slug: string | null | undefined,
  opts: { buyerAccounts?: boolean; plugins?: readonly NavChild[]; role?: Role | string } = {},
): NavGroup[] {
  const crm = crmEnabled(slug);
  const buyer = opts.buyerAccounts === true;
  const plugins = opts.plugins ?? [];
  // Plugin management is owner-only (`plugins:manage`); hide the row for non-owners so they don't click into a refusal card.
  // When `role` is omitted (e.g. non-session tests), keep the full nav structure.
  const showPlugin = opts.role === undefined || can(opts.role, "plugins:manage");
  if (crm && buyer && !plugins.length && showPlugin) return NAV_GROUPS;
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items
      .filter((item) => (crm || item.href !== "/crm") && (showPlugin || item.href !== PLUGIN_HREF))
      .map((item) =>
        buyer || !item.children ? item : { ...item, children: item.children.filter((c) => !BUYER_ACCOUNT_NAV_HREFS.has(c.href)) },
      )
      .map((item) => (item.href === PLUGIN_HREF && plugins.length ? { ...item, children: [PLUGIN_LIST_ROW, ...plugins] } : item))
      .flatMap((item) => navForRole(item, opts.role)),
  }));
}

/**
 * PLUG-NAV-2: an ACTIVE plugin adds one row under "Plugin" that opens its own settings page
 * (`/plugin/<id>`), so `/plugin` stays a list of switches. The rows come from the server
 * (`lib/data/plugin-nav.ts`) and are empty for a store with no active plugin, which then keeps the
 * plain row. The first child repeats the parent, the same pattern as Promo and Keuangan.
 */
const PLUGIN_HREF = "/plugin";
const PLUGIN_LIST_ROW: NavChild = { label: "Semua plugin", href: PLUGIN_HREF };
