# ADR 0023 — Seller-owned money: each store brings its own AutoLaris and Mengantar account; TokoΦ earns subscription + a Mengantar partner share and holds no seller funds

**Status:** Accepted (2026-12-18 — owner confirmed; `SOM-1..10` live in production; open partner-share payout mechanics in §3 remain tracked) · **Date:** 2026-12-01 · **Decided by:** the owner, 2026-12-01. **Task:** `SHIP-MENGANTAR-ONLY` (`specs/docs/TASKS.md`).

> **Update 2026-12-18:** Phases 1–4 shipped in production (`SOM-1..10`, migrations `0128`–`0133`, `0135`, `0137`): direct `transfer` default, `AutoLaris` BYOK plugin (`/plugin`), platform AutoLaris restricted to subscriptions (`SOM-5`), frozen read-only ledger/payouts/refunds (`SOM-6a`), per-store Mengantar accounts + partner share schema (`SOM-7`), Mengantar COD (`SOM-8`, `0131`), and KiriminAja runtime removal (`SOM-9`, `0132`/`0133`). Partner webhook secret (`0137`), sandbox partner creds (`D2`/`D3`), 9 `awaiting_consent` stores, live SPX/COD proofs, and Mengantar partner-share rebate settlement confirmation remain open operational items.
**Amends:** ADR 0021 (a payment-method hook for the AutoLaris plugin), ADR 0004 (merchants no longer receive platform-owned payment/shipping — they bring their own
accounts), ADR 0015 (the Seller ledger stops being the store's money book for BYOK stores), ADR 0018 (the partner
model becomes the only shipping model, with a platform share), ADR 0019 (the default provider changes in phase 4).
**Supersedes:** none yet — each amended ADR stays in force for a store until that store crosses the phase below.
**Number confirmed** only when merged (no other branch or PR used 0023 on 2026-12-01).

## 1. Context

Owner direction, 2026-12-01, in order:
1. "Mengantar untuk pengiriman, AutoLaris untuk pembayaran."
2. "Kita pengen lepas … semua kebutuhan ada di tangan seller, kita cuman penyedia layanan ecom. Config Mengantar
   maupun AutoLaris bergantung ke masing-masing individu, jadi secara keuangan kita tidak pegang."
3. "Masing-masing seller daftar AutoLaris, dapat API, dimasukkan ke pengaturan Seller — seperti yang kita gunakan
   untuk langganan."
4. "Model bisnisnya kita ambil dari cashback ekspedisi: Mengantar API partner, nanti kita bagi komisi ke seller."

Today TokoΦ is the opposite (ADR 0004, `FINANCE.md` §0): ONE platform AutoLaris key collects every shopper's
payment (`packages/lib/src/provider-config.ts`, Super Admin → Pembayaran, env fallback `AUTOLARIS_API_KEY`); the
platform adds and keeps its own payment-admin fee (`FINANCE.md` §3); sale proceeds land in the platform's account
and are owed to the seller through `ledger_entries` → `/saldo` → `payouts` settled by hand in Super Admin
`/pencairan`; refunds are queued there too; COD runs through KiriminAja with the cash remitted to the platform.

**Why change now.** Holding and forwarding other people's sale proceeds is the activity Bank Indonesia licenses as a
payment-system service (PBI 22/23/PBI/2020 and its implementing rules); TokoΦ has no such licence. Production
holds almost nothing yet (2026-12-01: 4 non-demo orders, ledger balance Rp0, 0 payouts), so the move is cheap
now and expensive later. This is a business-risk reading, not legal advice — counsel confirms before launch.

**What already exists.** Mengantar per-store seller accounts with encrypted per-store keys (ADR 0018,
`packages/db/src/mengantar-account.ts`, live for the demo store); Mengantar orders already pass shipping through
to the seller with no platform debit (`FINANCE.md` §2a); AutoLaris is already payment-only
(`packages/lib/src/autolaris.ts`); field encryption at rest (`packages/lib/src/crypto.ts`).

**External blockers.** Mengantar production Partner origin + egress allow-list (**O2**,
`MENGANTAR_ORIGINS.production.partner = null`); written partner terms and how the platform share is paid (below).

**Decision drivers:** the platform never holds or forwards a seller's money; no live store loses checkout during
the move; every phase reversible per store; money paths change only after a measured transaction; revenue does not
depend on an unconfirmed number being shown as fact.
**Non-goals:** a payment licence; a neutral (non-KiriminAja) area table; changing the subscription (TokoΦ's own
AutoLaris account keeps billing invoices, ADR 0020); brand-neutral shopper labels (ADR 0004 addendum) stay.

## 2. Considered options

- **A — Seller-owned money (chosen).** Each store pastes its own AutoLaris key and has its own Mengantar seller
  account; payments settle to the seller directly; TokoΦ earns the subscription plus a Mengantar partner share.
  Good: TokoΦ never holds seller funds; ledger, payouts and the refund queue become unnecessary; each store's
  risk is its own. Bad: onboarding gets two provider sign-ups; TokoΦ loses the payment-admin fee; the
  Mengantar share is unconfirmed.
- **B — Keep platform-managed money (ADR 0004 as is) and pursue a licence.** Good: zero-setup sellers; fee income.
  Bad: TokoΦ operates a regulated activity unlicensed until a licence lands; the ledger/payout/refund machinery and
  its float risk grow with every store.
- **C — Platform-managed now, switch later.** Good: no work today. Bad: every month adds real seller balances that
  must be paid out and migrated; the switch only gets harder.

## 3. Decision

Option A, in gated phases; each phase is its own PR(s) and is verified per `DEPLOY.md` step 4 plus one real
transaction read back in SQL.

| Phase | What changes | Gate to start | Rollback |
|---|---|---|---|
| **0 — Record** (now) | This ADR; readiness survey; doc drift fixed. No code. | — | n/a |
| **1 — Payments leave the platform** | (a) **Manual transfer to the seller's own bank account** becomes the default prepaid method: the seller enters their account in Pengaturan → Pembayaran and marks an order paid (`payments.method = 'transfer'`, an enum value that exists and is unused); no gateway, no platform fee. (b) **AutoLaris becomes a first-party plugin** (ADR 0021, owner 2026-12-01: "boleh autolaris jadi plugin"): a store that activates it pastes its OWN AutoLaris key (sealed per store); checkout, Bayar ulang and the pay callback resolve the key by the order's store and the callback re-checks status with that key. (c) The platform AutoLaris key stays for **TokoΦ's own subscription invoices only** (cron billing, ADR 0020) and is never used on an order path again. (d) No TokoΦ payment-admin fee, no ledger credit, no payout, no platform refund queue for any new order — the seller refunds in their own bank or AutoLaris. | Owner accepts this ADR; ADR 0021 amended for a payment hook (it allows only `runOrderCreated` + cron and forbids checkout changes today); AutoLaris confirms one account per seller and a callback per account. | Plugin off → manual transfer only; the platform key is not restored for orders. |
| **2 — Mengantar per store, with the partner share** | Every store gets a **new** Mengantar seller account registered through the Partner API when it signs up on TokoΦ (owner 2026-12-01: auto-sync, a new Mengantar account is mandatory — an existing account is not attached, so the partner terms reach every store; ADR 0018's paste-your-own-key option is not offered to new stores). Prepaid shipping on Mengantar. Platform share per `rules/` below, shown to the seller as their price and to Super Admin as an **estimate** until confirmed. | **O2** answered; the first real non-COD booking + cancel measured on production; Mengantar's written answer on the partner terms. | Move the store back to KiriminAja in Super Admin; booked orders keep their provider stamp. |
| **3 — COD on Mengantar, every courier** | Owner ruling 2026-12-01: COD only through Mengantar, all couriers; a new store starts with **SPX on**, the seller switches the others on per courier. Cash lands in the **seller's Mengantar wallet**, never TokoΦ's. Mengantar's per-quote `unsupported_cod` still wins; the platform kill-switch and cap stay; `cod.ts` stays the one answer. The three COD locks lifted behind a flag; KiriminAja COD ends. | One SPX booking and one SPX-COD booking through Mengantar on production (owner-approved, real money) delivered and the cash seen in the seller's wallet. | Flag off. |
| **4 — Retire platform money and KiriminAja** | No store on the platform AutoLaris key; ledger/`/saldo`/`/pencairan`/refund queue read-only for history, then removed; KiriminAja quoting/booking/tracking/webhook removed; `stores.shipping_provider` default → `mengantar`; **keep** `kiriminaja_areas` + `kelurahan` as reference data. | Every active store on BYOK + Mengantar ≥ 14 days; every ledger balance paid out to Rp0; no KiriminAja order in transit. | Revert PR (code stays in git history). |

**Platform share (owner rule 2026-12-01, numbers device-local).** TokoΦ keeps 10 percentage points of the
**base** Mengantar partner discount; the seller gets the rest of the base plus the whole **extra**, applied
sequentially: seller price = normal × (1 − seller base) × (1 − extra). The platform share is derived per booking
as **seller price − Mengantar's actual charge** — Mengantar's public estimate applies the extra additively
(measured twice on 2026-12-01), so a formula for Mengantar's side would be wrong. When a service's base is below
10 points, TokoΦ takes `min(10 points, base)` and the seller never pays above normal. Integer basis points; the
seller price rounds up. A negative share is recorded and alerted, never clamped silently. Shipping tariff only, not
COD fee or insurance. Shares are Super Admin configuration (basis points, effective date, source, audit), never a
constant. The per-courier partner percentages are commercial terms and are **not** in this repository. Lite/cargo service rates are unknown until the partner dashboard is read.

**Open question that decides phase 2's mechanics:** how the platform share reaches TokoΦ — a periodic partner
rebate, or the seller account carrying a lower discount while the seller is shown the higher price. The first keeps
TokoΦ out of the money path; the second means TokoΦ's price to the seller is a resale price and needs counsel.
The owner has already asked Mengantar for the API side (signup auto-sync, per-seller share). Review 2026-12-01 (readiness §8): registration at signup is buildable today with the existing Partner API (TokoΦ's own gates hold it); the per-seller share is not a Partner API feature and needs Mengantar's answer. Remaining questions in writing: `specs/docs/tasks/2026-12-01-mengantar-only-readiness.md` §7.

**COD before phase 3 (open):** KiriminAja COD remits the cash to TokoΦ, which contradicts the goal. Recommended: new stores start without COD; existing stores keep KiriminAja COD until phase 3, then it ends.

Affected: `packages/lib/src/{provider-config,autolaris,mengantar,kiriminaja}.ts`, `apps/admin/lib/{shipping-quote,
cod,mengantar-shipping,ledger-credit,payout}.ts`, `api/public/{order,pay/retry,pay/callback}`, Seller
`/pengaturan` (Pembayaran), `/saldo`, Super Admin `/pembayaran`, `/pencairan`, `/pengiriman`; `FINANCE.md`,
`rules/{billing,shipping-cod,public-api,order-ledger}.md`.

## 4. Consequences

- **Positive:** TokoΦ stops holding seller funds; the payout/refund/ledger surface and its float risk go away;
  each seller sees their own settlement in their own AutoLaris and Mengantar dashboards; a store's provider
  problem stays that store's.
- **Negative:** onboarding needs two provider sign-ups (mitigated: Mengantar via Partner API registration);
  TokoΦ loses the payment-admin fee (`FINANCE.md` §3); the Mengantar share is unconfirmed and may be smaller
  than planned; two payment modes and two shipping providers coexist during the transition; the seller must
  handle refunds themselves.
- **Neutral:** the subscription keeps TokoΦ's own AutoLaris account; the AGENTS.md lines "COD NEVER via
  Mengantar" and "Payment channels are a PLATFORM decision" stay true until phases 3 and 1 land and are rewritten
  in those PRs.

## 5. Confirmation

- Phase 0: `DECISIONS.md` row; docs guards (`npx vitest run test`).
- Phase 1: a guard that no order path reads the platform AutoLaris key (subscription billing excepted); a test
  that every plugin AutoLaris call resolves the key from the order's store; a callback test that a payment confirmed with store A's key cannot settle an
  order of store B; a ledger test that a BYOK store's paid order writes no `ledger_entries` row.
- Phase 2: a pure split function with a table test (base below the points, extra, rounding, negative share);
  `shipment_bookings` stores normal, seller price, Mengantar charge and platform share per booking.
- Phase 4: a guard that no runtime code imports `@tokophi/lib/kiriminaja` (area data excepted) and that no
  order path reads the platform AutoLaris key.

## 6. More information

Survey with file:line evidence: `specs/docs/tasks/2026-12-01-mengantar-only-readiness.md`. Payment spec (bank transfer default + AutoLaris plugin): `specs/docs/PAYMENT_PLUGIN_SPEC.md`. Development plan (tasks SOM-0…SOM-10, KiriminAja cleanup inventory): `specs/docs/tasks/2026-12-01-seller-owned-money-plan.md`. Earlier decisions:
`specs/docs/tasks/2026-11-05-shipping-mengantar-decisions.md` (D2, D9/O4, D16), ADR 0018 §6, ADR 0019,
`FINANCE.md` §2a/§3/§4. Revisit when O2 is answered, when Mengantar answers the partner terms, or if counsel reads
the payment-licence question differently.
