# SOM — execution handoff for a coding agent (agy or any other) · 2026-12-01

**Owner (2026-12-01):** "Pastikan md lengkap biar agy tinggal eksekusi." This file is the single entry point for an
agent that executes the seller-owned-money work. It does not repeat the specs; it tells the agent what to read, the
rules it must not break, and one ready prompt per step.

## 0. Read first, in this order

1. `AGENTS.md` (= `CLAUDE.md`) — the whole file. It is the working agreement; its rules override anything here.
2. `specs/decisions/0023-mengantar-shipping-autolaris-payment.md` — the decision.
3. `specs/docs/tasks/2026-12-01-som-work-breakdown.md` — the PR-sized steps, gates and proofs (**the plan to execute**).
4. `specs/docs/PAYMENT_PLUGIN_SPEC.md` — bank transfer + AutoLaris plugin (waves A and B).
5. `specs/docs/tasks/2026-12-01-seller-owned-money-plan.md` — task detail SOM-0…SOM-10 and §7 KiriminAja inventory.
6. `specs/docs/tasks/2026-12-01-mengantar-only-readiness.md` — Mengantar evidence, §8 Partner API scope, §9 rulings.
7. The rules file named in AGENTS.md for the area you touch (`specs/docs/rules/*.md`) — read before editing it.

## 1. Rules that are easy to break (each one has broken production before)

- **One step = one branch = one PR.** Worktree off `origin/main`; `git status` first; `git add` explicit paths only;
  commit with a pathspec; **never** `git stash`, `git add -A`, `--amend`, force-push. No AI attribution trailer.
- **Never touch the shared database** (`tokophi`, a copy of production): no `npm run seed`, no `SEED_FORCE`, no
  `reset`, never `migrate` an unmerged migration into it. Use `ai-testdb create <name>_test` for every test DB.
- **Migrations are hand-written** (copy `0127`), idempotent, with a header comment and `comment on column`; append
  the journal entry with a stamp ABOVE the newest; re-check `origin/main`'s journal for the next number right before
  you push; run `npm run verify-migrations -w @tokophi/db`. Never `npm run generate`.
- **Money/RLS patterns:** Seller writes = `requireCapability` → `withTenant` → `revalidatePath`; `orders.status`
  changes ONLY through `applyOrderStatusChange`; "the order's payment" ONLY through `latestPaymentFirst()`;
  report what you WROTE (`.returning()`), never what you were asked; compare-and-swap for state transitions.
- **Public API** (`apps/admin/app/api/public/**`): read bodies with `readPublicBody()`; `storeSlug` in the body IS
  the tenant selector there — do not "fix" it; provider error text never reaches a shopper.
- **Checkout** (`checkout.astro`): drive it in a real browser (`en-US` locale) — typecheck is not proof.
- **Shared dev servers:** never `pkill`; record your own PID and kill only that.
- **Secrets:** never print `.env`, keys or partner secrets. The Mengantar partner contract and the commercial partner
  percentages are private and must never enter this public repository.
- **Docs in the same PR:** the AGENTS.md one-liner, `rules/*.md`, `FINANCE.md`, `STATUS.md`, maps
  (`node scripts/gen-page-map.mjs`) change in the PR that changes the behaviour they describe.
- **Record every step:** mark the TASKS.md line, append a `BUILD-LOG.md` entry (UTC time, executor, task id,
  files, verification numbers), per the protocol at the top of AGENTS.md.

## 2. The verification every PR must show

```bash
npm run test:db                                   # against an ai-testdb clone; 0 skipped
npm run lint -w @tokophi/admin ; npm run lint -w @tokophi/super-admin
npm run build:admin ; npm run build:super
npm run verify -w @tokophi/storefront             # when the storefront or checkout changed
npm run check:landing                             # when landing copy changed
npm run verify-migrations -w @tokophi/db          # when a migration was added
```
Plus: every new guard proven RED against a mutated copy of its target; changed UI checked in a real browser at
390 px and 1440 px with 0 console errors; money flows read back in SQL. Paste the numbers into the PR body and the
BUILD-LOG entry.

**Merging and deploying are the owner's call.** Open the PR and stop. Production deploy is manual (Coolify) and
serialised: one merge, verify it landed (`specs/docs/DEPLOY.md` step 4), then the next.

## 3. Step prompts (copy one into the agent, in order)

Each prompt assumes §0 and §1 were read. Do not start a step whose **Gate** in the work breakdown is not met.

### A1 — bank transfer: data + order API
> Implement step A1 of `specs/docs/tasks/2026-12-01-som-work-breakdown.md` (SOM-1a) following
> `specs/docs/PAYMENT_PLUGIN_SPEC.md` §3.1–3.3. Add migration `payments.transfer_destination jsonb` (next free
> number, idempotent). In `apps/admin/app/api/public/order/route.ts`, accept `channelCode` for a bank transfer when
> the store has `store_payment_methods(method='transfer', enabled)` and a complete bank account in
> `store_settings.bank_*`; insert the `payments` row inside the order transaction (`method='transfer'`,
> `provider='manual'`, `status='menunggu'`, `amount_idr = total = order payable`, `admin_fee = 0`, snapshot of the
> account), and make NO AutoLaris call. Note: today the route gates non-COD channels on `platform_payment_channels`
> (ADR 0004) — transfer is a store method, not a platform channel; keep that gate for AutoLaris channels only.
> `pay/retry` must refuse transfer orders with its usual 404. Tests in `route.test.ts`. Open a PR, do not merge.

### A2 — "Tandai lunas"
> Implement step A2 (SOM-1b) per `PAYMENT_PLUGIN_SPEC.md` §3.2 steps 4–5. New action in `apps/admin/lib/actions/`
> gated by `requireCapability("orders:write")`, inside `withTenant`: CAS the payment `menunggu → berhasil` (one
> statement, `.returning()`), then `applyOrderStatusChange`; then `releasePurchase(storeId, orderId)`
> (`apps/admin/lib/tracking-events.ts`). Confirm dialog on the order detail page; dashboard count "Menunggu
> konfirmasi transfer". Prove double-click = one transition. Browser proof + SQL read-back. Open a PR.

### A3 — checkout, success page, copy
> Implement step A3 (SOM-1c + SOM-2): transfer option in `apps/storefront/src/pages/checkout.astro` (follow
> `specs/docs/rules/checkout-validation.md`), instructions on `checkout/sukses.astro`, and replace every promise
> listed in `PAYMENT_PLUGIN_SPEC.md` §7. Rekening card copy in Seller Pengaturan. Run the storefront verify suite
> and check:landing; browser at 390/1440 on an en-US locale. Open a PR.

### A4 — platform AutoLaris key off order paths
> Implement step A4 (SOM-5) per `PAYMENT_PLUGIN_SPEC.md` §6. Keep the subscription billing paths. Add a `codeOnly`
> source guard (see `test/source-code.ts`) that fails if an order path imports the platform AutoLaris resolver;
> prove it red on a mutated copy. Open a PR.

### A5 — ledger/Saldo/Pencairan/refund queue read-only
> Implement step A5 (SOM-6a). No new ledger, payout or refund rows from any order path; screens history-only.
> Update `FINANCE.md` and `rules/billing.md` + `rules/order-ledger.md` in the same PR. Open a PR.

### C2 — area bridge gap (can run in parallel with wave A)
> Implement step C2 of the work breakdown. Measure unbridged kelurahan/districts (`kelurahan.mengantar_area_id`
> NULL) on an ai-testdb copy loaded by the normal seed/area loaders — never on the shared DB; list the ones that
> appear in historic `orders.ship_district_id` (read-only query against the shared DB is allowed, no writes);
> propose and implement the fallback chosen in the PR. Open a PR.

Waves B, C3–C6 and D have outside gates (owner approval, AutoLaris and Mengantar answers, live bookings). Their
prompts are the step text in the work breakdown; start them only when the breakdown's **Gate** column is met and
the owner says go.

## 4. Done for the whole programme

ADR 0023 accepted; every store on Mengantar with its own account; buyers pay by transfer to the seller (or the
seller's own AutoLaris via the plugin); no order path reads the platform AutoLaris key; no ledger/payout/refund
writer reachable; COD through Mengantar; no runtime import of the KiriminAja client; AGENTS.md, FINANCE.md, rules
and maps describe that system.
