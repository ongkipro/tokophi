# OPEN — current development handoff

**Re-verified 2026-09-07 against the code, `BUILD-LOG.md` and production (branch `feat/sweep-0907`).**
Previous refresh: 2026-08-16 (consolidated pre-release audit) — that version's "13 P0 release
blockers" had been false since 2026-08-22, and it dropped the N36–N43 disambiguation table that
`AGENTS.md` promises lives here. Both are corrected below.

This file is a navigation handoff. It is not a second task board.

## 📋 Reconciled Audit Backlog — 2026-12-08 (`AUDIT-BACKLOG-1208`)

Re-verified against `main` `efa0fa17` (`136` migrations `0000`–`0135`, post-`COD-FIN-1206` `#540`/`#542`, post-`SHIP-CONFIG-1204` `#543`/`#544`, post-`UI-1207` `#546`): full wave-ordered backlog recorded in [`2026-12-08-system-docs-uiux-backlog.md`](./2026-12-08-system-docs-uiux-backlog.md) (owner: "kamu buat catatannya biar nanti dikerjakan"). Start with **OPS-1** (`tokophi-sync-prod` `133 → 136` + `npm ci --include=dev` in main checkout) and **Wave 1** (`OrderFunnel.astro`/`thanks.astro` missing `3,33%` COD fee, `apps/landing` false claims, `apps/docs` pre-SOM Panduan rewrites, `.env.coolify.example`).

## ⏸ Checkpoint — 2026-12-02 20:15 UTC (owner: "checkpoint dulu")

**State:** `main` = `0e608869`, clean, in sync with `origin`. **Production = `15958885`** (PR #532), 7/7 containers healthy, **135 migrations** (`0000`–`0134`), `ops/tokophi-probe.sh` exit 0, disk 59 % / 36 GB free. No open PR from this session, no worktree, no dev server running.

**Shipped 2026-12-02 (each verified on production, evidence in `BUILD-LOG.md`):**

| Release | What |
|---|---|
| `c3ca6501` | migration `0133` dropped `shipping_aggregator` + `aggregator_provider` (KiriminAja provider row, unused since SOM-9). Area tables kept. Demo orders kept: owner rule — enrich the demo by ADDING data, never delete it. |
| `cfeca9ab` (PR #531) | UI-REVIEW-1202: D1–D4 decided and built, Seller/Super Admin/Affiliate/Akun TokoΦ on `@tokophi/ui` + shadcn, raw palette → 0, dead controls removed, phone cards on every SA table. |
| `0a77d586` (ops, on the VPS) | `tokophi-docker-cleanup.sh` turns aggressive at **65 %** (= probe line; was 70 %). Old script kept as `.bak-20261202`. |
| `15958885` (PR #532) | migration `0134_page_seo`: Halaman SEO fields finally save; Produk tiles → tabs; affiliate ledger paged at 50. |

**Next, in order (each needs the owner first):**
1. 🔴 The 9 stores waiting on Mengantar consent (block above) — owner action, not code.
2. Review the DRAFT full-system review in `tokophi-internal` (block above) and move approved items into root `TASKS.md`.
3. Remaining UI findings needing a product decision (`2026-12-02-ui-review.md`): Akun TokoΦ public order tracking + proof-of-transfer upload; Affiliate store directory, status notifications, self-service password reset. Plus UI-REVIEW-1116 O-05 and P2 O-13…O-16 (`TASKS.md`).
4. ~~Known pre-existing red test `kelola/sync.test.ts`~~ — resolved 2026-12-03: the local `tokophi_test` was half-migrated (journal 128, `signup_codes` missing); dropped and recreated, full `test:db` 2,676/2,676 green. If DB suites SKIP with a migration error, drop `tokophi_test` first.

**Traps hit today (so the next session does not repeat them):**
- The workstation's npm config sets `omit=dev`: a fresh worktree needs `npm ci --include=dev`, or `drizzle-kit`, `vitest` and `dotenv` are missing.
- `drizzle-kit migrate` reads `DATABASE_URL` from the **process env**; running it from the wrong directory silently used `.env` instead of the throwaway DB. Run it inside `packages/db` with the env exported, then check `select count(*) from drizzle.__drizzle_migrations` on the TARGET.
- `astro dev` (Astro 7) **detaches** by default and inherits the shell's `NODE_ENV=production` (affiliate then answers 503 "belum dibuka" in dev). Start it with `NODE_ENV=development node …/astro.mjs dev --ignore-lock`, kill only your own PID.
- Storefront dev resolves the tenant from `Host`: use `batiknusantara.127.0.0.1.sslip.io:<port>` (`.tokophi.id` is not in `allowedHosts`).
- Two same-day full rebuilds produce ~31 GB of build cache; the 65 % cleanup line now handles it, but check `df` after a heavy deploy day.
- The `gh` CLI prints a "hint … stop waiting" block on `pr merge`/`pr view`: a watcher grepping for `stop` will fire on it.

**Leftovers deliberately kept:** VPS `/tmp/pre-cfeca9ab-…dump`, `/tmp/pre-15958885-…dump`, `/tmp/pre0133-shipping_aggregator.dump` (pre-deploy safety copies, mode 600; delete after a few days of green probes). Local DBs `tokophi_pre_sync_*` belong to `tokophi-sync-prod`'s own retention, `*_test` to the test harness — not touched.

## 📝 Pending owner re-review — 2026-12-02

Full system & needs review (overall, Seller, Super Admin, buyer, affiliate): moved to private repo `ongkipro/tokophi-internal` (`audits/2026-12-02-tokophi-full-system-review.md`).
**DRAFT, not yet reviewed by the owner** — none of its recommendations are active tasks. Review it first (checklist at its end), then move approved items into root `TASKS.md`.

🔴 **Action (2026-12-02): 9 active stores cannot take orders.** Their Mengantar accounts await the OWNER's consent (`awaiting_consent`), so checkout quotes no shipping. The store list and owner steps live in the private repo `ongkipro/tokophi-internal` (`ops/2026-12-02-mengantar-pending-consent-stores.md`). Never set consent by SQL or from Super Admin.

📝 **KiriminAja DB cleanup (2026-12-02):** [`2026-12-02-kiriminaja-db-cleanup.md`](./2026-12-02-kiriminaja-db-cleanup.md). Step A **live on production** (`c3ca6501`, migration `0133` dropped `shipping_aggregator` + `aggregator_provider`; verified 15:57 UTC). Step B declined by the owner: demo orders stay; to enrich the demo, ADD data, never delete. 1 real merchant's old order: the seller closes it. `kiriminaja_areas` / `kelurahan` are CORE address data and stay.

## ▶ Resume here — 2026-11-13

Production: dedicated host since 2026-11-01, release `fc843b29` (2026-11-15: #481 FK indexes, migration `0126` — 127 migrations), before it `5efd052b` (2026-11-14: #476 affiliate programme + #477 UI polish + #479 V11 — **affiliate area OPEN**, programme on for the demo store only; #473/#471 buyer account, dormant — BUILD-LOG 2026-11-14 09:15; on top of #469 plugins, #468 pricing, #465 PAY-RETRY, #466 store-level provider), probe green — `STATUS.md`. Deploys are
MANUAL on this host (`DEPLOY.md` step 2). **Mengantar (ADR 0018) is live for the demo store only** (owner-attached
account, non-COD); every other store waits for Mengantar's production Partner origin + IP allow-list (O2).
Next on that path: the first real Mengantar booking + cancel (test order `PHI-555925447U5H`, unpaid), then
PAY-QRIS-EXPIRY (`specs/docs/TASKS.md`).

**Local-only unfinished work (owner workstation, 2026-11-15 worktree cleanup)** — kept as LOCAL branches in
`~/Projects/tokophi`, not merged, not pushed (the repo is public; WIP snapshots were not reviewed for it):
- `feat/seller-release-h2` — Task 8.39 "seller funds withdrawable H+2 after delivery" (owner ruling 2026-10-15) + its ledger fix; **not on `main`** (no `RELEASE_DELAY_DAYS` there). Money path — needs a fresh port + review.
- `feat/autolaris-auto-confirm` — AL-AUTOCONFIRM (AutoLaris auto-confirm via Advice cron + callback fixes (A)/(C), 2026-11-05), uncommitted work saved as a `wip(snapshot)` commit; "review pending".
- `fix/landing-review-r8` — landing review r8 (narrow screenshots, edge-cache plan), 2 commits.
Everything else (60 local branches: 21 merged, 39 superseded — affiliate/buyer-account lines, Aug Stage-4 task branches, Astro 7/deps already on `main`) was deleted
after `git bundle` archives: `/data/backups/tokophi-worktrees/tokophi-{worktrees,branches}-20261115.bundle` (+ `.heads`; restore with
`git fetch <bundle> <branch>:<branch>`). `~/Projects/tokophi-kelola` (panel 2) is still in use by another session — left alone.

✅ **R2 offsite backup restored 2026-11-16 07:16 UTC** (was down since 2026-11-15 ~08:00, 401): new token via `tokophi-r2-apply`, redeploy → `offsite-ok`, first `.globals.sql` pairs offsite (R-22), bucket lock `postgres/` 29 d active (409 on overwrite). BUILD-LOG 2026-11-16 07:20.

**Open PRs: none** after the 2026-11-15 sweep (`gh pr list`). Merged: #421 (AGENTS.md split, brought up to
date), #481 (port of #426 — FK indexes as `0126`). Closed as superseded, with a comment on each: #426 (→ #481),
#418 (main gates CRM per store), #385 (old-host `watch_paths`; deploys are manual now), #396 (README rewritten
2026-09-14), #423 and #456 (history backfilled into `BUILD-LOG.md`; OUT-1028 resolved by the cutover). #424,
#430, #431, #455 were closed earlier — their affiliate half became AFFILIATE-P2, the buyer half BUYER-ACCOUNT-P1.

- **Store affiliate programme → AFFILIATE-P2 (2026-11-14, ADR 0022, its own PR on `feat/affiliate-p2`).** The
  affiliate half of #424/#430/#431/#455 is ported onto `main` with the owner's changed identity (affiliates get
  their OWN accounts at `affiliate.tokophi.com`, not the buyer account), as migration `0125`. The 2026-10-29
  audit gaps are closed there: order-route wiring tested end to end (typed beats `?ref=`, bad code never costs
  the sale, self-referral, programme off); UNIQUE `(store_id, phone)`, CHECK `commission_idr >= 0` and a
  composite FK `(affiliate_id, store_id)` in the schema; the anonymous `/affiliate` form and its "Nomor ini
  sudah terdaftar" oracle are gone. Once it merges, #424/#430/#431/#455 can be closed unmerged (their buyer
  half shipped as #471).
- **Known, not fixed:** two media pickers still load the full library (`collection-editor.tsx`,
  `article-editor.tsx`).
- **Owner decision:** 283 commits on `main` carry an AI `Co-authored-by` trailer (DEC-014: not rewritten);
  the repo is public now. A rewrite is a force-push and needs approval of the exact command.
- ⚠️ **Never rewrite a shared account's credentials to test** — mint a throwaway `store_users` row and
  delete it afterwards (BUILD-LOG 2026-10-29).
- Local only: worktree `~/Projects/tokophi-consolidate`, branch `demo/affiliate-media` (unpushed, clean).

> **Newest sweep: `specs/docs/tasks/2026-10-29-overall-review.md`** (2026-10-29) — every finding
> re-checked in code; 🔴 P0s there: Astro/@astrojs/node Host-header crash (R-10), off-box uptime +
> Vultr balance alert (R-20). It also lists the stale states in THIS file (R-41) — trust it over the
> 2026-09-07 notes below where they disagree.

## 🔴 Open from production — 2026-09-07

Both surfaced by the incident in `BUILD-LOG.md` 2026-09-07 11:53 UTC. Neither is fixable in code.

1. **KiriminAja sandbox refuses the VPS IP.** `tdev.kiriminaja.com /api/mitra/province` →
   `401 "Your IP address 45.77.33.112 were not allowed to access this API"` (probed from inside the
   admin container, key never printed, `KIRIMINAJA_ENV=sandbox`). So `op:"rates"` answers
   `SHIPPING_QUOTE_UNAVAILABLE` → **no ongkir → no COD → no order can be placed**, while kecamatan
   search, kelurahan and kodepos keep working (local tables) — the checkout LOOKS alive. The IP is
   unchanged since provisioning; the allow-list entry lapsed or was removed on the vendor side.
   **Owner action:** re-add `45.77.33.112` at the KiriminAja developer sandbox dashboard, then
   Super Admin → Pengaturan → "Tes koneksi KiriminAja" (`kaTestConnection`, hits `province`, free).
   Do NOT run the AutoLaris test — it creates a real Rp10.000 QRIS bill. Code follow-on: N35's
   2026-09-07 addendum in [`NEXT.md`](./NEXT.md) (surface an upstream REFUSAL, not just the env name).
2. **The VPS `volumdev` was suspended for billing ~70 h and nothing alerted anyone.** Off
   2026-09-04 20:27 WIB → 2026-09-07 18:47 WIB (`journalctl --list-boots`); every `tokophi.com` host
   answered Cloudflare 522; found only because a merchant reported "cannot search kecamatan".
   Balance $9.35 vs $10.36 pending; the promo credit expired 2026-08-20. 0 orders lost (last order
   2026-08-26) but none possible. Every internal signal — `cron_runs`, `health/env`, backups, the
   Analitik → Sistem card — died with the box, by construction. **Open: external uptime monitoring
   on the four hosts + a Vultr balance/invoice alert to the owner.** Owner-side; no repo change.

## Current status

- Unrestricted production release is still blocked; **Stage 7 (release gate) has never been run.**
- Repository-root [`TASKS.md`](../../../TASKS.md) is the only active queue and release gate. Counted
  2026-09-07 from its `Status:` lines: **Stage 4 P0 — 13/13 DONE** (last one 2026-08-22).
  **Stage 5 P1 — 12 open:** 5.1, 5.4, 5.6, 5.7, 5.8\*, 5.12\*, 5.13, 5.14, 5.15, 5.18, 5.19\*, 5.20\*.
  **Stage 6 P2 — 6 open:** 6.1, 6.3, 6.4, 6.6, 6.7, 6.8. (\* = owner-gated: an account-scope
  decision, CI on a private repo, written KiriminAja confirmation, real Google OAuth credentials.)
- The epic-level map [`../TASKS.md`](../TASKS.md) was re-verified 1:1 against the code on
  2026-09-07 (22 items flipped, Epic 8 added for work shipped since 2026-08-24).
- TokoΦ Account: ADR 0016 **accepted 2026-11-14** (Task 5.8 done); phase 1 = BUYER-ACCOUNT-P1 (buyer account, merged dark when its PR lands — production enablement is owner-gated, see ADR 0016). Store affiliate = phase 2.
- Production mutation, deployment, credential rotation, and infrastructure changes remain owner-gated.
- **CI is inert**: `.github/workflows/ci.yml` exists and caught a real bug on 2026-08-27, but the
  repo went PRIVATE again on 2026-08-28 by owner order (`gh api` → `private`, 2026-09-07). Task 5.12.

## Shipped since the 2026-08-16 refresh — do not re-file

All in `BUILD-LOG.md` under the date. Finance overhaul FIN-01/02/03 + fee schedule enforced in
checkout (2026-08-24) · KiriminAja UAT pack: hint-only AWB webhook + 9-scenario sim, AutoLaris Create
Order `submit` (2026-08-24) · Advertiser + Customer Service roles (2026-08-24) · thanks page driven
with a REAL payment (2026-08-26) · ads precision, `value` = goods only (2026-08-26) · zero-downtime
deploy 81–115 s → 7–8 s (2026-08-28) · full audit: OVO switched OFF in prod, `expiryStamp` pinned to
WIB (2026-08-31) · Task 5.19 honest-label half + seed COD finance (2026-08-31) · offsite backup
sidecar to R2, proved against a real S3 endpoint, **inert until the owner mints an account-scoped R2
token and a restore is exercised once** (2026-09-02) · generated page map + 35-finding route sweep,
2 🔴 still open (AD-3 `BN` initials, SF-1 feed origin) (2026-09-04) · Log Sistem + SA-1/SA-2/SA-4
(2026-09-04).

## 💰 Finance & pricing audit — 2026-09-16 (Tasks 8.24–8.32; 8.32 is the umbrella)

`specs/docs/tasks/2026-09-16-finance-pricing-audit.md` — read-only audit, nothing applied. Re-validated the same day: F9 upgraded to 🔴 (the paid-callback amount gate has never met a real callback; the vendor's payload is unpublished; production has 0 completed gateway payments), new 🔴 F12 (no refund path for a paid-then-cancelled order; exposure Rp0 today). Order of work (Task 8.32): **F9 shape-logging + one captured callback** → **8.31** (refund fact) → **8.24** (cron renewal invoice cannot be created: `"BCA"` channel + create_payment + exact callback) → **8.25** (QRIS fee shown ≠ billed; **owner picks (a) collect ourselves / (b) base = payable**, and capture one real callback) → **8.26** (MRR counts comps; real paying merchants: 0) → **8.27** (demo money in platform KPIs; **owner picks purge vs flag**) → 8.28 → 8.29 → 8.30. Money suites are 91/91 green today; every finding is around the engines, not in them.

## 🚀 Production go-live — 2026-09-16 (Tasks 8.33, 8.34)

**8.33** provider keys (sandbox + production) and the env switch move into Super Admin (encrypted with the existing `INTEGRATION_TOKEN_KEY` helper, owner rank, audited, DB > env, short-TTL cache) — today the keys are `process.env` only and `shipping_aggregator.api_key` / `platform_payment_gateways.credentials` are dead columns. **8.34** sequences the go-live: 8.33 → KA production key + production allow-list (owner) → F9 callback capture + 8.31 refund fact → one real payment → switch → one real booking with sorting code → one cancel → close 8.9. Gates: F9 and F12 closed before any switch; each real-money step authorised individually.

## 🔴 Waiting on the owner (re-verified 2026-09-07)

| | what is actually being asked |
|---|---|
| **KiriminAja allow-list** | ~~above, item 1~~ **RESOLVED 2026-09-09** — owner re-added the IP; rates 200 with COD from inside the container, live checkout total moved to Rp125.400 in Chromium (BUILD-LOG 2026-09-09; Super Admin update-log v1.4.0). Production still runs `KIRIMINAJA_ENV=sandbox` — that is Task 8.9, not this. |
| **Akun TokoΦ (buyer account) — DEFERRED 2026-11-14** | Owner: "kita skip dulu". Dormant in production until Google OAuth client + `GOOGLE_*` in Coolify, UU PDP text approved, revoked-session retention chosen. Full checklist: `specs/docs/TASKS.md` → BUYER-ACCOUNT-ENABLE. |
| **Uptime + billing alert** | above, item 2. |
| **KiriminAja production cutover** | ✅ **DONE 2026-09-17** — production runs the KiriminAja PRODUCTION account (`STATUS.md`); the row below is the history. Was: `KIRIMINAJA_ENV=sandbox` in production (AUDIT-FULL 2026-08-31 ③); the UAT sheet revision 3 is FILLED (2026-09-14, Markdown at `specs/docs/uat/`, see `KIRIMINAJA.md`) after two vendor reviews the same day (v6.1-shaped payload; then force_insurance / insurance fee / Σ qty / COD formula) — all in code, 8/8 re-booked at 4 kg volumetric — and **awaits the owner's submission**, so there is no production key. Same contract both sides (owner ruling 2026-08-03) — an endpoint swap, nothing else. |
| **R2 credential + restore drill** | `backup-offsite` is deployed and UNHEALTHY on purpose. Needs a Cloudflare token with **R2 Storage: Edit** (both existing tokens are zone-scoped) and one restore-from-R2 into a throwaway DB (`DEPLOY.md` runbook). Until then the only backups sit on the box that was just suspended for 70 h. |
| **Coolify panel + origin exposure** | AUDIT-FULL ①②: `:8000/6001/6002/8080` answer from the public internet and `:443` by IP bypasses Cloudflare. Decision: IP allow-list vs SSH tunnel. |
| **N29 — rotate the exposed accounts** | Runbook `2026-08-03-rotate-exposed-owners.md` still reads *"WRITTEN, NOT EXECUTED"*; a 2026-08-23 BUILD-LOG line says the seeded platform passwords "were rotated (N29)". **Contradiction — not verifiable without production access; re-measure principals before trusting either.** |
| **N2 — two Cloudflare zone settings** | Still ON: `toko.tokophi.com` served 4 `email-decode`/`email-protection` hits on 2026-09-07. Procedure in `CLOUDFLARE-PERF.md` §1–§2; needs a token with ruleset permission. |
| **N16 — `tokophi_app` DML on platform tables** | Unchanged: `0012_tenant_rls.sql` grants remain, no `REVOKE` in 0000–0105. Architecture decision before any PostgREST cutover. |
| **Prepaid shipping absorption** | ADR 0014 settled COD; prepaid runs the same shape and is undecided (figure on Super Admin → Analitik reads *"belum diputuskan"*). Needs its own ADR. |
| **N25 — `color_palettes` orphan** | Still in no `schema.ts` entry and no migration; `SCHEMA.md:133` still lists it from the dev container. Drop on the shared container = destructive, owner call. |
| **Zero-downtime → absolute zero** | Three structural options recorded in BUILD-LOG 2026-08-28 ⑤; none executed without an order. |

## ⚠️ `NEXT.md` has EIGHT duplicated numbers — always quote the TITLE

The doc sweep (#146) and audit wave 7 (#148) both numbered from N36. #146 landed first, so the numbers
are its; wave 7 reused them. **Nothing has been renumbered** — renaming another stream's live entries
mid-flight is how two people work the same id from opposite ends. Wave-7 headings carry a `(wave 7)`
suffix where they were rewritten; the rest you disambiguate by title. Statuses re-verified 2026-09-07.

| id | #146 — shipping / KiriminAja | #148 — audit wave 7 |
|---|---|---|
| N36 | Five status codes unmapped ✅ | Tenant from the BODY ❌ refuted |
| N37 | `pickup_number` + VA/COD ✅ | Body-size / array caps ✅ |
| N38 | **Label missing required fields** 🟡 plumbing ✅ 2026-08-12; **insurance column + sorting code still open** | Provider error text ✅ |
| N39 | **Webhooks** 🟡 receiver SHIPPED 2026-08-24 (`api/public/kiriminaja/webhook`, hint-only, verified pull); registration on the vendor side not recorded | Money tests skipped in a worktree ✅ |
| N40 | `v6.1` → **v6.2 MIGRATED 2026-08-20** ✅ | `NaN` in an SVG path ✅ |
| N41 | **Courier holidays (`libur`)** 🟠 still no code (0 matches) | Seed drift 🟡 all 5 measured 2026-08-12; 2 backfills await approval |
| N42 | COD settlement ✅ (ADR 0014) | `SEED_FORCE=1` destroys config ✅ (`seed-guard.ts`, #150) |
| N43 | flake ✅ (was never real) | Defects only in a commit body ✅ |

(`N18a`/`N18b` look like a collision to a naive grep. They are not.)

## Start here

1. Read [`../AUDIT-SUMMARY.md`](../AUDIT-SUMMARY.md) for current evidence, limitations, and release gates.
2. Read [`../REQUIREMENTS.md`](../REQUIREMENTS.md) for accepted behavior and current `NOT MET` or `PARTIAL` status.
3. Execute root [`TASKS.md`](../../../TASKS.md) in its stated dependency order and parallel-lane contract.
4. Run Stage 7 only after Stages 4–6 are integrated.
5. Update requirement status, audit evidence, status, and release language only from executable proof.

If documents disagree, use this order:

1. Executable code, migrations, tests, and observed runtime evidence.
2. Accepted ADRs and the canonical domain owner named in [`../DEVELOPMENT_READINESS.md`](../DEVELOPMENT_READINESS.md).
3. [`../REQUIREMENTS.md`](../REQUIREMENTS.md), [`../AUDIT-SUMMARY.md`](../AUDIT-SUMMARY.md), and root [`TASKS.md`](../../../TASKS.md).
4. Dated audits, handoffs, worklogs, and historical task ledgers.

Never promote a dated observation into current behavior without rerunning its check.

## Active contracts

- Implemented architecture: [`../ARCHITECTURE.md`](../ARCHITECTURE.md)
- Deployment and production safety: [`../DEPLOY.md`](../DEPLOY.md)
- Security posture: [`../SECURITY.md`](../SECURITY.md)
- Data model: [`../DATA_MODEL.md`](../DATA_MODEL.md)
- Observability and operations: [`../OBSERVABILITY.md`](../OBSERVABILITY.md)
- Privacy and compliance engineering: [`../PRIVACY-COMPLIANCE.md`](../PRIVACY-COMPLIANCE.md)
- Money map: [`../FINANCE.md`](../FINANCE.md)
- Every route → file → data/actions → gate → tests: [`../PAGE_MAP.md`](../PAGE_MAP.md) (generated)
- Proposed TokoΦ Account behavior: [`../TOKOPHI_ACCOUNT_SPEC.md`](../TOKOPHI_ACCOUNT_SPEC.md)
- Proposed headless storefront behavior: [`../HEADLESS_STOREFRONT_SPEC.md`](../HEADLESS_STOREFRONT_SPEC.md)

## Historical evidence

The following files remain useful for incident detail and decision history, but do not own current work:

- [`NEXT.md`](./NEXT.md): long-form historical queue with duplicate identifiers and stale-state warnings — its open/closed marks were re-verified 2026-09-07 (N1, N28, N35, N40, N42 (wave 7), N44, N46, N47, N48, N59–N63 closed with pointers; N2, N16, N25, N29, N38, N39, N41, N56, N57, N58 still open).
- [`../BACKLOG.md`](../BACKLOG.md): historical priority ledger.
- [`../WORKLOG.md`](../WORKLOG.md): chronological implementation record.
- [`2026-09-03-resume-checklist.md`](./2026-09-03-resume-checklist.md): the owner's and engineering queues frozen before the 2026-09-03 restart.
- Dated files in this directory: session handoffs, audit waves, production measurements, and closed implementation contracts.

When a historical entry is still relevant, trace it to a current requirement and root task before changing code. Do not reopen or implement work solely because an old checkbox remains open.
