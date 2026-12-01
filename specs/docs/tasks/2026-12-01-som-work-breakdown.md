# SOM work breakdown — PR-sized steps, in execution order (2026-12-01)

**Owner (2026-12-01):** "review, dan breakdown pekerjaan dalam md" — then build in stages. **Agent entry point (rules + step prompts): `2026-12-01-som-agent-handoff.md`.** This file splits the
tasks of `2026-12-01-seller-owned-money-plan.md` (SOM-0…SOM-10) into **PR-sized steps**. Each step is one branch,
one PR, merged and deployed serially (`AGENTS.md` → merges are serialised), and verified per `DEPLOY.md` step 4.
Specs: `specs/decisions/0023-…md` (ADR), `specs/docs/PAYMENT_PLUGIN_SPEC.md` (payments),
`2026-12-01-mengantar-only-readiness.md` (Mengantar evidence, owner rulings §9).

Legend: **Size** S < 1 day · M 1–3 days · L > 3 days. **Gate** = what must be true before the step starts.
**Proof** = what the PR must show (beyond `npm run test:db` green and lint/build clean, which every step needs).

## Status at 2026-12-01

| Step | State |
|---|---|
| SOM-0 docs (ADR 0023, plan, payment spec, readiness) | PR #509 open |
| C0 · MGO-1 production Partner origin field in Super Admin (migration `0127`) | PR #510 open — built & verified; owner fills production origin after deploy (Partner ID + Secret already saved) |
| A1 · SOM-1a manual bank transfer data + order API (migration `0128`) | PR #511 open — built & verified |
| A2 · SOM-1b Seller "Tandai lunas" + dashboard transfer queue | PR #512 open — built & verified |
| A3 · SOM-1c + SOM-2 storefront transfer checkout/thanks + Seller Rekening + Landing/Panduan copy | PR #513 open — built & verified |
| B1 · SOM-3 plugin payment hooks + ADR 0021 amendment | PR #514 open — built & verified |
| A4 · SOM-5 platform AutoLaris key removed from buyer order paths | PR #515 open — built & verified |
| A5 · SOM-6a ledger, Saldo, Pencairan, refund queue frozen read-only | PR #516 open — built & verified |
| C2 · Area bridge gap closure + deterministic live destination fallback | PR #517 open — built & verified (6,990/7,030 districts bridged; 0 unbridged historic destinations) |
| C3 · SOM-7a universal Mengantar signup + consent + dedicated email (migration `0129`) | PR #518 open — built & verified |
| C4 · SOM-7b estimated Mengantar partner share per booking + Super Admin bps rules (migration `0130`) | PR #519 open — built & verified |
| C5 · SOM-7c read-only Mengantar invoices/wallet sync + suspension/deactivation lifecycle | PR #520 open — built & verified |
| D1 · SOM-8 COD on Mengantar for every courier, SPX default ON (migration `0131`) | PR #521 open — built & verified |
| D2 + D3 · SOM-9 + SOM-10 full KiriminAja runtime removal + housekeeping (migration `0132`) | Stacked PR open (`feat/som-d2-remove-kiriminaja`) — built & verified |
| B2 · SOM-4 AutoLaris per-seller payment plugin | Vendor-gated on AutoLaris (1 account per seller + per-account callback auth, `PAYMENT_PLUGIN_SPEC.md` §5.3) |
| A6 · SOM-6b remove read-only `/saldo` & `/pencairan` history screens | Operational gate — wait until every historic balance is Rp0 and open rows are terminal |
| C1 · O2 second half (egress IP allow-list + production Partner origin) | Operational gate — owner fills origin after PR #510 deploy & confirms egress IP with Mengantar |

## Review findings that shape the order

1. **Nothing here needs an outside party before SOM-1 starts.** Bank transfer, the copy fixes and the platform-key
   removal are pure TokoΦ work. Production holds 0 successful buyer payments through AutoLaris, ledger Rp0, 0 payouts.
2. **Mengantar registration at signup is buildable today** (readiness §8): TokoΦ's own gates hold it, not a missing
   API. The real blockers are O2's second half (egress IP allow-list), the registration cap, and live proof.
3. **The order of risk:** money paths first behind switches, deletions last, each deletion with a guard that keeps
   it deleted. History tables are never dropped.
4. **One live KiriminAja order** (`diproses`, non-demo) must be shipped or closed before SOM-9.
5. **9,5 % of kelurahan have no Mengantar area id** — close this gap before any store depends on Mengantar alone.
6. **Migration numbers:** 0127 is taken by MGO-1 (#510). Every later migration re-checks `origin/main`'s journal.

## Wave A — payments leave the platform (no outside dependency)

### A1 · SOM-1a — bank transfer: data + order API · M
- Migration: `payments.transfer_destination jsonb` (nullable, comment, idempotent).
- `store_payment_methods` row `transfer` per store, default ENABLED only when the bank account is complete.
- `/api/public/order`: method `transfer` → `payments` row `status='menunggu'`, `provider='manual'`, snapshot of the
  account, no AutoLaris call, no payment-admin fee. Prepaid methods other than transfer stay as they are today.
- `pay/retry` refuses a transfer order with its usual 404.
- **Proof:** order-route tests (transfer accepted, fee 0, snapshot written, no gateway call); RLS test on the new
  column's table unchanged; `verify-migrations` ✓.

### A2 · SOM-1b — "Tandai lunas" (Seller) · M · after A1
- Order detail action, capability `orders:write`, confirm dialog (amount + account).
- One transaction: `payments` CAS `menunggu → berhasil` + `paid_at`, then `applyOrderStatusChange`; audit line.
- `releasePurchase` once (idempotent); the Kelola plugin's "prepaid only once paid" reads the same payment.
- Seller dashboard count "Menunggu konfirmasi transfer" → filtered order list.
- **Proof:** CAS test (double click = one transition); real browser: place transfer order → mark paid → SQL
  read-back (order, payment, one tracking release) → console clean.

### A3 · SOM-1c + SOM-2 — checkout + success page + every false promise · M · ships with or right after A2
- Checkout: "Transfer bank" option; success page shows bank, number, holder, exact amount (copy buttons), deadline,
  "kirim bukti ke penjual lewat WhatsApp".
- Copy: landing `Hero`, `Pricing`, `SiteFooter`, `FeatureIndex`, `FeeTable`, `pembayaran-pengiriman`; storefront
  `checkout/sukses` ("terverifikasi otomatis"); WhatsApp templates; Panduan pages.
- Pengaturan → Rekening card reworded ("Rekening untuk menerima transfer pembeli"); banner when empty.
- **Proof:** `npm run verify -w @tokophi/storefront`, `check:landing`; browser on `en-US` at 390 + 1440 px.

### A4 · SOM-5 — platform AutoLaris key off order paths · S · after A3 is live
- Remove the platform-key branch from `api/public/order`, `pay/retry`, `pay/callback` (order half),
  `cron/payment-advice`, `lib/actions/payments.ts`. Keep billing (`cron/billing`, `actions/billing.ts`,
  `subscription-invoice.ts`) and relabel Super Admin → "Pembayaran langganan TokoΦ".
- QRIS/VA disappear from checkout until the plugin (B2) exists — acceptable: 0 successful buyer payments so far.
- **Proof:** `codeOnly` guard red on a mutated copy that imports the platform-key resolver into an order path; one
  subscription invoice still pays on sandbox.

### A5 · SOM-6a — ledger, Saldo, Pencairan, refund queue read-only · M · after A4
- No new `ledger_entries`, payout requests or refund rows; screens show history only; nav entries move under
  "Riwayat".
- **Proof:** tests that `creditSaleForPayment` / `requestPayout` / refund writers are unreachable from order paths;
  `verify-ledger` still green on history.

### A6 · SOM-6b — remove the money screens · M · after every balance is Rp0 and every payout/refund is terminal
- Delete screens, actions, crons; keep tables; rewrite `FINANCE.md`, `rules/billing.md`, `rules/order-ledger.md`,
  AGENTS.md lines; regenerate maps.
- **Proof:** page map regenerated; RBAC census updated; `npm run test:db` green.

## Wave B — AutoLaris as a plugin (needs owner + AutoLaris answers)

### B1 · SOM-3 — plugin payment hook + ADR 0021 amendment · M
- Gate: owner approves the ADR 0021 amendment.
- `registry.ts`: `paymentMethods`, `startPayment`, `retryPayment`, `handleCallback`; dormant = zero effect;
  `startPayment` failure fails the METHOD, never the order.
- **Proof:** a no-op test plugin is called only for an activating store; position test like
  `order-hook-position.test.ts`.

### B2 · SOM-4 — AutoLaris plugin · L · after B1
- Gate: AutoLaris confirms one account per seller, a callback per account and its authentication (spec §5.3).
- Plugin folder, sealed key per store (owner-only capability), "Uji koneksi", channel toggles, per-store callback
  route with an opaque handle, status re-check with the store's key, no ledger, no TokoΦ fee.
- **Proof:** cross-store callback refused (red on a mutated copy); one sandbox payment per channel read back in SQL;
  broken key hides QRIS/VA.

## Wave C — Mengantar for every store

### C0 · MGO-1 — production Partner origin field · S · PR #510
After deploy: the owner fills the origin + production Partner credential (probed together).

### C1 · O2 second half — egress IP allow-list · owner + Mengantar
Owner sends the production server IP; we verify with one read-only partner call from production (owner-approved).

### C2 · Area bridge gap · M · can start now
- Re-run the Mengantar bridge; list unbridged districts that have ever received an order; hand-map those; decide
  the fallback for the rest (resolve through Mengantar address search at checkout, or block with a clear message).
- **Proof:** 0 unbridged districts among historic destinations; a test for the chosen fallback.

### C3 · SOM-7a — registration at signup · M · after C0 + C1
- Consent on the signup form; drop the "store must be on mengantar" and "approved first" gates per the owner's model
  (keep approval if the owner wants it — ask in the PR).
- Separate "email akun Mengantar"; an email already registered on Mengantar → plain sentence asking for a different
  email (readiness §9.1); no paste-a-key path for new stores.
- **Proof:** idempotent retry test; conflict path test; one real registration on production (owner-approved).

### C4 · SOM-7b — partner share recorded per booking · M · after C3
- Pure split function (base below the points, sequential extra, rounding up, negative alerted) + table test;
  `shipment_bookings` columns: normal, seller price, Mengantar charge, platform share; Super Admin config in basis
  points with effective date; labelled "estimasi" until Mengantar confirms in writing.
- **Proof:** function table test; migration verified; one real booking's numbers read back.

### C5 · SOM-7c — seller sync + lifecycle · M · after C3
- Read-only sync of balance, invoices, COD payout status into the Seller dashboard (no withdraw action).
- Store suspended/closed → no new Mengantar calls, in-transit tracking continues; seller disabled by Mengantar →
  that store's Mengantar checkout paused, shown to Super Admin and seller (readiness §9.3).
- **Proof:** lifecycle tests per state; browser check of the sync card.

### C6 · Move stores · ops · after C3–C5
Signup codes and Super Admin move existing stores to Mengantar one by one; each move verified with one real booking
+ cancel on the first store.

## Wave D — COD on Mengantar, then KiriminAja out

### D1 · SOM-8 — COD on Mengantar, every courier, SPX on by default · M · after C6
- Gate: one SPX + one SPX-COD booking through Mengantar on production, owner-approved, delivered, cash seen in the
  seller's Mengantar wallet.
- Per-store per-courier COD switch (SPX on for new stores); `unsupported_cod` always wins; kill-switch + cap kept;
  three COD locks lifted behind a flag; `cod.ts` stays the one answer; AGENTS.md "COD NEVER via Mengantar" rewritten.
- **Proof:** COD quote/book/track per enabled courier; a courier left off is never offered.

### D2 · SOM-9 — KiriminAja removed · L · after D1 + every store on Mengantar ≥ 14 days + the one live order closed
- Remove per plan §7.1, rewrite per §7.2, keep per §7.3; default provider → `mengantar`.
- **Proof:** guard against any runtime import of `@tokophi/lib/kiriminaja` (area data excepted), red on a mutated
  copy; storefront verify suite; one real checkout end to end on production.

### D3 · SOM-10 — housekeeping · S · with every step above
STATUS, CODE_MAP, SYSTEM_MAP, PAGE_MAP, CHANGELOG, Panduan, AGENTS.md one-liners in the same PR as the code.

## Owner decisions still open

| # | Decision | Recommended |
|---|---|---|
| 1 | COD in the gap before D1 (KiriminAja COD sends the cash to TokoΦ) | new stores without COD; existing stores keep it until D1 |
| 2 | Keep "TokoΦ approves the store before Mengantar registration" in C3? | keep (Mengantar holds the partner responsible for the accounts it opens) |
| 3 | ADR 0021 amendment for payment plugins (B1) | approve |
| 4 | Accept ADR 0023 (now Proposed) | accept after #509 is reviewed |

## Outside parties

| Who | What | Unblocks |
|---|---|---|
| Mengantar | egress IP allow-list; registration cap; written partner terms (lite/cargo, extra additive vs sequential, rebate mechanism, per-seller setting); COD fee + payout schedule; partner deactivation (readiness §7) | C1, C3, C4, D1 |
| AutoLaris | one account per seller; callback per account + its authentication; settlement to the seller's bank | B2 |
| Counsel | payment-licence reading; commission vs resale for the partner share | public launch |
