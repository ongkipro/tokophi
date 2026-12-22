// The two gates in front of an anonymous counter (`/api/track`, `/api/ref`): a per-IP budget and an honest-bot filter.

// ---------------------------------------------------------------------------------------------
// Per-IP fixed-window rate limit.
//
// Deliberately NOT `rateLimit` from @tokophi/lib/cache, even though the algorithm is identical:
// that module starts with `import "server-only"`, which is a Next-internal alias with no package
// behind it, so Rollup cannot resolve it in the Astro SSR bundle ("[vite]: Rollup failed to
// resolve import 'server-only'" — `astro build` dies). src/data/cache.ts already re-implements
// `cached` for exactly this reason; same trade-off, same contract.
//
// PROD SWAP: Cloudflare Rate Limiting at the edge (PROD_PLAN §3) — in-memory does not share across
// storefront instances, so this is a floor, not a wall.
// ---------------------------------------------------------------------------------------------
const LIMIT = 30; // events per IP per window — a real session fires a handful (visit + a few views)
const WINDOW_MS = 60_000;

const hits = new Map<string, { count: number; reset: number }>();

export function rateLimit(key: string, limit = LIMIT, windowMs = WINDOW_MS): boolean {
  const now = Date.now();
  const e = hits.get(key);
  if (!e || now > e.reset) {
    hits.set(key, { count: 1, reset: now + windowMs });
    // opportunistic sweep so the Map can't grow unbounded in a long-lived SSR process
    if (hits.size > 10_000) for (const [k, v] of hits) if (now > v.reset) hits.delete(k);
    return true;
  }
  e.count++;
  return e.count <= limit;
}

// Cloudflare first, then the standard forwards, then the socket address the node adapter gives us.
export function clientIp(request: Request, clientAddress: string | undefined): string {
  const h = request.headers;
  return (
    h.get("cf-connecting-ip") ||
    h.get("x-forwarded-for")?.split(",")[0] ||
    h.get("x-real-ip") ||
    clientAddress ||
    "unknown"
  ).trim();
}

// Obvious bots. Not a security control (a UA is trivially forged — the rate limit is what costs an
// attacker something); this keeps HONEST crawlers, previewers and uptime pingers out of the funnel,
// where they would otherwise show up as shoppers who never buy and quietly depress conversion.
const BOT_UA =
  /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|embedly|quora|pinterest|whatsapp|telegram|discord|skype|vkshare|w3c_validator|lighthouse|pagespeed|gtmetrix|pingdom|uptimerobot|semrush|ahrefs|mj12|dotbot|petal|yandex|baidu|sogou|headless|phantomjs|puppeteer|playwright|selenium|scrapy|python-requests|python-urllib|curl\/|wget|libwww|okhttp|go-http-client|java\/|apache-httpclient|axios\/|node-fetch|got\/|postman|insomnia/i;

export function isBot(ua: string): boolean {
  // Empty UA = not a browser. Every real browser sends one, including sendBeacon.
  if (!ua.trim()) return true;
  return BOT_UA.test(ua);
}
