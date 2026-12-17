# TokoΦ

> **Status:** in active development, live in production | **Repo:** public (`ongkipro/tokophi`; private ops/audits in `ongkipro/tokophi-internal`)
> **Stack:** npm-workspaces monorepo — Next.js 16 (Seller + Super Admin) + Astro 7 SSR (Storefront, Account, Affiliate) + Astro 7 static (Landing, Panduan docs) over PostgreSQL 16 / Drizzle, self-hosted Coolify deployment

## Overview

Shopify-style commerce SaaS for Indonesia: Bahasa Indonesia UI, IDR, WhatsApp order/cart workflows, per-store Mengantar shipping & COD, direct bank transfer, opt-in BYOK payment plugins, and first-party store affiliate + buyer order hubs. One PostgreSQL database serves seven surfaces under **Seller-Owned Money (`ADR 0023`)** — buyer payments settle directly to merchants rather than through a platform custodian ledger, while TokoΦ earns platform subscriptions and a Mengantar partner share. Provider brands stay hidden from shoppers (`ADR 0004`).

## Quick Links

Every document below is authoritative for its own subject. The authority map naming one owner per concern is [`specs/README.md`](specs/README.md).

- 🧭 [Code map](./CODEMAP.md) — machine-checked repository index (`codemap --find <terms>`)
- 📋 [PRD](./PRD.md) — entrypoint → product requirements in [`specs/PRD.md`](specs/PRD.md) & feature specs
- ✅ [Tasks](./TASKS.md) — **the single active execution queue** (`docs/archive/` holds completed history)
- 📊 [Status](./STATUS.md) — delivery state machine, current release, blockers → subsystem table in [`specs/docs/STATUS.md`](specs/docs/STATUS.md)
- 🏗️ [Architecture](./ARCHITECTURE.md) — as-built topology & boundaries → design in [`specs/docs/ARCHITECTURE.md`](specs/docs/ARCHITECTURE.md) & [`specs/docs/SYSTEM_MAP.md`](specs/docs/SYSTEM_MAP.md)
- 📝 [Decisions](./DECISIONS.md) — ADR index (`0001`–`0023`) + owner rulings (`DEC-001`–`DEC-014`) → [`specs/decisions/`](specs/decisions/)
- 🚀 [Release](./RELEASE.md) — release manifest currently live in production (`760e64a6`), base, risk & rollback
- 📡 [Observability](./OBSERVABILITY.md) — post-deploy probes, uptime workflow & runtime signals
- 📜 [Build log](./BUILD-LOG.md) — durable execution log, one entry per pass with verification evidence
- 🤖 [Agents](./AGENTS.md) — working agreement every AI CLI & collaborator reads first (`CLAUDE.md` → symlink)
- 🗺️ [Page map](specs/docs/PAGE_MAP.md) — generated route index across surfaces (`node scripts/gen-page-map.mjs`)
- 💰 [Finance](specs/docs/FINANCE.md) · 🔐 [Security](specs/docs/SECURITY.md) · 🚢 [Deploy](specs/docs/DEPLOY.md) · 🗄️ [Schema](specs/docs/SCHEMA.md)

## Quickstart

```bash
git clone https://github.com/ongkipro/tokophi.git && cd tokophi
npm ci                                  # exact lockfile, all workspaces (use --include=dev if npm omit=dev is set)
docker compose up -d db                 # PostgreSQL 16 @ localhost:5433
cp .env.example .env                    # DATABASE_URL etc. — see AGENTS.md "Database"
npm run dev:admin                       # Seller       → http://localhost:3000
npm run dev:super                       # Super Admin  → http://localhost:3001
npm run dev -w @tokophi/storefront      # Storefront   → http://localhost:4327
npm run dev -w @tokophi/landing         # Landing      → http://localhost:4328
npm run dev -w @tokophi/docs            # Panduan      → http://localhost:4339
npm test                                # offline Vitest + Astro checks (DB suites require _test DB)
npm run test:release                    # full DB-coupled + RLS + storefront verification
```

⚠️ **Database safety:** On the shared local workstation, the local `tokophi` DB is a **1:1 copy of production** synced with `tokophi-sync-prod` — **never run `npm run seed`, `SEED_FORCE=1`, or `npm run reset` against it**, and never apply unmerged migrations to it. Only run `npm run migrate` / `npm run seed` against an empty fresh DB or an isolated branch database. Read **"MULTIPLE AGENTS SHARE THIS WORKTREE"** in `AGENTS.md` first.

## Key Features

- **Seller (`app.tokophi.com`)** — products/variants, inventory & POs, orders with per-store Mengantar booking/labels/tracking, Diskon/vouchers/flash sales/free shipping, customers & WhatsApp abandoned-cart recovery, Store Builder (`/tema`), Blog/Halaman/Landing HTML, live order analytics (`0135`), Toko Online → Plugin (`kelola` CRM, `autolaris` BYOK payment gateway), RBAC team roles & 2FA, subscription invoices.
- **Storefront (`<slug>.tokophi.id`)** — one Astro SSR container serving every store by `Host` (custom domains via Cloudflare for SaaS), guest checkout, live Mengantar shipping rates, multi-condition COD gate, direct Transfer Bank & BYOK payment plugins, deferred pixels + CAPI.
- **Super Admin (`rich.tokophi.com`)** — rank-gated platform control plane (`support < admin < owner`), store lifecycle & suspension, single-plan billing/invoices & PPN toggle, Pengiriman (`Kurir & COD`, `Akun toko` KYC/verification, `Perlu tindakan`, `Bagi hasil`), Affiliate oversight, one-time audited impersonation, `/log-sistem`, `/update-log`, cron liveness.
- **Landing (`tokophi.com`) & Panduan (`panduan.tokophi.com`)** — DB-free static marketing site and 53-page Indonesian Seller help center.
- **Affiliate (`affiliate.tokophi.com`) & Akun TokoΦ (`account.tokophi.com`)** — dedicated affiliate portal with Cloudflare Email Sending reset (`ADR 0022`), plus buyer order hub (`ADR 0016`, deployed dormant at 503 until enabled).
- **Platform invariants** — RLS via `withTenant()` under `tokophi_app` + `tokophi_platform` (`npm run verify-rls -w @tokophi/db`), frozen historical ledger (`SOM-6a`), AST-based source guards (`test/source-code.ts`), OpenAPI/authority/traceability/codemap checks.

## Environment

- **Production:** seven surfaces (`tokophi.com`, `app.`, `rich.`, `<slug>.tokophi.id`, `panduan.`, `affiliate.`, dormant `account.`) on a self-hosted Vultr host via Cloudflare — see `specs/docs/DEPLOY.md`
- **CI:** builds all seven surfaces (6 apps in CI matrix + `@tokophi/storefront` via `verify`) and runs DB/RLS/lint/tsc gates (`.github/workflows/ci.yml`)
- **Local:** `:3000` Seller · `:3001` Super Admin · `:4327` Storefront (`<slug>.127.0.0.1.sslip.io:4327`) · `:4328` Landing · `:4329` Account · `:4330` Affiliate · `:4339` Panduan
