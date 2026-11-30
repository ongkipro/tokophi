# Mengantar-only readiness survey — 2026-12-01 (input to ADR 0023)

**Question (owner, 2026-12-01):** "apa perlu bersihkan KiriminAja dan menyempurnakan Mengantar × AutoLaris?" →
"Mengantar untuk pengiriman, AutoLaris untuk pembayaran." **Method:** read-only survey of `main` `5a2e9831`
(one Explore agent, the three load-bearing claims re-read by the main session). No code, DB or server touched.
**Owner rulings after the survey:** transition = **hybrid** (prepaid first, COD stays on KiriminAja until COD
through Mengantar is proven); work now = ADR 0023 + doc cleanup only.

## Verdict

KiriminAja cannot be removed yet. (1) **COD runs only on KiriminAja** — Mengantar's API carries COD, but TokoΦ
refuses it at three sinks by the owner's own ruling (D2/O4), and the reasons are still open: SPX through
Mengantar has never been booked live, and the COD money flow (cash lands in each seller's Mengantar wallet vs.
TokoΦ's platform-fronted COD ledger) is unspecified. (2) **Mengantar cannot onboard a second store in
production** until Mengantar issues the production Partner origin and allow-lists our IP (**O2**). (3) **The
area model is KiriminAja-keyed** — the tables can stay as reference data with no API, but they are load-bearing.
AutoLaris is already payment-only; that half of the decision needs no change.

## 1. COD — capability exists, TokoΦ locks it (owner rule + untested risk)

- Capability: `packages/lib/src/mengantar.ts` — `mgEstimate` sends `COD_AMOUNT`; each rate carries
  `cod: v.unsupported_cod !== true && v.coverage_cod !== false` and `codFee`; the booking line has `COD?: number`
  ("mutually exclusive with goodsValue"); `MengantarPosCodIneligibleError` (Pos refuses COD for a `new_seller`).
- Locks (verified 2026-12-01 by the main session):
  - `apps/admin/lib/shipping-quote.ts` — Mengantar only when `!input.cod`; each Mengantar rate forced
    `cod: false, // phase 1: COD via Mengantar is CLOSED regardless of the provider's flag`;
  - `apps/admin/app/api/public/order/route.ts` — a COD re-quote answered by `mengantar` → 403 `cod_not_allowed`;
  - `apps/admin/lib/mengantar-shipping.ts` — COD booking refused; the payload sends `goodsValue`, never `COD`.
- Origin of the rule: `specs/docs/tasks/2026-11-05-shipping-mengantar-decisions.md` D2 ("COD via Mengantar stays
  OFF until one SPX COD booking is proven in production with explicit owner approval", risk R6), D9/O4; ADR 0018
  non-goals ("Mengantar COD … removing KiriminAja").
- Open risks: SPX booking through Mengantar never observed live (`2026-11-05-mengantar-integration-analysis.md`
  §R6); COD money flow must be re-specified (R7, open question 2 "who receives the COD cash"); `codAllowed` is
  keyed on (courier, KiriminAja service type) (`cod-policy.ts`) — Mengantar needs its own keys; COD fee basis
  (TokoΦ 3 %, floor Rp2.500 from KiriminAja's T&C, `FINANCE.md`; Mengantar's `codFee` ≈ 3.33 %).

## 2. KiriminAja dependencies and their Mengantar equivalents

| Area | Where | Mengantar equivalent | Note |
|---|---|---|---|
| Quote | `apps/admin/lib/shipping-quote.ts` `quoteKiriminaja` | partial — `quoteMengantar` | every fallback and every COD quote is KiriminAja |
| Seller origin | `store_settings.sender_kecamatan_id` (KiriminAja id) | partial — `sender_mengantar_area_id`, derived from it | |
| Area master data | `kiriminaja_areas`, `kelurahan.district_id` FK | no — Mengantar is a bridge column | keep as reference data (§4) |
| Area search / checkout picker | `apps/admin/lib/data/areas.ts`, `api/public/ongkir`, `checkout.astro` | no | the shopper picks a KiriminAja district; Mengantar destination resolved server-side |
| COD chain | `apps/admin/lib/cod.ts`, `cod-policy.ts`, province from the KiriminAja district | no | see §1 |
| Booking (single + bulk) | `lib/actions/shipping.ts` `kaCreateOrder`, `bulk-shipping.ts` | yes (prepaid) | dispatch follows `orders.shipping_provider` |
| Tracking | `api/cron/tracking` | yes — `sweepMengantarTracking` (polling; no Mengantar webhook, D16) | |
| Cancel | `kaCancelShipment` | yes — `cancelMengantar` | not yet exercised on production |
| Labels / sorting code | `pesanan/shipping-label.ts`, `data/bulk-labels.ts` | partial | courier acceptance of our label without Mengantar routing codes UNVERIFIED (R13) |
| Courier roster | `syncCouriersFromKiriminaja`, `packages/lib/src/couriers.ts` | partial — key mapping, no Mengantar roster sync | |
| Ledger | shipping debit/credit (KiriminAja only, `FINANCE.md`) | n/a — Mengantar passes through the seller's wallet | COD settlement has no Mengantar model |
| Webhook | `api/public/kiriminaja/webhook` | no (by design) | cron covers Mengantar |
| Default / fallback | `DEFAULT_SHIPPING_PROVIDER`, `stores.shipping_provider` default | no | every store starts on KiriminAja |
| Env | `KIRIMINAJA_API_KEY`, `_ENV`, `_ORDER_PREFIX`, `_SRC` | yes — `MENGANTAR_*` | |
| Deploy seed | `packages/db/src/seed-areas.ts` reloads `kiriminaja-areas.csv` | n/a | the Mengantar bridge is rebuilt after it |

## 3. Mengantar production readiness

- Blocked outside TokoΦ: **O2** — `MENGANTAR_ORIGINS.production.partner = null` (`packages/lib/src/provider-config.ts`,
  verified 2026-12-01) and our egress IP not on Mengantar's allow-list (`DEPLOY.md` "Blocked on Mengantar/owner",
  `TASKS.md` SHIP-MENGANTAR-SA-HUB).
- Still open on our side: the first real non-COD booking + cancel on production (test order `PHI-555925447U5H`
  unpaid; `STATUS.md`), `idempotencyKey` replay on production (ADR 0018 §6).
- Stores: 1 on Mengantar (demo `batiknusantara`, owner-attached key, not Partner API), 17 on KiriminAja
  (BUILD-LOG 2026-11-16).

## 4. Area data

`kiriminaja_areas` is the master area table for every provider: checkout sends KiriminAja district ids,
`kelurahan.district_id` → `kiriminaja_areas.id`, `orders.ship_district_id` and `store_settings.sender_kecamatan_id`
are KiriminAja ids, COD's province comes from `kiriminaja_areas.province_name`. Without the KiriminAja API the
CSV + tables still work as static reference data; only the live name-search fallback (`kaAddressByName`) and
`ka_kelurahan_id` would go dead, and the unbridged districts would become unshippable through Mengantar (inferred).
A neutral area table is a separate migration (orders, store_settings, checkout, COD) — deferred.

## 5. AutoLaris

Payment-only: `packages/lib/src/autolaris.ts` "AutoLaris is a PAYMENT GATEWAY only (all shipping is KiriminAja)";
`alCreateOrder` → `/api/h2h/submit` with `courir_id: 1` (digital) and dummy origin/destination; `awb` in
`alAdvice` is never used as a waybill. Callers: checkout, pay retry, seller payments, subscription invoices.
COD is not an AutoLaris channel, so it cannot replace KiriminAja's COD.

## Doc drift found by the survey (fixed in the ADR 0023 PR)

- `specs/docs/tasks/OPEN.md` still said production runs `KIRIMINAJA_ENV=sandbox`; production moved to the
  KiriminAja production account on 2026-09-17 (`STATUS.md`).
- `specs/docs/DEPLOY.md` "Blocked on Mengantar/owner" still listed the Terms/Privacy URLs (O8); answered
  2026-11-11 (`TASKS.md` SHIP-MENGANTAR, "O8 answered").

## 6. Seller-owned money (BYOK) — what changes on the payment side

- Today one platform AutoLaris key collects every payment (`packages/lib/src/provider-config.ts` → Super Admin
  Pembayaran row, env `AUTOLARIS_API_KEY` fallback; `autolaris.ts` "Admin's encrypted row first"). Callers on
  order paths: `api/public/order`, `api/public/pay/retry`, `api/public/pay/callback` (+ its status re-check),
  seller payment screens. The subscription invoices use the same key and keep using TokoΦ's own account.
- Money the platform holds today and would stop holding: sale proceeds (`ledger-credit.ts`), payouts
  (`payout.ts`, Super Admin `/pencairan`), refunds (`refund-transition.ts`), the payment-admin fee (`FINANCE.md` §3),
  KiriminAja COD cash. Production on 2026-12-01: 4 non-demo orders, ledger balance Rp0, 0 payouts.
- Per-store encrypted credential pattern to reuse: Mengantar keys (`packages/db/src/mengantar-account.ts`,
  `mengantarKeyScope`), `packages/lib/src/crypto.ts`.
- Partner-share rule and its measured caveat: ADR 0023 §3 "Platform share"; the numbers stay device-local
  (public repository).

## 7. Draft written question to Mengantar (owner sends; not sent by the assistant)

Already requested by the owner (2026-12-01): an API so a seller who signs up on TokoΦ is registered on Mengantar automatically (always a NEW Mengantar account) and the per-seller share can be set — not available yet. The draft below asks only what is still unanswered.

> Halo tim Mengantar, kami dari TokoΦ sebagai partner. Mohon konfirmasi tertulis beberapa hal
> sebelum kami go-live:
> 1. **Diskon partner:** apakah diskon per kurir yang tampil di dashboard partner kami berlaku untuk setiap seller
>    yang kami daftarkan lewat Partner API, sejak pengiriman pertama, tanpa syarat volume per seller (atau volume
>    dihitung gabungan di akun partner)?
> 2. **Layanan lite & cargo:** apakah diskon partner yang sama berlaku untuk SAPLite, iDlite dan layanan cargo
>    (JNECargo, SiCepatCargo, SapCargo, iDexpressCargo), atau ada tarif tersendiri? Bagaimana dengan Pos?
> 3. **Extra diskon (J&T EZ, SPX):** extra diskon dihitung dari tarif normal (dijumlah dengan diskon dasar) atau
>    dari harga setelah diskon dasar? Di estimasi publik kami lihat dijumlah (J&T Rp21.000, 20% + 5% → Rp15.750).
> 4. **Bagi hasil:** bagaimana bagian partner dibayarkan ke kami — rebate/komisi periodik ke akun partner, atau
>    kami atur diskon akun seller lebih rendah dari diskon partner? Kalau rebate: periode, laporan per seller, dan
>    rekening tujuan.
> 5. **Pengaturan per seller:** bisakah kami mengatur (via API atau dashboard) persentase diskon yang diterima
>    tiap seller, dan apakah perubahan berlaku per transaksi atau per periode?
> 6. **COD:** dana COD masuk ke saldo akun seller masing-masing? Berapa biaya COD dan jadwal pencairannya?
>    Apakah diskon partner juga berlaku untuk ongkir pesanan COD?
> 7. **Produksi:** mohon Partner origin produksi dan whitelist IP server kami (kami kirim IP-nya terpisah).
>
> 8. **Batas registrasi:** berapa batas harian pendaftaran seller dan batas per menit untuk akun partner kami, dan
     bisakah dinaikkan?
> 9. **Nonaktifkan seller:** bisakah partner menonaktifkan (dan mengaktifkan kembali) akun seller yang kami daftarkan
>    lewat API, misalnya saat toko berhenti berlangganan atau ditutup?
>
> Terima kasih.

## 8. Partner API — what is usable today (review 2026-12-01, private docs 2026-11-25 vs code)

Read-only review (one agent; the main session re-checked the two load-bearing claims). The contract itself is
private and kept off-repo; capabilities are described in words only.

| Capability | TokoΦ (main) | Sandbox | Production |
|---|---|---|---|
| Register a new seller account (idempotent on our own user id) | `packages/lib/src/mengantar-partner.ts`, `packages/db/src/mengantar-account.ts` | ✅ E2E done | ❌ O2 |
| List our sellers / filter by our id / see a disabled seller | same + Super Admin credential check | ✅ | ❌ O2 |
| Get the current key of a seller (self-heals after an invalid-key reply) | `mengantar-shipping.ts`, `mengantar-tracking.ts`, `shipping-quote.ts` | ✅ | ❌ O2 |
| Rotate a seller's key | `rotateStoreMengantarKey` | ✅ | ❌ O2 |
| Public API with the seller's key (quote, book, track, balance) | `mengantar-shipping.ts` | ✅ | ✅ demo store only (owner-attached key) |

**Not in the Partner API at all (needs Mengantar):** setting a per-seller discount or share; rebate/commission
reporting; a partner-level webhook (status stays polled, D16). COD settlement is visible only per seller (balance and
invoices with the seller's key).

**Corrections to earlier assumptions:**
- **Auto-register at signup does NOT need a new Mengantar API.** Signup already queues a registration
  (`apps/admin/lib/provision.ts`); it is held by three TokoΦ gates in `packages/db/src/mengantar-account.ts`: the store
  must be on `mengantar`, approved by TokoΦ (`approved_at`), and the owner must have consented (`consented_at`).
  SOM-7 changes those gates (consent moves onto the signup form, which Mengantar's terms require anyway); the real
  blockers are O2 and the registration cap.
- **O2 is half answered:** the private docs dated 2026-11-25 name a production Partner origin, while
  `MENGANTAR_ORIGINS.production.partner` is still `null` (`packages/lib/src/provider-config.ts`). Filling it is a
  one-line PR once the owner confirms the origin with Mengantar. The egress IP allow-list is still open.
- **An email that already has a Mengantar account** gets a conflict from the registration call. **Owner ruling
  2026-12-01:** shipping through TokoΦ always uses a NEW Mengantar account; that store owner registers with a
  different email (§9). No paste-a-key path for new stores.

**Usable scope now, in order:** (1) confirm the production origin + allow-list our IP, then the one-line origin PR;
(2) SOM-7 gate change (signup consent, every store); (3) record the estimated platform share per booking from quote
fields; (4) sync the seller's Mengantar balance/invoices for display (read-only) + the "Lupa Password" first sign-in; (5) the SOM-8 COD
gate bookings on a real seller account.

## 9. Owner rulings on the Partner API review (2026-12-01)

1. **A Mengantar account used through TokoΦ is always a NEW account created by TokoΦ's registration.** If the
   owner's email already has a Mengantar account, the signup/connect form asks for a **different email** for the
   Mengantar account (copy: "Email ini sudah terdaftar di Mengantar. Pakai email lain khusus untuk TokoΦ.").
   No paste-your-own-key path for new stores. (`ops/mengantar-attach-own-key.ts` stays an operator tool for the demo
   store only.) Implication for SOM-7: the store keeps a separate "email akun Mengantar" next to its login email,
   and registration retries with the new email; the conflict reply is shown as that sentence, never as an error code.
2. **COD settlement and payouts live in the seller's Mengantar account. TokoΦ only syncs them** — balance, invoices
   and payout status read with the seller's key and shown read-only in the Seller dashboard; TokoΦ never moves,
   holds or withdraws that money, and never shows a "Tarik saldo" action.
3. **Deactivating a seller follows the store's lifecycle** ("sesuaikan"): when TokoΦ suspends or closes a store,
   TokoΦ stops every Mengantar call for it (no quote, no booking; tracking of parcels already in transit continues
   until delivered or returned); when the store is reactivated, calls resume with the same account. If Mengantar
   offers a partner deactivation call (question 9), it is applied on close only, never on a temporary suspension.
   A seller that Mengantar itself disabled (visible in the partner seller list) is shown to Super Admin and the
   seller, and the store's Mengantar checkout is paused.
