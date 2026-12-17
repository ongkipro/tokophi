# Release Manifest — tokophi

Release-ID: 760e64a6-pr572
Base: 760e64a6a9bf96a11958c18b34ef80063d1741e7
Environment: production
Declared-Risk: R2
Rollback-Ref: 31aced738ce1fcfe7e1e5a29d35a0f53576619a3
Rollback-Command: Coolify (dedicated host) → application tokophi → Deployments → redeploy commit 31aced738ce1fcfe7e1e5a29d35a0f53576619a3 (PR #570; image retained) or `git revert -m 1 760e64a6` → PR → merge → trigger the deploy BY HAND (`specs/docs/DEPLOY.md` step 2). Migration `0137` shipped in `31aced73`, so rolling back to `31aced73` requires no down-migration.
Backup-Proof: NOT_REQUIRED
Status: DEPLOYED

## Contract

This file defines the current release boundary. It is repository truth for release-specific metadata and MUST describe only the release currently being prepared.

- `Base` is the last deployed/accepted commit and must be an ancestor of `HEAD`.
- `Declared-Risk` is the human/agent-declared release risk (`R0`–`R4`).
- `Rollback-Ref` is the commit to restore if deployment fails; normally it equals `Base` (or the previous production commit when `Status: DEPLOYED`).
- `Rollback-Command` is an explicit supported repository/runbook command, not an assertion such as `true`. Do not put secrets here.
- `Backup-Proof` is `NOT_REQUIRED` unless migration risk requires a structured `backup://`, `snapshot://`, or artifact reference.
- Set `Status: READY` only after the release scope is frozen for production gating.

## This release — `760e64a6` (PR #572, Mengantar partner webhook review pass + `SYSTEM_MAP.md` refresh; deployed by hand 2026-12-13 14:45 UTC)

- **Scope:** Streamed 16 KB chunked-body cap on `POST /api/public/mengantar/webhook`, `getProviderRows()` served from 60 s provider cache (0 DB reads on forged webhooks), `mengantarSellerFacts` cached 60 s per process/env, rate-limited `last_at` delivery writes, and `SYSTEM_MAP.md` / `FLOWS.md` / `SECURITY.md` refresh (`BUILD-LOG.md` 2026-12-13 14:45 UTC).
- **Why R2:** Hardens an unauthenticated public webhook route and provider cache (`0` new migrations; production stays at **138 migrations `0000`–`0137`**). `Backup-Proof: NOT_REQUIRED`.
- **Verified:** CI 7/7 on GitHub Actions; pre-deploy safety dump `/tmp/pre-mgrev-20261213T142827Z.dump` (1,021 entries); every container healthy on `760e64a6`, `migrate`/`seed` `Exited (0)`; live production checks on `POST /api/public/mengantar/webhook`: small body → `404` (dormant, no secret stored), 20 KB body → `413`, chunked 20 KB → `413`; `ops/tokophi-probe.sh` exit 0; disk 29 %.

## Earlier release milestones (full chronology in `BUILD-LOG.md`)

- **`31aced73` (PR #570, 2026-12-13):** Migration `0137_mengantar_partner_webhook`, Mengantar Partner API 2.2 webhook route (dormant 404 until Webhook Secret set), Super Admin `"Webhook partner"` card + seller KYC/email/phone columns.
- **`e174f1cb` (PR #568), `e43b10de` (PR #566), `a2e2a51c` (PR #563), `09d7a718` (PR #561), `95f5ddc0` (PR #557):** Admin loading skeletons + disabled dummy demo TikTok pixel; topbar `getBalance()` & Analitik pre-voucher note; one-line product titles + demo refresh; Landing Borderless Gallery v2 overhaul; Panduan 53-page post-SOM overhaul.
- **`7907ebe5` / `43199dd0` (#556/#559), `ef20d8ee` (#550/#551), `b26d9c86` (#548, `0136`), `9ba3efab` (#546), `30337d9b` (`SHIP-CONFIG-1204`, `0135`):** Admin size contract (`design/admin-contract.json`), multi-stage slim images across 7 apps + `db-jobs`, affiliate self-service email reset via Cloudflare Email Sending, COD `3,33%` incl. PPN + gross/net view.
- **`7f310632` (SOM-9 `0132`), `c3ca6501` (`0133`), `15958885` (`0134`):** Seller-Owned Money (`ADR 0023` — Transfer Bank default, AutoLaris BYOK plugin `/plugin`, frozen read-only ledger, KiriminAja runtime removal).
- **`fc843b29` (PR #481, 2026-11-15):** Migration `0126_fk_lookup_indexes` (70 FK lookup indexes) after `7125fb14` (`0125` Affiliate) and `6592fbae` (`0121`–`0124` Buyer Account, dormant).
- **Historical baseline (`4b0f4c8`, PR #381, 2026-09-04 on retired `<retired-volumdev-ip>`):** Super Admin `/log-sistem` + audit-write guards.

`release-manifest .` reports this file as not gate-ready on purpose (`Status: DEPLOYED`, not `READY`) while no release is frozen for preparation.

## Next release

Nothing is frozen. Base the next release on `760e64a6a9bf96a11958c18b34ef80063d1741e7` (or current `origin/main`) and trigger deploys manually per `specs/docs/DEPLOY.md`.
