# Pembaruan (changelog) + Status pages — proposal and tasks

**Requested:** owner, 2026-12-18 — "ada lagi 2 halaman penting → log tokophi (logs.tokophi.com) |
status (status.tokophi.com), seperti halaman panduan punya halaman sendiri, atau ada ide rekomendasi
lebih baik termasuk isinya. Buat md dan task-nya dulu, kita kerjakan nanti."
**State:** proposal. Nothing built. Decisions marked **OWNER** below are open.
**Tasks:** `specs/docs/TASKS.md` → "Pembaruan & Status" (PS-0 … PS-6).

---

## 0. Two pages, two different jobs

| | Pembaruan (what the owner called "log") | Status |
|---|---|---|
| Reader | Seller (also affiliator, curious prospect) | Seller whose shop or checkout seems broken; our own support |
| Question it answers | "Apa yang baru / berubah di TokoΦ?" | "Apakah TokoΦ sedang bermasalah, atau masalahnya di saya?" |
| Changes when | a release ships (a few times a week) | every probe run (minutes); an incident |
| Must survive | normal operation | **our VPS being down** — that is exactly when it is read |

The second row of "Must survive" decides the architecture: a status page served by the box it
reports on goes dark at the one moment it is needed. So the two pages do NOT share a host design.

## 1. Recommendation (owner decides — §6)

### 1a. Name: "Pembaruan", not "logs"

`logs.tokophi.com` reads as *server logs* — to a seller it sounds technical, and to anyone else it
looks like an exposed log endpoint. Recommended public name **Pembaruan** (matches "Panduan"; plain
Indonesian). Keep `logs` and `changelog` as redirects only, so a typed or old link still lands.

### 1b. Pembaruan lives on the apex: `tokophi.com/pembaruan/` (recommended)

| Option | Cost | SEO / GEO | Verdict |
|---|---|---|---|
| **A. Section of `apps/landing` at `tokophi.com/pembaruan/`**, `pembaruan.`/`logs.`/`changelog.tokophi.com` → 301 | one content collection + 2 page templates; **no new container** | authority stays on the apex; release notes are exactly what AI answers quote ("does TokoΦ support X?") | **Recommended** |
| B. Own app `apps/pembaruan` on `pembaruan.tokophi.com` (like Panduan) | 6th container: +build minutes per deploy (deploys already ~18–20 min, `DEPLOY.md`), +image disk, own robots/sitemap/footer | a new host starts with no authority | only if the owner wants it visually separate |
| C. Section inside Panduan (`panduan.tokophi.com/pembaruan/`) | small | splits reader: Panduan is "how", Pembaruan is "what changed" | acceptable fallback |

Landing already has the blueprint UI, the legal footer, `sitemap.xml` generation (picks up new pages
automatically) and an AI-open `robots.txt`; option A inherits all of it.

### 1c. Status lives OFF the VPS: `status.tokophi.com` on Cloudflare (recommended)

- **Probes:** reuse what exists — `.github/workflows/uptime.yml` already runs `ops/tokophi-probe.sh`
  off-box every 10 min (HTTP to the 5 hosts + DB, `TOKOPHI_PROBE_SKIP_SSH=1`). Extend it to write one
  JSON result per run (timestamp, component → up/degraded/down, latency) instead of only pass/fail.
- **Store:** results appended to a data branch in the repo (`status-data`) or to Cloudflare R2/KV.
  Repo branch = zero new service, full history in git; R2 = no commit noise. **OWNER** (§6).
- **Site:** a tiny static page on **Cloudflare Pages** (independent of Coolify/Vultr) that renders
  the latest state + 90-day bars from that JSON, plus incident posts written as Markdown files.
- **Alternative (fastest, vendor):** a hosted status page (e.g. Better Stack, Instatus) — minutes to
  set up, but a third-party brand, their probe locations, and a monthly cost past the free tier.
  Choosing one is a vendor decision for the owner; check its current terms before committing.

Known limits to state on the page, not hide:
- GitHub Actions `schedule` is best-effort (runs can start late or be skipped under load) — the page
  shows "terakhir dicek <waktu>" so a stale probe is visible instead of reading as "normal".
- One probe location (GitHub's runners) — not a multi-region measurement.

## 2. Pembaruan — content

**Source rule:** `CHANGELOG.md` is the ENGINEERING record (PR numbers, migrations, ADRs, provider
names). It is not publishable as-is. Each public entry is written separately, in seller language,
from a merged + deployed change. One entry per release day.

Entry shape (one Markdown file per entry in a content collection):

```yaml
title: "Checkout lebih cepat dan ongkir otomatis dari alamat pickup"
date: 2026-12-18            # the DEPLOY date (live), not the merge date
tags: [baru, perbaikan]      # baru | perbaikan | perubahan | keamanan
audience: [seller]           # seller | pembeli | afiliator
panduan: /pesanan/booking-pengiriman/   # optional deep link into Panduan
```

Body: 1–4 bullets, each = what the seller can now do / what changed for them / what they must do
(if anything). Screenshot only when the screen changed visibly (reuse `public/screens`).

Content rules (from AGENTS.md / DESIGN.md, not new):
- **No provider brands that are hidden from clients** (AGENTS.md "Billing": provider brands stay
  hidden) — say "kurir", "pembayaran", not the aggregator/gateway name, unless Panduan already names it.
- **No invented numbers**; prices/fees read from `lib/offer.ts` like every landing page.
- Breaking or money-touching changes say so in the first line ("Perlu tindakan: …").
- Never mention internal incidents here — that is the Status page's job.

Page set: `/pembaruan/` (newest first, filter by tag/audience via plain links, no JS needed),
`/pembaruan/<slug>/` (one entry, `Article` JSON-LD with real date), `/pembaruan/rss.xml`.
Backfill: rewrite the seller-visible items of the last ~3 months of `CHANGELOG.md` (from
2026-09 onward) — about 15–25 entries.
Entry point: footer link "Pembaruan" on tokophi.com + Panduan; optional "Yang baru" link in Dashboard
Seller (separate admin task, not in this scope).

## 3. Status — content

Components (seller-facing names; each maps to a probe that already exists or is listed as new):

| Component (public name) | What is probed | Probe today? |
|---|---|---|
| Toko online (`<slug>.tokophi.id`) | GET the demo store home, expect 200 | yes (host check) |
| Checkout & pesanan | the public API answers (non-mutating route, e.g. ongkir quote with the probe's own fixture, or a health route) | partial — `db_ongkir`; define the exact request in PS-3 |
| Dashboard Seller (`app.tokophi.com`) | GET `/login`, expect 200 | yes |
| tokophi.com & Panduan | GET apex + `panduan.`, expect 200 | yes |
| Pembayaran langganan | none safe from outside — report only through incidents | no (manual) |

Never expose: DB host/state wording, container names, internal hostnames (`rich.`), provider names.

States: **Normal** · **Sebagian terganggu** · **Terganggu** · **Pemeliharaan**. Plus "terakhir dicek".

Incidents: Markdown files (`incidents/2026-12-18-checkout-lambat.md`) with status timeline
(Diselidiki → Teridentifikasi → Dipantau → Selesai), affected components, times in WIB.
History: 90 days of daily bars per component, computed from stored results only — **no uptime % is
shown until 30 days of data exist** (SLA-DRP.md: "until an SLI is recorded continuously, any SLO
here is an intention, not a measurement").
Planned maintenance: only for real downtime windows (routine deploys are ~7–8 s per surface,
SLA-DRP.md §4 — not announced individually).
Subscribe: RSS of incidents first; email later (a transactional mailer exists since #548 — `packages/lib/src/mail.ts`; the support address is still parked, `2026-12-08-support-email.md`).

## 4. Must happen before either goes live

1. **Reserve the slugs.** `packages/lib/src/store-slug.ts` `RESERVED_SLUGS` has `panduan` but NOT
   `status`, `logs`, `changelog`, `pembaruan`. A seller could register a store with one of these
   slugs today. Add them, and check production for an existing store with those slugs first
   (read-only query) — if one exists, that is an owner decision, not a rename.
2. **Routing.** `status.` must NOT be served by the VPS Traefik (it points to Cloudflare Pages via a
   DNS record of its own). `pembaruan./logs./changelog.` → 301 to `tokophi.com/pembaruan/` (Cloudflare
   redirect rule or Traefik label at priority 100, above the store wildcard — same pattern as
   `account.` in `DEPLOY.md`).
3. **Cloudflare proxy** stays on for every record (AGENTS.md: the wildcard's Origin CA cert).

## 5. Tasks (mirrored in TASKS.md)

| ID | Task | Size | Done when |
|---|---|---|---|
| PS-0 | Reserve `status`, `logs`, `changelog`, `pembaruan` in `RESERVED_SLUGS` (+ read-only prod check for existing stores with those slugs) | S | test in `store-slug` suite red without the entries, green with; prod query result recorded |
| PS-1 | Owner decisions in §6 recorded in this file | S | §6 has answers + date |
| PS-2 | Pembaruan: content collection + `/pembaruan/`, `/pembaruan/<slug>/`, RSS, footer links (landing + Panduan) | M | `astro check` 0/0; SEO checker 0 fail on both templates; RSS validates; 1440/390 screenshots |
| PS-3 | Pembaruan: backfill 15–25 seller-language entries from CHANGELOG.md (2026-09 →) | M | each entry traceable to a CHANGELOG/PR line; no hidden provider names (guard test greps the collection) |
| PS-4 | Status data: `uptime.yml` writes one JSON result per run to the chosen store; component map defined | M | 24 h of results stored; a forced-fail run shows `down` for that component |
| PS-5 | Status site on Cloudflare Pages + DNS `status.tokophi.com`; incidents collection; "terakhir dicek" | M | page loads with the VPS unreachable (test: point a preview at a dead host); 1440/390 screenshots |
| PS-6 | Redirects `pembaruan.`/`logs.`/`changelog.tokophi.com` → `/pembaruan/`; docs (`DEPLOY.md`, `SLA-DRP.md` link) | S | `curl -I` each returns 301 to the apex path |

Order: PS-0 first (cheap, closes a squatting hole now) → PS-1 → PS-2/PS-3 → PS-4 → PS-5 → PS-6.

## 6. Owner decisions (open)

1. Public name and host: **Pembaruan at `tokophi.com/pembaruan/`** (recommended) vs own subdomain app.
2. Status: **self-built on Cloudflare Pages** (recommended) vs hosted vendor.
3. Status data store: repo branch vs Cloudflare R2/KV.
4. Show uptime % after 30 days of data: yes / no.
