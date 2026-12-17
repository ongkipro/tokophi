# Checkpoint — 2026-12-13 (Main Session)

Pause point for whoever resumes. Facts below were checked at the time of writing; **re-verify before acting**
(`ops/tokophi-probe.sh`, `gh pr list`, `tokophi-sync-prod`). Detail per item is in `BUILD-LOG.md`.

## Production

- **Live: `760e64a6`** (PR #572), rollback image `31aced73`; **100 tables · 138 migrations `0000`–`0137`**; probe exit 0.
- Safety dump on the VPS: `/tmp/pre-mgrev-20261213T142827Z.dump` (1021 entries).
- GitHub Actions works again (billing fixed 2026-12-13); PRs #566 and #568 were deployed on **local CI** while it was blocked
  (recorded in BUILD-LOG).
- Firewall: SSH allowed only from rule #15 `<owner-home-ip>/32` (see `~/.config/ai-local/tokophi-access.md`; home IP changed 2026-12-10). Vultr API access control also needs
  the current IP — the owner whitelists it.

## Shipped since 2026-12-08 (newest first)

| PR | What |
|---|---|
| #572 | Mengantar partner webhook hardened (streamed 16 KB cap, secret from the 60 s provider cache, KYC read cached); `SYSTEM_MAP.md` refreshed to the Mengantar-only / frozen-ledger system; `FLOWS.md` §5 live diagram; `SECURITY.md` webhook boundary |
| #570 | **Mengantar partner API 2.2** — `/api/public/mengantar/webhook` (dormant until a Webhook Secret is stored), migration 0137, Super Admin "Webhook partner" card, seller KYC / email / phone in Pengiriman → Akun toko |
| #568 | Seller + Super Admin route loading skeletons |
| #566 | COD-FIN-1206 D7 (Analitik caption) + D8 (topbar balance via `getBalance()`) |
| #563 | Seller product titles one line; storefront PDP + feeds show every uploaded photo |
| #559 / #556 | VOLUM-UI-1208 admin size contract (+ Gemini Neon xhigh review fixes); product title ≤ 70 / short description ≤ 180 |

Data changes (production, not code): **15 stores that never paid suspended** 2026-12-10 (one active custom-domain tenant and the demo
excluded; reason shown to the owner; lift = "Aktifkan" per store); demo store `batiknusantara` refreshed (24 products,
75 Gemini photos, profile, 30 days of dummy orders via `seed:recent`); demo TikTok pixel (dummy id) disabled.

## Waiting on the owner

1. **Mengantar partner webhook** — send `https://app.tokophi.com/api/public/mengantar/webhook` to the Mengantar contact
   (production), store the Webhook Secret in Super Admin → Pengiriman → Kurir & COD → "Webhook partner", ask for a test
   delivery; the card then shows "Terakhir diterima … test delivery". Until then the route answers 404 and polling carries
   tracking.
2. Mengantar **sandbox** partner credentials — unblock COD-FIN-1206 **D2** (existing COD orders vs a later policy change) and
   **D3** (`COD_AMOUNT` on the checkout quote).
3. PAY-QRIS-EXPIRY — one approved production probe of the QRIS window.
4. SUPPORT-EMAIL-1208, DMARC raise (late December), store directory for affiliates, BUYER-ACCOUNT-ENABLE, Cloudflare AI bots.
5. 9 stores still `awaiting_consent` for their Mengantar account (owner consent in Pengaturan → Pengiriman); 7 had no account.

## Local (owner workstation `rich`)

- Worktree `~/Projects/.worktrees/tokophi/dev-main` (detached on `main`) runs the dev servers against the local `tokophi`
  DB (a production copy, synced 2026-12-09 + the demo refresh): Seller `:3000`, Super Admin `:3001`, storefront `:4327`
  (`STORE_SLUG=batiknusantara`), reachable on the tailnet at `http://<tailnet-ip>:<port>`. Its two `next.config.ts` files
  carry an uncommitted `allowedDevOrigins` line for the tailnet (local only — it trips `env-census.test.ts` there, by
  design). PIDs and logs in `/tmp/dev-main/`. The local DB is still at **137** migrations: run `tokophi-sync-prod` (stop the
  dev servers first) to pick up 0137.
- Generated demo assets: `/data/tmp/demo-1209/` (catalog.json, 72 product photos, editorial images, apply scripts).
- `dev-freeze` snapshot of the repo (all refs, every worktree's uncommitted work): `/data/backups/dev-freeze/tokophi-20261214-0056/`
  (local only, 0700 — it may contain `.env` files).
- Local DB backup before the demo refresh: `/data/backups/tokophi-local/pre-demo1209-20261209-172004.dump`.

## Suggested next

- After the owner registers the webhook: confirm the test delivery on the card, then watch one real update in the admin
  container log (`[mengantar/webhook] … matched=true`).
- SA-PAGES (Super Admin Pengumuman / Kesehatan) — the owner picks one first.
