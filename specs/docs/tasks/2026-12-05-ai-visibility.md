# AI-VIS-1205 — tokophi.com readable by search AND AI (owner 2026-12-05)

Owner: "aku butuh di index ai, jadi tokophi nanti ada di ai ketika orang cari seo ai dan kebutuhan lainnya"
→ "ya lanjutkan juga rekomendasimu dan sempurnakan".

No vendor guarantees citation or ranking (Google: AI Overviews / AI Mode use the same requirements as
Search, no extra markup; OpenAI / Anthropic / Perplexity publish crawler controls, not ranking rules).
What we control: every door open, pages that answer real questions in one self-contained paragraph, and
the engines told when pages change. Measured by Search Console (generative-AI report), Bing Webmaster,
and referrals from chatgpt.com / perplexity.ai / gemini.google.com in our own analytics.

## Done in code (branch `feat/ai-visibility-1205`)

| # | What | Where |
|---|---|---|
| 1 | robots.txt on tokophi.com allows every crawler (training included); docs host already did | `apps/landing/public/robots.txt`, `apps/docs/public/robots.txt` |
| 2 | Visible FAQ (8 pre-purchase questions) on /harga/ + FAQPage JSON-LD from the SAME array; figures from `lib/offer.ts` | `apps/landing/src/lib/faq.ts`, `pages/harga.astro` |
| 3 | IndexNow key on both hosts + `scripts/indexnow.mjs` (reads live sitemaps, submits to api.indexnow.org → Bing/ChatGPT search, Yandex, Seznam, Naver) | `apps/*/public/<key>.txt`, `scripts/indexnow.mjs` |
| 4 | Guard: no Disallow in our robots, key file well-formed, FAQ JSON-LD = visible FAQ, answers self-contained | `apps/landing/src/ai-visibility.test.ts` |
| 5 | Rules that said "keep the AI-training opt-out" rewritten as an owner decision | `AGENTS.md`, `CLOUDFLARE-PERF.md` §3, `rules/storefront-perf.md` |

## Owner actions (outside the repo)

1. **Cloudflare, zone tokophi.com:** AI Crawl Control → allow AI crawlers (PerplexityBot + Perplexity-User
   are 403 today); Managed robots.txt → turn off the AI-training block (or `ai-train=yes`). Note: the zone
   also serves merchant storefronts (`*.tokophi.id` is a separate zone — check it separately).
2. **Google Search Console:** add/verify `tokophi.com` (domain property) and `panduan.tokophi.com`; submit
   `https://tokophi.com/sitemap.xml` and `https://panduan.tokophi.com/sitemap-index.xml`; Search generative
   AI setting = included.
3. **Bing Webmaster Tools:** import from Search Console (fastest), submit both sitemaps. ChatGPT search
   draws heavily on Bing's index.
4. **Off-site mentions** (directories, comparison articles, communities, partners — Mengantar's partner
   page, AutoLaris): answer engines lean on third-party mentions. Marketing work, not code.

## After deploy (agent)

- `node scripts/indexnow.mjs` (expects HTTP 200/202 per host) — re-run after any copy change.
- `node ~/.pi/agent/skills/ai-traffic-os/scripts/ai-bots.mjs --url https://tokophi.com` — every row
  allowed once the Cloudflare switch is flipped.

## Next content (proposal — needs owner sign-off on claims)

Answer pages that match how sellers ask, each one self-contained, figures from code constants, no claim
about a competitor we cannot source:

| Page | Question it answers |
|---|---|
| `/panduan` style article or landing section | "Cara buka toko online sendiri tanpa payment gateway" |
| `/cod/` | "Toko online yang bisa COD — syarat, provinsi, biaya, kurir" |
| `/biaya-toko-online/` | "Berapa biaya membuat toko online per bulan" (our price vs the cost items a seller pays elsewhere, sourced) |
| `/alternatif-shopify/` | Honest comparison table; every competitor figure linked to its public pricing page and dated |

Open question for the owner: comparison pages name competitors — OK, and which ones?
