# TRACK-ENGINE — one conversion engine for Meta, Google and TikTok

- Created 2026-12-20 · Owner: Paduka Ongki · Governing decision: ADR 0012 (conversion tracking); this
  extends it, it does not replace it.
- Research base (owner's notes, outside this repo, never copied in): the wetracked.io teardown and
  platform study of 2026-11-01/02, and the Data Manager notes in the `google-ads-signal-engine` skill.

## 1. Owner decisions (verbatim, 2026-12-20)

- "Malah yang bener buat engine tracking sendiri menggabungkan meta ads, google ads, tiktok ads seperti
  sistem wetracked.io" → our own engine, not a third-party forwarder.
- COD trigger: "Masuk purchase - cod masuk = records purchase dong" → **a COD order is a Purchase at
  order creation, as before.** A delivered-time / RTO-aware Purchase is NOT built. Prepaid is
  unchanged: Purchase when the payment callback confirms the money.
- "Tambah ringan kan dari pada menumpuk tracking jadi 1" → the lighter storefront comes from ONE
  first-party collector replacing the vendor pixels, not from adding a server copy (§3 T3).
- "Rekomendasimu, jalankan juga sempurnakan, kerjakan bertahap sampai semuanya selesai."
- **Goal, in the owner's words: "Intinya membuat pixel atau tracking presisi dan ringan."** Every phase is
  judged on both: PRECISE = each purchase counted once, with the order's real goods value and the
  strongest match keys we legitimately hold; LIGHT = fewer bytes and fewer third-party requests on the
  shopper's page. A change that wins one by losing the other needs the owner's call, with numbers.

## 2. What existed before this task (measured on `main` 1feb9862)

| Blueprint component | TokoΦ |
|---|---|
| First-party collector | Storefront on the store's own host; vendor pixels deferred to first interaction |
| Identity join | `ClientContext` at checkout: `fbp`, `fbc`, `_ga`, `gclid`/`gbraid`, `ttp`, `ttclid`, UA, IP, origin |
| Ingest + idempotency | `tracking_event_deliveries`, unique `(store_id, channel, event_id)` |
| Forwarder + retry | `api/cron/tracking-events`: backoff, `failed`, `dead_letter`; Meta CAPI, TikTok Events API, GA4 MP |
| Dedup with browser | shared `event_id = purchase:{order_number}`; Google on `transaction_id = order_number` |
| Facts from the order row | `purchaseFacts()`; value = goods on every platform |
| Per-platform health | `getTrackingHealth()` on each Kelola page |

## 3. Phases

### T2 — one engine view · DONE (branch `feat/track-engine`)
- Pemasaran gets **Kesehatan konversi**, read only for `integrations:write` (owner + advertiser): for
  Meta, GA4, Google Ads and TikTok side by side — sent / failed / waiting on payment out of the store's
  website orders (7 days), and the share of deliveries carrying each platform's match keys.
- `lib/data/tracking.ts` `engineSummaryIn()` (explicit `store_id` on every table + RLS),
  `lib/engine-keys.ts` (client-safe keys, `ADS_EVENT`, `sharePct`). Test: `lib/engine-summary.test.ts`.

### T1 — Google Ads from the server (Data Manager API) · DONE in code, DORMANT until the platform credential exists
- Each Purchase is also delivered to Google Ads via `POST datamanager.googleapis.com/v1/events:ingest`
  as an additional data source for the Website-source conversion action: `transactionId` = order
  number (= the tag's `transaction_id`), value = goods, hashed email + E.164 phone, `gclid`/`gbraid`.
  Contract read 2026-12-20 from developers.google.com/data-manager/api (endpoint, scope
  `…/auth/datamanager`, service accounts supported, `transactionId` required for this mode).
- Seller: adds TokoΦ's service-account email as a user on their Ads account, enters the 10-digit
  customer id and the conversion action id (`ctId`) on Kelola Google → Google Ads → "Kirim juga lewat
  server". Migration `0141` adds the two columns. Delivery row: channel `google`, event `AdsPurchase`,
  id `purchase:{n}:ads`. Health and retry are split from GA4's.
- **Owner step to go live:** create a Google Cloud service account with the Data Manager API enabled and
  put its JSON key (or base64 of it) in Coolify as `GOOGLE_ADS_DM_CREDENTIALS` (forwarded to `admin` by
  `docker-compose.coolify.yml`). Until then nothing is queued and the section reads "Belum tersedia".
- Not verified against a live Google Ads account (no credential exists yet): the first real store's
  "Uji koneksi" (a `validateOnly` request) is the acceptance check.
- Tests: `lib/google-ads-server.test.ts` (body contract, hashing, JWT/token flow, error classes),
  `lib/google-ads-enqueue.test.ts`, `lib/google-ads-cron.test.ts`.

### T3 — one first-party collector, vendor pixels optional · NEXT (pilot first)
Goal: a lighter storefront — one small TokoΦ script instead of three vendor pixels.
1. A first-party `/t` collector endpoint on the storefront host (same origin, no third-party host to
   block) receiving ViewContent / AddToCart / InitiateCheckout with the shared `event_id`.
2. Fan-out from the server to Meta CAPI and TikTok Events API for those events, through the same queue.
3. First-party `_fbp`/`_fbc`/`_ttp` minted by us when the vendor pixel is off (Meta's documented
   formats), so server events keep their match keys.
4. A per-store switch "Pixel browser": on (today) / off (collector only). Google keeps its tag when GA4 is
   used — GA4 sessions need gtag; Google Ads alone can run server-only through T1.
5. **Pilot on the demo store only** before any default changes: compare page weight and the events each
   platform receives (Events Manager / TikTok Events) with the pixel on vs off. Owner decides the
   default from that measurement.
Primary-source facts (read 2026-12-20):
- Meta (developers.facebook.com/docs/marketing-api/conversions-api/parameters/fbp-and-fbc/): `_fbc` =
  `fb.<subdomainIndex>.<creationTime ms>.<fbclid>`, fbclid "case sensitive - do not apply any
  modifications"; "If the `_fbc` cookie is not available because there is no Meta Pixel running … it is
  still possible to send the `fbc` event parameter" from the URL's `fbclid`; recommended as an HTTP
  cookie, 90 days. `_fbp` = `fb.<subdomainIndex>.<creationTime>.<randomnumber>`; for a server-generated
  value "use the value 1" — the doc does NOT say an advertiser may mint its own `_fbp`, so the pilot
  sends `fbp` only when the pixel's cookie exists and relies on fbc + hashed identity otherwise.
- Meta server-event page: website events over CAPI need `event_source_url` and `client_user_agent`
  (and `client_ip_address`, unhashed). Neither page states CAPI-only support for ViewContent /
  AddToCart / InitiateCheckout — unverified, measured in the pilot instead of assumed.
- TikTok: the Events API docs did not render for the fetcher (JS shell); whether `ttp` may be our own
  id is UNVERIFIED. The pilot keeps the TikTok pixel and does Meta first.
Risks to state to the owner before the pilot: vendor-pixel features (Meta AI enrichment, pixel-built
audiences, browser Test Events) do not exist without the pixel; server matching depends on our data.

## 4. Out of scope
Delivered-time / RTO Purchase (§1), Pinterest / Snap / X / Microsoft, conversion retraction, an
ecommerce `dataLayer` for GTM (double counting with our own Purchase).
