# Review follow-up — 2026-11-30 (REV-1130)

**Owner request:** "buat task lengkapnya yang bisa di eksekusi bertahap, kemudian jalankan task dan development bertahap".
**Source:** the whole-repo review recorded in `BUILD-LOG.md` [2026-11-30 10:55 UTC].
**Rule for every phase:** one branch per phase from fresh `origin/main`, explicit `git add <path>`, and test evidence in BUILD-LOG.
Commit, push, merge and deploy happen only on the owner's word. "Done" below means done on the branch, with the evidence written down.

| Phase | ID | What | Size | Gate to start |
|---|---|---|---|---|
| 1 | REV-1130-1 | Update Log to 2026-11-25 + this task file + doc drift | S | — |
| 2 | REV-1130-2 | Rescue UI-REVIEW-1116 (26 fixes, incl. a P0 money bug) onto `main` | M | — |
| 3 | REV-1130-3 | Worktree hygiene | XS | Phase 2 has a commit holding the stranded work |
| 4 | REV-1130-4 | Deploy-state + uptime cadence check | S | owner approves a read of production |
| 5 | REV-1130-5 | Open findings from UI-REVIEW-1116 (O-01…O-25), one PR per group | M each | Phase 2 merged |

---

## Phase 1 — REV-1130-1 · Update Log + doc drift

Branch `docs/update-log-2026-11` (worktree `tokophi-updatelog`).

- [x] 1a. `apps/super-admin/lib/data/dev-logs.ts`: add v1.9.5–v1.13.5. Every figure must come from BUILD-LOG or a merge body.
- [x] 1b. Doc drift found by the review:
  - `TASKS.md` `BACKUP-OWNER` → `[x]` steps 1–2 (BUILD-LOG 2026-11-16 07:20 UTC); step 3 (`BACKUP_HEARTBEAT_URL`) stays open as its own line.
  - `TASKS.md` `AFFILIATE-PW-RESET` / `AFFILIATE-V11` / `AFFILIATE-P2` / `AFFILIATE-UX`: "PR open" → merged PR numbers.
  - `CHANGELOG.md`: the four 2026-11-14 headings that say "PR pending, belum di-merge" → their PR numbers.
  - `TASKS.md` uptime line: the schedule asks for every 10 min, but GitHub ran it every ~5–9 h (measured 2026-11-25 → 11-30).
- **Done when:** super-admin vitest + `provider-label` + `no-conflict-markers` pass after `git add`, super-admin `tsc` exits 0, and `grep "PR pending" CHANGELOG.md` finds none of the 2026-11 entries.

## Phase 2 — REV-1130-2 · Rescue UI-REVIEW-1116

The stranded work: worktree `tokophi-ui-review`, branch `fix/seller-superadmin-review-1116` (base `d6db6598`), 49 uncommitted files.
Report: `specs/docs/tasks/2026-11-16-seller-superadmin-ui-review.md` in that worktree.

- [x] 2a. **Preserve first:** commit the stranded tree as-is on its own branch (`wip(snapshot)`, the 2026-11-15 cleanup pattern) and archive it with `git bundle` to `/data/backups/tokophi-worktrees/`. Nothing else may touch that worktree before this.
- [x] 2b. New branch `fix/ui-review-1116-port` from `origin/main`; `git merge` the snapshot branch (no rebase, no force).
- [x] 2c. Resolve the conflicts:
  - **Dashboard** (`app/(admin)/page.tsx`, `dashboard-client.tsx`, `lib/data/dashboard.ts`, `lib/data/orders.ts`): `main`'s #488 `getDashboardOrderCounts()` (Pesanan tab conditions) is the ONE source for the Antrian Kerja tiles. Keep UIR-03's `getOrderTotals()` only for what #488 does not cover: the "Status Pesanan · Seluruh pesanan" breakdown. Never two producers for one number.
  - `pengiriman-client.tsx`: keep #490's screen plus UIR-14 (dialogs keep their input on failure).
  - Docs (BUILD-LOG / STATUS / TASKS / PAGE_MAP): keep both sides; regenerate PAGE_MAP.
- [x] 2d. Verify:
  - `npm run test:db` on an `ai-testdb` clone.
  - `build:admin` + `build:super`.
  - `lint -w @tokophi/admin` 0 errors.
  - `verify-source-size`.
  - `rank-floors.test.ts` red against `main`'s `actions.ts`.
  - `product-numbers.test.ts` red with `Number()` put back.
- [x] 2e. Browser (production build, private DB clone, never the shared `tokophi`):
  - product price `150.000` saves Rp150.000;
  - PPN `11,5` is refused;
  - the Dashboard tiles equal the Pesanan tab counts;
  - the cancel confirm appears;
  - 0 console errors at 390 and 1440 px.
- **Done when:** all of 2d and 2e pass, BUILD-LOG has the evidence, and the PR is opened if the owner says so.
- **Status 2026-11-30:** 2a–2e done on worktree `tokophi-uirport`, branch `fix/ui-review-1116-port`, committed `5286f181`, PR #493 (open). Evidence: that branch's BUILD-LOG [2026-11-30 11:40 UTC] (test:db 275/2713; browser: price 150.000 → 150000, PPN 11,5 refused, Dashboard 41 = badge = SQL). Backup: `/data/backups/tokophi-worktrees/uir-1116-20261130.*`. Merged `851c3a2a`; DEPLOYED with #494 as `3b1ce65a` on 2026-11-30 07:53 UTC (owner: "rekomendasimu"). BUILD-LOG 07:56 UTC.

## Phase 3 — REV-1130-3 · Worktree hygiene

- [x] (2026-11-30: removed with plain `git worktree remove` + `git branch -d`, both refuse on unmerged/dirty) Remove worktrees `tokophi-kelola` and `tokophi-streamline`: both are clean and 0 commits ahead of `main`. Check first that no process has either one as its cwd.
- [x] (2026-11-30, after #493 merged: every stranded file outside the 12 conflict/artefact files compared byte-identical with `origin/main`, 0 differ; backup tar verified) Remove `tokophi-ui-review`, then `tokophi-uirport`; local branches `fix/seller-superadmin-review-1116` (0 own commits) and `fix/ui-review-1116-port` (merged) deleted.
- [ ] The 3 kept local branches (`feat/seller-release-h2`, `feat/autolaris-auto-confirm`, `fix/landing-review-r8`) and the 162 unmerged remote branches: **listed only**. Deleting a remote branch needs the owner's explicit command.

## Phase 4 — REV-1130-4 · Deploy state + uptime cadence

- [x] (2026-11-30: `7931fa27` = #490 on all seven web containers, healthy 13 days; #491/#492 are docs/workflow only, nothing to deploy) Confirm which image production runs. Is #490 (`7931fa27`) or `18c22d33` live? Read with `sudo docker ps` over `tokophi-new-ops`, the DEPLOY.md step-4 command.
- [ ] Uptime: GitHub's `*/10` schedule actually fires every 5–9 h. Options for the owner: (a) healthchecks.io / UptimeRobot pinging the public hosts, (b) a user-level cron on the workstation running `ops/tokophi-probe.sh`, (c) accept it. No change without the owner's pick.

## Phase 5 — REV-1130-5 · UI-REVIEW-1116 open findings

- [x] 2026-11-30: UI-UNIFY 1–4b and Next.js 16.4.6 also shipped in this pass (BUILD-LOG 12:47 UTC). Open next: O-02 (audit lines name the operator — the system-map refresh confirmed `replyTicketAdmin`, `setTicketStatus`, `syncCouriersFromKiriminaja` still log nothing), O-03, O-04, and UI-UNIFY phase 5 (needs owner decision D1).

- [x] O-01 (2026-11-30): PR #495, live `0f34f73c`. Next in this phase: O-02 (Super Admin audit lines name the operator), O-03 (customer totals derived from orders), O-04 (product save overwrites live stock).

O-01…O-25 from the 2026-11-16 report §B, grouped so each PR stays reviewable. The biggest is O-01: about 30 handlers let a thrown gate error replace the page. Sized and ordered after Phase 2 lands, because that report is the input.

---

## ⏸ CHECKPOINT — 2026-11-30 ~14:15 UTC (owner going offline: "checkpoint dulu mau off")

**Live on production:** `3fa63490` (O-02) verified — all seven web containers healthy, probe exit 0, disk 43 %.
**In flight when the session stopped:** Coolify deployment `vchwwyvtymrjoxkwclr2iqk7` for `main` `ecd956ed`
(#507 O-03 customer totals + O-04 stock compare-and-set). Coolify finishes it on its own.

**First thing next session (in order):**
1. `tokophi-coolify "/api/v1/deployments/vchwwyvtymrjoxkwclr2iqk7"` → expect `finished`. If `failed`: read its logs; production
   stays on `3fa63490` (fine), re-trigger only after checking disk < 60 %.
2. Verify per DEPLOY.md step 4: `ssh tokophi-new-ops 'sudo docker ps -a --format "{{.Names}} {{.Image}} {{.Status}}"'` → all on
   `…:ecd956ed…` `(healthy)`, `migrate`/`seed` Exited (0); `TOKOPHI_SSH_TARGET=tokophi-new-ops ops/tokophi-probe.sh` exit 0;
   the seven public hosts 200.
3. Record the two deploys (`urr9vnd7fw7x6dukhpbbupsd` → `3fa63490`, `vchwwyvtymrjoxkwclr2iqk7` → `ecd956ed`) in BUILD-LOG +
   STATUS banner via a docs PR (this branch: `docs/record-o02-o04-deploy`, worktree `../tokophi-rec0204`).
4. If disk ≥ 55 % before any further deploy: run the sanctioned cleanup with no `coolify-helper` running
   (`sudo env TOKOPHI_CLEANUP_AGGRESSIVE_PCT=55 /usr/local/bin/tokophi-docker-cleanup.sh`).

**Open work after that (priority order):**
- UI-UNIFY phase 5 (status colours onto the tone tokens + fix the stock `destructive` badge at 3.97:1) — **blocked on owner
  decision D1** (order-status tones). D2–D4 for phases 6–8.
- UI-REVIEW-1116 O-05…O-25 (report §B); O-09 Seller editors half (discount/halaman/blog/koleksi/PO/domain confirms).
- Dead code: `apps/super-admin/lib/session.ts` (no importers).
- Stored `customers.orders_count/total_spent_idr/segment` are seed-only and unread since O-03 — drop in a later migration.
- UPTIME-CADENCE (owner pick), BACKUP-OWNER step 3.
