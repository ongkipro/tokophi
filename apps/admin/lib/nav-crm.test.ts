import { describe, expect, it } from "vitest";
import { NAV_GROUPS, crmEnabled, mayOpen, navGroupsFor } from "./nav";

const hrefs = (groups: typeof NAV_GROUPS) => groups.flatMap((g) => g.items.map((i) => i.href));

describe("CRM is visible only on the demo store (owner ruling 2026-11-03)", () => {
  it("is enabled for batiknusantara only, and fails closed on a missing slug", () => {
    expect(crmEnabled("batiknusantara")).toBe(true);
    for (const slug of ["taniniaga", "batiknusantara-2", "BATIKNUSANTARA", "", null, undefined]) expect(crmEnabled(slug)).toBe(false);
  });

  it("drops only the CRM entry from every other store's nav", () => {
    const full = hrefs(NAV_GROUPS);
    expect(full).toContain("/crm");
    expect(hrefs(navGroupsFor("batiknusantara"))).toEqual(full);
    expect(hrefs(navGroupsFor("taniniaga"))).toEqual(full.filter((h) => h !== "/crm"));
    expect(navGroupsFor("taniniaga")).toHaveLength(NAV_GROUPS.length);
  });
});

describe("IA moves 2026-11-16 (owner: Plugin under Tema; Affiliate under Pelanggan)", () => {
  const item = (href: string) => NAV_GROUPS.flatMap((g) => g.items).find((i) => i.href === href);
  it("puts Plugin directly under Tema in Toko Online", () => {
    const toko = NAV_GROUPS.find((g) => g.label === "Toko Online")!.items.map((i) => i.href);
    expect(toko.slice(0, 2)).toEqual(["/tema", "/plugin"]);
  });
  it("files Affiliate (with its badge) under Pelanggan, and no longer under Promo", () => {
    expect(item("/pelanggan")?.children).toContainEqual({ label: "Affiliate", href: "/affiliate", badgeKey: "affiliateMenunggu" });
    expect(item("/diskon")?.children?.map((c) => c.href)).not.toContain("/affiliate");
  });
});

describe("PLUG-NAV-2: an active plugin gets its own row and page (owner 2026-12-19)", () => {
  const plugin = (groups: typeof NAV_GROUPS) => groups.flatMap((g) => g.items).find((i) => i.href === "/plugin");
  it("leaves Plugin a plain row for a store with no active plugin", () => {
    for (const opts of [undefined, {}, { plugins: [] }]) expect(plugin(navGroupsFor("batiknusantara", opts))?.children).toBeUndefined();
    expect(navGroupsFor("batiknusantara", { buyerAccounts: true, plugins: [] })).toBe(NAV_GROUPS);
  });
  it("lists the active plugins under Plugin, after a row for the list itself", () => {
    const rows = [{ label: "Kelola CRM", href: "/plugin/kelola" }];
    expect(plugin(navGroupsFor("taniniaga", { plugins: rows }))?.children).toEqual([{ label: "Semua plugin", href: "/plugin" }, ...rows]);
    expect(plugin(navGroupsFor("batiknusantara", { buyerAccounts: true, plugins: rows }))?.children).toHaveLength(2);
    expect(plugin(NAV_GROUPS)?.children).toBeUndefined();
  });
  it("every compiled-in plugin is configured on /plugin/<its id>, the page the row opens", async () => {
    const { readFileSync, readdirSync, existsSync } = await import("node:fs");
    const { join } = await import("node:path");
    const dir = join(__dirname, "plugins");
    const ids = readdirSync(dir).filter((d) => existsSync(join(dir, d, "index.ts")));
    expect(ids.length).toBeGreaterThan(1);
    for (const id of ids) {
      const src = readFileSync(join(dir, id, "index.ts"), "utf8");
      expect(src, id).toMatch(new RegExp(`settingsHref:\\s*"/plugin/${id}"`));
      expect(src, id).toMatch(/navLabel:\s*"[^"]+"/);
    }
  });
});

describe("role-aware sidebar + Bantuan badge", () => {
  it("hides owner-only Plugin (/plugin) for non-owners while keeping it for owners", () => {
    expect(hrefs(navGroupsFor("batiknusantara", { role: "owner" }))).toContain("/plugin");
    for (const role of ["admin", "staff", "gudang", "advertiser", "cs", "", "unknown"]) {
      expect(hrefs(navGroupsFor("batiknusantara", { role })), `role=${role}`).not.toContain("/plugin");
    }
  });

  it("shows Pesanan, Keuangan and Pelanggan only to the roles that may read them", () => {
    const rows = (role: string) => navGroupsFor("batiknusantara", { role }).flatMap((g) => g.items);
    const sees = (role: string) => ["/pesanan?tab=perlu_dikirim", "/keuangan", "/pelanggan", "/crm"].map((h) => rows(role).some((i) => i.href === h));
    expect(sees("owner")).toEqual([true, true, true, true]);
    expect(sees("admin")).toEqual([true, true, true, true]);
    for (const role of ["staff", "cs"]) expect(sees(role), role).toEqual([true, false, true, true]);
    for (const role of ["gudang", "advertiser", "unknown"]) {
      expect(sees(role), role).toEqual([false, false, false, false]);
      // What stays open under Pelanggan keeps its row, which now leads to an openable page.
      const pelanggan = rows(role).find((i) => i.label === "Pelanggan");
      expect(pelanggan?.href, role).toBe("/pelanggan/ulasan");
      expect(pelanggan?.children?.map((c) => c.href), role).toEqual(["/pelanggan/ulasan", "/affiliate"]);
    }
  });

  it("carries bantuanBelumDibaca badgeKey on Bantuan", () => {
    const bantuan = NAV_GROUPS.flatMap((g) => g.items).find((i) => i.href === "/bantuan");
    expect(bantuan?.badgeKey).toBe("bantuanBelumDibaca");
  });

  it("an open route stays open with a query string", () => {
    expect(mayOpen("/pelanggan/ulasan?tab=baru", "gudang")).toBe(true);
    expect(mayOpen("/pelanggan?q=a", "gudang")).toBe(false);
  });
});
