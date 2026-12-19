import "server-only";
import { withCurrentTenant } from "@/lib/tenant";
import { listPlugins } from "@/lib/plugins/registry";
import type { NavChild } from "@/lib/nav";

/**
 * The sidebar rows of this store's ACTIVE plugins: one row per plugin, opening its own settings page
 * (`/plugin/<id>`). A plugin that is off or was never activated contributes nothing, so a store that
 * uses no plugin sees the plain "Plugin" row it always had.
 */
export async function getPluginNav(): Promise<NavChild[]> {
  return withCurrentTenant(async (db, storeId) =>
    (await listPlugins(db, storeId)).filter((p) => p.enabled).map((p) => ({ label: p.navLabel, href: p.settingsHref })),
  );
}
