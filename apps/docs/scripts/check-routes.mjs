// Staleness guard (spec §10, decision D6): every route list in an article's frontmatter must match
// an existing route in specs/docs/page-map.json for its surface (Seller, Account, Affiliate, Storefront).
// Usage: node scripts/check-routes.mjs   (exit 1 on any unknown route)
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../", import.meta.url).pathname;
const map = JSON.parse(readFileSync(join(root, "../../specs/docs/page-map.json"), "utf8"));

const FIELDS = [
  { key: "routes", app: "apps/admin", label: "Seller" },
  { key: "accountRoutes", app: "apps/account", label: "Account" },
  { key: "affiliateRoutes", app: "apps/affiliate", label: "Affiliate" },
  { key: "storefrontRoutes", app: "apps/storefront", label: "Storefront" },
];

const knownByKey = new Map(
  FIELDS.map((f) => {
    const surface = map.surfaces.find((s) => s.app === f.app);
    return [f.key, { label: f.label, set: new Set(surface?.routes.map((r) => r.url) ?? []) }];
  }),
);

const errors = [];
let checked = 0;
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!/\.mdx?$/.test(f)) continue;
    const fm = readFileSync(p, "utf8").match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
    for (const [key, { label, set }] of knownByKey) {
      const line = fm.match(new RegExp(`^${key}:\\s*(\\[.*\\])\\s*$`, "m"))?.[1];
      if (!line) continue;
      for (const route of JSON.parse(line)) {
        checked++;
        if (!set.has(route)) errors.push(`${p.slice(root.length)}: ${key} ${route} is not in page-map.json (${label})`);
      }
    }
  }
};
walk(join(root, "src/content/docs"));
if (errors.length) { console.error(errors.join("\n")); console.error(`check-routes: ${errors.length} unknown route(s)`); process.exit(1); }
console.log(`check-routes: ok — ${checked} routes`);
