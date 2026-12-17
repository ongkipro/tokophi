# Observability Contract — tokophi

Updated: 2026-12-18
Status: REQUIRED

Probe format:

```text
Probe: <name>|<url>|<expected-status>|<contains-or-TBD>|<max-latency-ms>
```

The expected status may be an exact code (`200`) or an inclusive range (`200-299`). Every configured probe is mandatory. Use stable, non-secret public endpoints only; private-network probes require an explicit local-test override.

> `app.` and `rich.` answer **307** (middleware → `/login`) and `affiliate.` answers **302** (middleware → `/masuk`) when unauthenticated — redirects are not followed and that redirect *is* healthy evidence (`specs/docs/DEPLOY.md`). `account.tokophi.com` is intentionally dormant (`503` on pages until `BUYER-ACCOUNT-ENABLE`; `/healthz` returns `200`). `ongkir-search` proves Postgres is alive (`resolveArea()` → ILIKE over `kiriminaja_areas`); `ongkir-rates` proves the demo store's Mengantar integration and partner API work end to end.

Probe: landing|https://tokophi.com/|200|TBD|2000
Probe: admin|https://app.tokophi.com/|307|TBD|2000
Probe: super-admin|https://rich.tokophi.com/|307|TBD|2000
Probe: storefront-demo|https://toko.tokophi.com/|200|TBD|2000
Probe: docs|https://panduan.tokophi.com/|200|TBD|2000
Probe: affiliate-health|https://affiliate.tokophi.com/healthz|200|TBD|2000
Probe: account-health|https://account.tokophi.com/healthz|200|TBD|2000

Two checks that decide whether the shop can SELL are POSTs and run via `ops/tokophi-probe.sh`:

- `ongkir-search` (`db_ongkir`) — `POST https://app.tokophi.com/api/public/ongkir` body `{"op":"search","q":"Semarang"}` → `200` containing area rows (proves Postgres).
- `ongkir-rates` (`ongkir_rates`) — `POST …/api/public/ongkir` body `{"op":"rates","storeSlug":"batiknusantara","destinationId":<first id>,"items":[{"handle":<first product on /produk>,"qty":1}]}` → `ok:true` with at least one rate (`"cost":`). Read-only: proves the demo store's Mengantar account is connected and the Partner API responds. ⚠️ Watches the DEMO store only; individual merchants whose Mengantar accounts await consent are not tested by this probe.

## Signal layers (verified against source)

| Layer | Thing | Where it runs | What it catches |
|---|---|---|---|
| L1 | `ops/tokophi-watchdog.sh` — `docker start` for the 7 app containers left in `created`/`exited`; writes heartbeat `/var/run/tokophi-watchdog.last` | **on the VPS**, cron every minute | Coolify built container without starting it |
| L1b | `ops/tokophi-docker-cleanup.sh` — Docker disk broom (aggressive cleanup at ≥ 65 %) | on the VPS, hourly | build cache / old images filling disk → Postgres crash-loop |
| L2 (CI) | `.github/workflows/uptime.yml` — runs `ops/tokophi-probe.sh` with `TOKOPHI_PROBE_SKIP_SSH=1`, retrying once after 60 s before failing | **GitHub Actions**, every 10 min (`*/10 * * * *`) | public surface outage (502/503/522/302 loop), DB down, broken Mengantar demo quote |
| L2 (full) | **`ops/tokophi-probe.sh`** — 5 public hosts + `ongkir-search` + `ongkir-rates` + SSH disk %/free GB + L1 heartbeat age | **off-box workstation** (`TOKOPHI_SSH_TARGET=tokophi-new-ops`) | everything above plus disk ≥ 65 % / < 25 GB free & dead L1 watchdog |
| T-11 | `ops/check-deploy-currency.sh` — Coolify `application_deployment_queues` vs running container image SHA | on the VPS | wedged deploy queue serving old code behind green HTTP 200 |
| env | `GET /api/health/env` (`apps/admin/app/api/health/env/route.ts`) — env presence check (never values), gated by `x-cron-secret` | post-deploy verification | env var saved in Coolify missing from container |
| cron | `cron_runs` (`0091`) — upserted self-report for all 7 cron sidecars (`billing`, `tracking`, `tracking-events`, `plugins`, `order-expiry`, `payment-advice`, `domains`), rendered in Super Admin → Analitik → Sistem | in-app | silent or overdue cron workers |
| cron-advice / plugins | `cron-payment-advice` (observe-only `alAdvice` over platform subscription invoices) & `cron-plugins` (AutoLaris BYOK `00/PAID` checks + Kelola sync) | in-app | subscription callback drift & BYOK prepaid reconciliation |
| suite | `npm run verify -w @tokophi/storefront` — builds, starts storefront, runs all 8 registered `check-*.mjs` | dev / CI | perf, pixel deferral, srcset, width & H1 floor regressions |
| data | `npm run verify-rls -w @tokophi/db` · `npm run verify-rls-app -w @tokophi/db` · `npm run verify-ledger -w @tokophi/db` | dev / CI | tenant isolation gaps; dangling ledger rows |
| backup | `backup` (6-hourly `pg_dump`, keep 14 d) & `backup-offsite` (hourly rclone → Cloudflare R2, 30 d retention) healthchecks | on the VPS | stalled dumps or broken R2 offsite uploads |

⚠️ **`verify-ledger` is NOT read-only**: `refusesDanglingInsert` opens a write transaction that inserts a probe store + dangling row to prove the FK trigger fires, then always rolls back.

## Remaining operational gaps (2026-12-18)

1. **Instant paging & SSH-side checks (`Task 8.1`):** `.github/workflows/uptime.yml` closes the silent-outage gap for public HTTP + DB + demo rates (alerting via GitHub Actions email after 2 failures), but skips SSH (`TOKOPHI_PROBE_SKIP_SSH=1`) due to the `/32` SSH firewall. `ops/tokophi-probe.sh::notify()` still outputs to stdout without a Telegram/SMTP instant pager, and off-box disk/L1-heartbeat checks run manually from the owner workstation.
2. **Hosting billing guard (`Task 8.2`):** Vultr auto-top-up / automated low-balance alerting to the owner's channel remains an owner-console action.

## Runbook & probe rules

- Recovery runbook, deploy verification, and VPS troubleshooting: [`specs/docs/DEPLOY.md`](specs/docs/DEPLOY.md) and [`specs/docs/SLA-DRP.md`](specs/docs/SLA-DRP.md).
- Keep credentials, SSH keys, raw IPs, and query tokens out of this file; `api/health/env` intentionally requires `x-cron-secret` and is not listed as a public `Probe:` above.
