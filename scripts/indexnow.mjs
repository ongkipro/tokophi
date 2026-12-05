#!/usr/bin/env node
// Tell IndexNow engines (Bing — which feeds ChatGPT search — Yandex, Seznam, Naver, …) that a public
// host's pages changed. Run after a deploy that changes tokophi.com or panduan.tokophi.com copy:
//
//   node scripts/indexnow.mjs                 # both hosts, every URL in each live sitemap
//   node scripts/indexnow.mjs tokophi.com     # one host
//   node scripts/indexnow.mjs --dry-run       # print what would be sent
//
// The key is PUBLIC by design (the protocol proves ownership by serving it at /<key>.txt), so it lives
// in the repo: apps/landing/public/<key>.txt and apps/docs/public/<key>.txt. Read from those files —
// no constant to drift. Only the merchant storefronts are out of scope (their own hosts, their own
// sitemaps; a per-store key would be needed).
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const HOSTS = {
  "tokophi.com": { pub: "apps/landing/public", sitemap: "https://tokophi.com/sitemap.xml" },
  "panduan.tokophi.com": { pub: "apps/docs/public", sitemap: "https://panduan.tokophi.com/sitemap-index.xml" },
};

const args = process.argv.slice(2);
const dry = args.includes("--dry-run");
const only = args.filter((a) => !a.startsWith("--"));
const hosts = only.length ? only : Object.keys(HOSTS);

const keyFor = (pub) => {
  const f = readdirSync(join(ROOT, pub)).find((n) => /^[a-f0-9]{32}\.txt$/.test(n));
  if (!f) throw new Error(`no IndexNow key file in ${pub}`);
  const key = readFileSync(join(ROOT, pub, f), "utf8").trim();
  if (`${key}.txt` !== f) throw new Error(`${pub}/${f}: file content must equal its name`);
  return key;
};

async function urlsFrom(sitemap) {
  const xml = await (await fetch(sitemap)).text();
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
  // A sitemap index lists child sitemaps; follow one level.
  if (/<sitemapindex/.test(xml)) return (await Promise.all(locs.map(urlsFrom))).flat();
  return locs;
}

let failed = 0;
for (const host of hosts) {
  const cfg = HOSTS[host];
  if (!cfg) { console.error(`unknown host ${host}`); failed++; continue; }
  const key = keyFor(cfg.pub);
  const keyLocation = `https://${host}/${key}.txt`;
  const live = await fetch(keyLocation).then((r) => (r.ok ? r.text() : "")).catch(() => "");
  if (live.trim() !== key) { console.error(`${host}: ${keyLocation} does not serve the key yet (deploy first)`); failed++; continue; }
  const urlList = (await urlsFrom(cfg.sitemap)).filter((u) => new URL(u).host === host);
  if (dry) { console.log(`${host}: would submit ${urlList.length} URLs`, urlList); continue; }
  const res = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host, key, keyLocation, urlList }),
  });
  // 200 accepted · 202 accepted, key validation pending · anything else is a failure.
  console.log(`${host}: ${urlList.length} URLs → HTTP ${res.status}`);
  if (res.status !== 200 && res.status !== 202) failed++;
}
process.exit(failed ? 1 : 0);
