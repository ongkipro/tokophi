# OPEN — current development handoff

**Reconciled 2026-12-18 against `origin/main` (`0744188e`), production (`760e64a6`), and root [`TASKS.md`](../../../TASKS.md).**
This file is a compact navigation handoff for continuing sessions — **not** a second task board (root [`TASKS.md`](../../../TASKS.md) owns the active execution queue; older Sept/Nov/Dec 2 handoff logs were retired from here to remove stale KiriminAja/host references).

## 📍 Current state & live pointers (2026-12-18)

- **Repo / Production baseline:** `origin/main` = `0744188e`; production = `760e64a6` (`PR #572`), **7/7 surfaces** deployed (`admin`, `super-admin`, `storefront`, `landing`, `account` [dormant `503`], `affiliate`, `docs`), **100 tables**, **138 migrations (`0000`–`0137`)**. See [`../../../STATUS.md`](../../../STATUS.md) and [`../STATUS.md`](../STATUS.md).
- **Shipping & Money Model:** Seller-Owned Money & Mengantar-only (`ADR 0023`, `SOM-1..10`, migrations `0128`–`0137`). Direct bank transfer (`Rp0` admin fee) + BYOK AutoLaris plugin + seller Mengantar wallet (`3,33%` incl. PPN COD fee); KiriminAja runtime retired (`0133`).
- **Session checkpoint:** [`2026-12-13-checkpoint.md`](./2026-12-13-checkpoint.md) covers operational host/CI/test traps (without secrets or raw host identifiers in public docs — private access notes live locally on the owner workstation).
- **Active queue & backlog:**
  - Root [`TASKS.md`](../../../TASKS.md) owns Stage 9 (`9.1`–`9.6`), remaining Stage 5–8 items (`5.19`, `5.20`, `6.6`, `8.1`, `8.2`, `8.8`, `8.19`), and `Stage 7` release gate. Archived completed/superseded tasks live in [`../../../docs/archive/TASKS-2026-12-18.md`](../../../docs/archive/TASKS-2026-12-18.md).
  - [`2026-12-08-system-docs-uiux-backlog.md`](./2026-12-08-system-docs-uiux-backlog.md) tracks remaining checkout/UX/ops follow-ups (`P0-1`, `P1-1..3`, `OPS-1/2`, `PROD-1`) alongside shipped items (`P0-2`, `P0-3`, `P0-4`, `DOC-1..3`).
- **Working rules for shared environment:**
  - Local dev DB is a **1:1 production copy** (`tokophi-sync-prod`). Do **not** run `npm run seed`, `SEED_FORCE=1`, or `npm run reset` against `tokophi`; use `npm run test:db` (`*_test`) or a scratch branch DB for new migrations.
  - `npm ci --include=dev` (never plain `npm ci` when `omit=dev` is set globally); keep `git` worktrees clean and never use `git stash`.
  - Use [`../../../CODEMAP.md`](../../../CODEMAP.md) (`codemap --find <terms>`) before scanning paths.
- **Public repo hygiene (DEC-014):** Git history was NOT rewritten (`Co-authored-by` / historical commits remain); live root docs, `specs/README.md`, `specs/docs/STATUS.md`, and active task logs must not contain raw live server IPs, Tailscale IPs, Coolify UUIDs, secrets, or real merchant store slugs (`test/public-repo-hygiene.test.ts`).

---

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

1. Read [`../../../CODEMAP.md`](../../../CODEMAP.md) or run `codemap --find <terms>` to locate files fast.
2. Read [`../AUDIT-SUMMARY.md`](../AUDIT-SUMMARY.md) for historical audit context and [`../STATUS.md`](../STATUS.md) + [`../../../STATUS.md`](../../../STATUS.md) for current platform status.
3. Read [`../REQUIREMENTS.md`](../REQUIREMENTS.md) for accepted requirements and `NOT MET` / `PARTIAL` tracking.
4. Execute root [`TASKS.md`](../../../TASKS.md) (Stage 9 + remaining open items; completed Stages 0–8 archived in [`../../../docs/archive/TASKS-2026-12-18.md`](../../../docs/archive/TASKS-2026-12-18.md)).
5. Run Stage 7 release gate after all open blockers and Stage 9 verification pass.
6. Update requirement status, audit evidence, status, and release language only from executable proof.

If documents disagree, use this order:

1. Executable code, migrations, tests, and observed runtime evidence.
2. Accepted ADRs and the canonical domain owner named in [`../DEVELOPMENT_READINESS.md`](../DEVELOPMENT_READINESS.md).
3. [`../REQUIREMENTS.md`](../REQUIREMENTS.md), [`../AUDIT-SUMMARY.md`](../AUDIT-SUMMARY.md), and root [`TASKS.md`](../../../TASKS.md).
4. Dated audits, handoffs, worklogs, and historical task ledgers.

Never promote a dated observation into current behavior without rerunning its check.

## Active contracts

- Code map (machine-checked): [`../../../CODEMAP.md`](../../../CODEMAP.md)
- Root architecture, decisions, observability, release: [`../../../ARCHITECTURE.md`](../../../ARCHITECTURE.md), [`../../../DECISIONS.md`](../../../DECISIONS.md), [`../../../OBSERVABILITY.md`](../../../OBSERVABILITY.md), [`../../../RELEASE.md`](../../../RELEASE.md)
- Platform specs & architecture: [`../../PRD.md`](../../PRD.md), [`../../../PRD.md`](../../../PRD.md), [`../ARCHITECTURE.md`](../ARCHITECTURE.md)
- Deployment and production safety: [`../DEPLOY.md`](../DEPLOY.md)
- Security posture: [`../SECURITY.md`](../SECURITY.md)
- Data model & schema: [`../SCHEMA.md`](../SCHEMA.md), [`../DATA_MODEL.md`](../DATA_MODEL.md)
- Observability and operations: [`../OBSERVABILITY.md`](../OBSERVABILITY.md)
- Privacy and compliance engineering: [`../PRIVACY-COMPLIANCE.md`](../PRIVACY-COMPLIANCE.md)
- Money map & pricing: [`../FINANCE.md`](../FINANCE.md), [`../PRICING.md`](../PRICING.md), [`../../decisions/0023-mengantar-shipping-autolaris-payment.md`](../../decisions/0023-mengantar-shipping-autolaris-payment.md)
- Every route → file → data/actions → gate → tests: [`../PAGE_MAP.md`](../PAGE_MAP.md) (generated)
- Account & headless storefront specs: [`../TOKOPHI_ACCOUNT_SPEC.md`](../TOKOPHI_ACCOUNT_SPEC.md), [`../HEADLESS_STOREFRONT_SPEC.md`](../HEADLESS_STOREFRONT_SPEC.md)

## Historical evidence

The following files remain useful for incident detail and decision history, but do not own current work:

- [`NEXT.md`](./NEXT.md): long-form historical queue with duplicate identifiers and stale-state warnings — its open/closed marks were re-verified 2026-09-07 (N1, N28, N35, N40, N42 (wave 7), N44, N46, N47, N48, N59–N63 closed with pointers; N2, N16, N25, N29, N38, N39, N41, N56, N57, N58 still open).
- [`../BACKLOG.md`](../BACKLOG.md): historical priority ledger.
- [`../WORKLOG.md`](../WORKLOG.md): chronological implementation record.
- [`2026-09-03-resume-checklist.md`](./2026-09-03-resume-checklist.md): the owner's and engineering queues frozen before the 2026-09-03 restart.
- Dated files in this directory: session handoffs, audit waves, production measurements, and closed implementation contracts.

When a historical entry is still relevant, trace it to a current requirement and root task before changing code. Do not reopen or implement work solely because an old checkbox remains open.
