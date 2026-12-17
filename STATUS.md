# Status — tokophi

Updated: 2026-12-18
Status: Active
State: VERIFIED
Review-Risk: R2
Independent-Review: PENDING
Primary-Worker: Main Session
Independent-Reviewer: UNSET
Independent-Review-Head: UNSET

> **This file is a thin pointer, not a second status document.** Detailed subsystem status (real / seeded / dormant) lives in [`specs/docs/STATUS.md`](specs/docs/STATUS.md). The single active execution queue is root [`TASKS.md`](TASKS.md); [`specs/docs/TASKS.md`](specs/docs/TASKS.md) is the historical epic ledger. The durable execution log is [`BUILD-LOG.md`](BUILD-LOG.md).

## Now / Next / Blockers / Standing rules

- **Now:** Production serves **`c14d34f9`** (PR `#575`, 2026-12-18 — clean light landing redesign + `/syarat` + Panduan brand sync; no migration, 138 migrations unchanged; rollback `760e64a6`). Earlier: `760e64a6` (PR `#572`, 2026-12-13 — Mengantar Partner API 2.2 webhook hardening + `SYSTEM_MAP.md` refresh; rollback `31aced73` PR `#570`), on the dedicated Vultr Singapore host (`ongkipro/tokophi-internal`). Seven surfaces (`admin`, `super-admin`, `storefront`, `landing`, `docs`, `affiliate`, plus dormant `account`) run on Seller-Owned Money (`ADR 0023` accepted) and Mengantar-only shipping (`SOM-9`); schema head is `0137_mengantar_partner_webhook` (counts in [`specs/docs/SCHEMA.md`](specs/docs/SCHEMA.md)).
- **Next:** Fix `P0-1` COD `3,33%` fee preview in `OrderFunnel.astro` & `thanks.astro` (`TASKS.md` Task `9.1`), close remaining Wave 2 UI/UX polish (`9.2`, `9.3`), and run local `tokophi-sync-prod` (`137 → 138` migrations).
- **Blockers (owner-gated):** Mengantar production Webhook Secret + test delivery (`0137`), Mengantar sandbox partner credentials (`COD-FIN-1206` `D2`/`D3`), 9 stores `awaiting_consent`, live SPX + SPX-COD & AutoLaris BYOK proofs (`9.4`), `BUYER-ACCOUNT-ENABLE` (Google OAuth + UU PDP approval on `PRIVACY-COMPLIANCE.md`), `SUPPORT-EMAIL-1208`, Cloudflare AI bot switch, instant pager (`8.1`) & Vultr billing alert (`8.2`).
- **Standing rules:** Root `CODEMAP.md` (`codemap --check`) indexes the codebase; `TASKS.md` holds active work under 50 KB (`docs/archive/` holds completed/superseded history). Merges to `main` are serialised and deploys are triggered by hand (`specs/docs/DEPLOY.md`).

## Delivery state machine

Allowed forward path:

`PLANNED -> READY -> IMPLEMENTING -> VERIFYING -> REVIEWING -> INTEGRATING -> PRODUCTION_READY -> AWAITING_DEPLOY_APPROVAL -> DEPLOYED -> SMOKE_TESTING -> VERIFIED`

Use `BLOCKED` only as an interruption state. Record the blocker and exact state to resume. Do not skip verification/review/integration states. `production-gate` proves the transition from `INTEGRATING` to `PRODUCTION_READY`; it never deploys.

`RELEASE.md` owns release-specific truth: release ID, base, declared risk, rollback reference/command, backup proof, and readiness status. `OBSERVABILITY.md` owns post-deploy probes and runtime signal layers.

## Current state & verification evidence

- **Live release:** `760e64a6` (PR `#572`, deployed 2026-12-13 14:45 UTC; safety dump `/tmp/pre-mgrev-20261213T142827Z.dump`, 1021 entries; `ops/tokophi-probe.sh` exit 0; disk 29 %). Rollback `31aced73` (PR `#570`).
- **Live off-box monitoring:** `.github/workflows/uptime.yml` runs `ops/tokophi-probe.sh` every 10 min (`TOKOPHI_PROBE_SKIP_SSH=1`); SSH disk/heartbeat alerting and instant non-email paging remain open (`Task 8.1`).
- **Shipped December highlights:** `SOM-1..10` (`ADR 0023` Seller-Owned Money, frozen ledger, KiriminAja runtime removed, AutoLaris BYOK plugin `/plugin`), `SHIP-CONFIG-1204` (`3,33%` COD fee + `0135` gross/net view), `UI-1207` & `VOLUM-UI-1208` (`design/admin-contract.json`), `OPS-3-SLIM` multi-stage images, affiliate email reset (`0136`), Landing (`#561`) & Panduan (`#557`) overhauls, Mengantar Partner API 2.2 webhook (`#570`/`#572`).
- **Repo verification on `HEAD`:** `codemap --check`, `verify:source-size`, `verify:openapi`, `verify:doc-authority`, `verify:traceability`, `gen-page-map --check`, `verify-migrations` (`BUILD-LOG.md`).
