# Store payments — bank transfer by default, AutoLaris as a plugin (spec)

**Status:** implemented (SOM-1, SOM-2, SOM-3, SOM-4, SOM-5) · **Date:** 2026-12-01 (updated 2026-12-02) · **Decision:** ADR 0023 · **Tasks:** SOM-1,
SOM-2, SOM-3, SOM-4, SOM-5 in `specs/docs/tasks/2026-12-01-seller-owned-money-plan.md`.
**Owner direction (2026-12-01):** "AutoLaris payment gateway jadi plugin, bisa dipakai seller … defaultnya pakai
akun rekening masing-masing seller." Build in stages; this file comes first.

## 1. Outcome

- **Default for every store:** the shopper pays by **bank transfer to the seller's own account**. No gateway, no
  TokoΦ fee, no TokoΦ ledger. The seller confirms the payment.
- **Optional:** a seller activates the **AutoLaris plugin** (Toko Online → Plugin) and pastes **their own AutoLaris
  API key**. Their checkout then also offers QRIS / Virtual Account, paid straight into their AutoLaris account
  and confirmed automatically by AutoLaris's callback.
- **TokoΦ's own AutoLaris account** is used only for TokoΦ's subscription invoices (ADR 0020). It never touches an
  order again.
- **COD** is unchanged by this spec (Mengantar, SOM-8).

## 2. What a store sees

| Store state | Checkout offers | Who confirms "paid" |
|---|---|---|
| Bank account filled, no plugin | Transfer bank (+ COD where allowed) | Seller: "Tandai lunas" |
| Bank account + AutoLaris plugin on | Transfer bank, QRIS, VA (+ COD) — the seller can switch each off | Transfer: seller · QRIS/VA: AutoLaris callback |
| No bank account, no plugin | COD only; a Seller banner "Isi rekening untuk menerima transfer" | — |
| Plugin on, key broken (`brokenAt` set) | QRIS/VA hidden at once; transfer stays | — |

## 3. Part A — bank transfer to the seller (SOM-1, the default)

### 3.1 Data (one small migration)
- Destination: `store_settings.bank_name / bank_account / bank_holder` — already exist (today: payout destination),
  edited at Pengaturan → Rekening (`components/admin/pengaturan/rekening-card.tsx`, `lib/actions/ledger.ts`
  `saveBankAccount`). Reword the card: "Rekening untuk menerima transfer pembeli".
- Method: `payments.method = 'transfer'` — the enum value exists and is unused today.
- Toggle: `store_payment_methods (store_id, method='transfer', enabled)` — the existing table.
- Snapshot: the order keeps the account the shopper was shown, so a later edit of the account never rewrites what
  an old order said. `payments` has no field that fits (checked 2026-12-01: `virtual_account`, `qr`, `url`,
  `payment_code`, `channel_code` are gateway fields), so SOM-1 adds one nullable column
  `payments.transfer_destination jsonb` (`{bank, account, holder}`) in a hand-written idempotent migration
  (`specs/docs/rules/migrations.md`); `provider = 'manual'`. Store-scoped table → RLS already covers it.

### 3.2 Flow
1. Checkout shows "Transfer bank" when the method is enabled and the account is complete.
2. `/api/public/order` creates the order + a `payments` row `method='transfer', status='menunggu'`, amount = order
   payable. **No AutoLaris call, no payment-admin fee** (`PAYMENT_FEES` not applied).
3. `/checkout/sukses` shows bank, number, holder, the exact amount (copy buttons) and the deadline; copy says "Kirim
   bukti ke penjual lewat WhatsApp" — never "terverifikasi otomatis".
4. Seller → order detail → **"Tandai lunas"** (capability `orders:write`, verified in `lib/rbac-policy.ts`; confirm dialog showing amount and account).
   One transaction: `payments` `menunggu → berhasil` by compare-and-swap (`where status = 'menunggu'`), `paid_at`,
   then the order status through `applyOrderStatusChange` (the one writer). Audit line names the user.
5. The held Purchase conversion is released (`releasePurchase`, idempotent — today only the pay callback calls it).
6. Unpaid → expires through the existing `cron/order-expiry` (no second expiry).
7. Seller can also "Batalkan" an unpaid transfer order; refunds of a paid transfer are the seller's own bank matter
   — TokoΦ records the status only.

### 3.3 Rules
- Never mark paid from the shopper side; only the seller (or, for AutoLaris, the verified callback).
- `payToken` / Bayar ulang do not apply to transfer orders (nothing to retry); the pay-retry route refuses them with
  its usual 404.
- WhatsApp templates (order confirmation, abandoned cart) show the transfer instruction instead of a VA number.
- Seller dashboard: a "Menunggu konfirmasi transfer" count linking to the filtered order list.

## 4. Part B — the plugin payment hook (SOM-3, amends ADR 0021)

ADR 0021 allows a plugin only two hooks (`runOrderCreated` after commit, `runPluginCron`) and forbids checkout
changes. A payment plugin needs one more, narrow contract — added to `apps/admin/lib/plugins/registry.ts`:

```ts
// Sketch — names settle in SOM-3.
paymentMethods?(ctx): Promise<PaymentMethodOffer[]>;          // what checkout may show for this store
startPayment?(ctx, order, method): Promise<PaymentInstruction>; // inside /api/public/order, after the order row
retryPayment?(ctx, order, method): Promise<PaymentInstruction>; // Bayar ulang
handleCallback?(req): Promise<CallbackOutcome>;                  // the plugin's own callback route
```

- Dormant plugin = zero effect stays the rule: no row or `enabled=false` → the core never calls these.
- Failure isolation differs from the order hook on purpose: `startPayment` runs **inside** the order request (the
  shopper needs the VA/QR now). A failure must fail **that payment method**, never the order: the order is kept,
  the shopper is offered transfer instead (copy: "Metode ini sedang tidak tersedia").
- Pinned by a test in the style of `order-hook-position.test.ts`.

## 5. Part C — the AutoLaris plugin (SOM-4)

### 5.1 Layout and data
- `apps/admin/lib/plugins/autolaris/` (manifest, settings action, adapter over `@tokophi/lib/autolaris`).
- `store_plugins` row `plugin='autolaris'`: `secretEnc` = the store's AutoLaris API key sealed with
  `encryptSecret` under `INTEGRATION_TOKEN_KEY`, scope `autolaris:<store_id>:v<n>`; `settings` = enabled channels;
  `connectedAt` / `brokenAt` as Kelola. **No new table.**
- Settings page: paste key (owner-only capability, like `landing:html`, because the key moves money), "Uji
  koneksi" (a read-only AutoLaris call), channel toggles, "Hapus koneksi" (wipes the key). The key is never sent back
  to a browser; the UI shows only "Tersimpan · diganti <tanggal>".

### 5.2 Flow
1. Checkout lists QRIS/VA from `paymentMethods()` only when the plugin is on, connected and not broken.
2. `/api/public/order` → `startPayment` → `alCreateOrder` with **the store's key**; `payments` row as today
   (`method='qris'|'va'`). No TokoΦ payment-admin fee (the seller pays AutoLaris's own fee in their account;
   whether the shopper is charged a fee is a seller setting, default off).
3. Callback: a **per-store** URL `/api/public/pay/callback/autolaris/<opaque store handle>` (never the store slug,
   never a reusable secret in the query). The route resolves the store from the handle, then authenticates the
   callback the way today's route does (header secret or the signed `?cb=` reference bound to the row), using that
   store's credentials, **then re-reads the transaction status from AutoLaris with that store's key** before marking
   anything paid. A callback for store A can never settle an order of store B (the order lookup is filtered by the
   resolved store).
4. Paid → `payments` CAS `menunggu → berhasil` → `applyOrderStatusChange` → `releasePurchase`. **No ledger credit.**
5. Bayar ulang (`pay/retry`) → `retryPayment` with the store's key; the `payToken` rules are unchanged.
6. `cron/payment-advice` sweeps plugin payments per store with that store's key.
7. Key rejected by AutoLaris → `brokenAt` set, QRIS/VA hidden, Seller notified; transfer keeps working.

### 5.3 Must be confirmed with AutoLaris before SOM-4 (owner asks)
- One account per seller is allowed for marketplace-style platforms (each seller signs up themselves).
- Each account can set its own callback URL (or the H2H call accepts `callback_url` per transaction — today's code
  sends `callback_url` per call; confirm it is honoured per account).
- How the callback is authenticated per account (per-account secret? signature?). Today's route depends on
  `AUTOLARIS_CALLBACK_SECRET` (one platform secret) — a per-store secret has to come from somewhere.
- Settlement goes to the seller's own bank; AutoLaris's fee schedule per account.

## 6. Part D — the platform key leaves order paths (SOM-5)

Remove the platform-key branch from `api/public/order`, `api/public/pay/retry`, `api/public/pay/callback` (order
half), `api/cron/payment-advice`, `lib/actions/payments.ts`. Keep it in `api/cron/billing`, `lib/actions/billing.ts`,
`packages/db/src/subscription-invoice.ts`, Super Admin → Pengaturan (relabel "Pembayaran langganan TokoΦ") and the
subscription half of the callback. Guard: a `codeOnly` source test fails any order path importing the platform-key
resolver (`packages/lib/src/provider-config.ts` AutoLaris half).

## 7. Copy that must change with Part A (SOM-2)

Landing `Hero.astro`, `Pricing.astro`, `SiteFooter.astro`, `FeatureIndex.astro`, `FeeTable.astro`,
`pages/pembayaran-pengiriman.astro`; storefront `checkout/sukses.astro`; Panduan payment + Saldo pages. New line:
"Pembeli transfer langsung ke rekening Anda · QRIS & Virtual Account lewat plugin AutoLaris (akun Anda sendiri)."

## 8. Acceptance

- Transfer: real browser on a test store — order placed, instruction shown, seller marks paid, SQL read-back of the
  order + payment, one Purchase release, console clean, `npm run test:db` green.
- Plugin: sandbox payment per channel with a test store's own key, callback accepted, cross-store callback refused
  (test proven red against a mutated copy), broken key hides QRIS/VA.
- Platform key: source guard green; subscription invoice still pays through TokoΦ's account.

## 9. Out of scope (v1)

Unique-code amounts; buyer receipt upload; automatic bank-statement matching; other gateways as plugins (the hook
allows it later — not built now); refunds through AutoLaris's API.
