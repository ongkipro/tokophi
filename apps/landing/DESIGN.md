# TokoΦ landing (tokophi.com) — design record

Owner of visual and UX decisions for `apps/landing`. Product scope lives in
`specs/docs/LANDING_PRD.md`; facts about what the product does live in code (see "Claim sources").
Redesign started 2026-10-11 (branch `feat/landing-sales`) on the owner's request: make the apex a
complete sales and introduction page, including subscription pricing, homepage first, section by
section.

## Audience, job, decision sequence

- **Reader:** an Indonesian online seller (fashion, beauty, food, home goods) who already sells on
  marketplaces or by WhatsApp and wants their own store. Often runs ads (Meta/TikTok), often sells COD.
  Mostly on a phone. Evidence status: assumed from the owner's brief and the product's design (COD,
  pixels, WhatsApp-first identity); no analytics were supplied.
- **Job:** decide whether TokoΦ can run their store end to end, what it costs them AND their buyers,
  and whether it is safe to try.
- **Sequence (Borderless Gallery v2, 2026-12):** what is it (hero + real Seller screen) → whole store at a glance (6-tile asymmetric borderless bento covering payments, Store Builder, 8 couriers/COD, ads/WA recovery, affiliate programme, operations) → real UI proof (4-tab interactive Dashboard Seller showcase: Store Builder, Pesanan & Keuangan, Pengiriman Massal, Pemasaran & Afiliasi) → pricing (asymmetric cycle switcher + flat all-in-one value panel) → radical fee transparency ("Siapa membayar apa") → buyer experience (bezel-free demo storefront) → closing CTA with 4 post-signup steps. FAQ lives on `/harga/` (8 items) and `/pembayaran-pengiriman/` (6 items), paired 1:1 with `FAQPage` JSON-LD.
- **One primary action:** "Coba gratis 3 hari" → `app.tokophi.com/daftar`. Secondary: "Lihat toko
  demo". No WhatsApp CTA (owner invariant). The platform number exists since 2026-10-14 and appears only as contact information on /kontak and /privasi, never as a button.

## Claim sources (nothing on the page may go beyond these)

| Claim | Source of truth |
|---|---|
| Price (ADR 0020, 2026-11): 3-day trial, Rp178.500/month from the first invoice (no first-month promo), Rp1.713.600/year (= Rp142.800/month, monthly × 12 − 20%), first annual payment straight after trial = 13 months, a signup/referral code may discount the first invoice once, 3-day grace then read-only, storefront stays up | `packages/lib/src/billing.ts` (`BILLING`, `quote`) |
| Seller-owned money (post-SOM ADR 0023, 2026-12): TokoΦ holds zero sales proceeds and charges 0% sales commission. Default payment is direct Bank Transfer to the seller's own bank account (Rp0 fee); optional QRIS & Virtual Account (BCA/BNI/BRI/Mandiri/Permata) via the seller's own payment gateway plugin (Rp0 TokoΦ fee, gateway rate applies); COD settles directly into the store's own shipping account. | `specs/docs/FINANCE.md`, `apps/admin/lib/plugins/`, `apps/landing/src/lib/offer.ts`, `test/som-public-copy.test.ts` |
| Buyer-paid COD fee: 3,33% including PPN (3% + 11% PPN), min Rp2.775, calculated on goods + shipping, shown separately before checkout submission | `apps/admin/lib/cod.ts`, `apps/landing/src/lib/offer.ts` |
| COD: merchant opt-in per store, SPX Standard active by default (other COD-capable couriers configurable in Pengaturan → Pengiriman), 6 Java provinces, ≤ Rp2.000.000 per order | `apps/admin/lib/cod.ts`, `packages/lib/src/mengantar.ts` |
| 8 bookable expedition couriers (SiCepat, JNE, J&T Express, Shopee Express (SPX), AnterAja, SAP Express, Lion Parcel, ID Express), live rates from seller pickup address, bulk booking (Bijian/Bundling), auto waybill & tracking sync, thermal labels | `packages/lib/src/mengantar.ts` (`scheduledPickup` bookable map), `apps/admin/lib/actions/shipping.ts`, `apps/landing/src/lib/offer.ts` |
| Pixels Meta/TikTok/Google + server-side (CAPI, Events API, GA4), catalog feeds (Google Merchant, Meta, TikTok), COD landing page builder (`/lp`, `/promo`), vouchers, flash sale, abandoned-cart WhatsApp recovery | `apps/admin/lib/capi.ts`, `/pemasaran`, `apps/storefront` |
| Store affiliate programme (ADR 0022): built-in per-store/per-product commission, 30-day `?ref=` attribution, hold window, CSV export, dedicated affiliate portal (`affiliate.tokophi.com`) | `apps/affiliate/`, `apps/admin/app/(admin)/affiliate/` |
| First-party optional per-store plugins (ADR 0021): BYOK payment gateway plugin (QRIS/VA) and optional CRM sync plugin, off by default, activated in Toko Online → Plugin | `apps/admin/lib/plugins/` (provider names kept neutral in shopper/landing copy per ADR 0004 `packages/lib/src/provider-label.test.ts`) |
| Store Builder 14 section types, 5 font pairings, 3 tones, custom domain + automatic SSL, blog & static pages, 6 team roles + 2FA, unlimited products & variants, PO stock purchasing, inventory tracking, customer reviews & segments | `packages/sections/src/registry.ts`, `packages/lib/src/theme.ts`, `apps/admin/lib/rbac-policy.ts` |
| New signups are reviewed before the store can be edited | `apps/admin/lib/provision.ts` (store created suspended, pending review) |
| "Tanpa kartu kredit" | `apps/admin/app/daftar/daftar-form.tsx` — signup asks store, account, owner and pickup-address fields only; subscription is billed later by Virtual Account (`billing.ts`) |
| "Tanpa batas jumlah produk" | No product-count limit exists in code (`apps/`, `packages/`) |
| Photos converted to WebP | Product editor states "Maks 2MB per gambar · otomatis dikonversi ke WebP"; `apps/admin/lib/image-store.ts` |
| Store PPN: prices with or without tax | `packages/lib/src/tax.ts`, Pengaturan → Pajak |
| Storefront SEO: sitemap, JSON-LD, light images | `apps/storefront/src/pages/sitemap*`, `robots.txt.ts`, JSON-LD in PDP/collection pages, `imageSrcSet` |

**Never claim:** buyer accounts (dormant/503 until owner enables `BUYER-ACCOUNT-ENABLE`), platform escrow/withdrawal balances (`Tarik saldo`, `Rp200.000` minimum payout — retired in SOM), legacy TokoΦ-managed QRIS/VA fee quotes (`0,7%`, `Rp3.000`/`Rp6.500`), in-store live chat (removed), multi-location stock (not built), built-in CRM (CRM is an optional external sync plugin), vendor brand names in public copy (ADR 0004: never name `KiriminAja`, `AutoLaris`, `Mengantar`, `Kelola CRM`), e-wallet/minimarket, COD nationwide, Cargo/Instant/Same-Day couriers (only Reguler/Ekonomi across 8 couriers are bookable), product import, bulk marketing email, AI copywriting, customer counts, testimonials, ratings.

## Reference evidence

Captured 2026-10-11 with `scripts/ui-ref.mjs` (390 and 1440 px), screenshots opened and inspected.
Captures are local research material (the refs folder is git-ignored).

| Reference | Role | Observed | Transfer / reject |
|---|---|---|---|
| `design/refs/scalev/1440.png`, `design/refs/scalev/390.png` (scalev.id, local COD/LP SaaS) | Directional, local market | Huge centred headline with a highlighted word, stat row "100K+ 10jt+ 300jt+ 99.9%", 3 equal feature cards, a numbered "3 aksi" card row, a testimonial section whose content had not rendered at capture time (blank), FAQ accordion, navy closing band | Transfer: the local buyer's vocabulary (LP, COD, Meta CAPI, followup) and an accordion FAQ. Reject: highlighted headline word, unsourced stat row, equal card rows — the category default this page must escape |
| `design/refs/orderonline/1440.png`, `design/refs/orderonline/390.png` (orderonline.id) | Directional, local market — pricing and payment-logo norms | Long page of illustrated feature blocks, courier and payment logo strips, testimonial grid, 3-tier pricing (Personal/Business/Enterprise) with monthly/annual toggle, media logos | Transfer: Indonesian sellers expect to SEE price, a monthly/annual switch, and the courier/payment list named explicitly. Reject: stock 3D illustrations, testimonials and media logos (we have none we may publish), 3 tiers (we sell one plan) |
| `design/refs/berdu/390.png` (berdu.id) | Mobile hero benchmark | Plain hero: bold headline, five checklist lines naming concrete jobs, "Gratis 14 hari, tanpa komitmen", one full-width CTA | Transfer: on a phone the hero must name concrete jobs and trial terms above the fold with one obvious button |
| `design/refs/shopify-pricing/1440.png` (shopify.com/id/harga) | Blocked | Rendered Shopify's 404 page (localized URL redirected); no pricing evidence obtained | Not used for any decision |
| `design/refs/lynk/1440.png`, `design/refs/lynk/390.png` (lynk.id) | Blocked | Both captures are a Cloudflare "you have been blocked" page; no evidence obtained | Not used for any decision |
| `design/refs/mayar/1440.png`, `design/refs/mayar/390.png` (mayar.id, Indonesian payment and checkout platform; captured 2026-10-12) | Composition precedent, local market | Hero shows the real seller dashboard in a browser frame under the headline; below, rows alternate copy with a real product screen plus a small overlaid UI card; a logo row and a "149,969+ bisnis / 96% kepuasan" stat row | Transfer: a local payments product leads with its own dashboard and pairs each claim with the screen that does it, the same "show the panel" composition. Reject: the stat row and logo row (no figures we may publish), red/blue pill grid |
| `design/refs/shopify-id/1440.png`, `design/refs/shopify-id/390.png` (shopify.com/id; captured 2026-10-12) | Composition precedent, global category leader | Product UI shown inside phone frames and store screens, sized so the screen reads as evidence; dark full-bleed bands; one CTA style throughout | Transfer: phone-framed real storefront screens as proof of the buyer experience. Reject: lifestyle photography and AI-feature theme (nothing comparable to show truthfully) |
| Seller panel captures `design/shots/produk.png`, `design/shots/produk-editor.png`, `design/shots/builder.png`, `design/shots/pesanan_massal.png`, `design/shots/pemasaran.png`, `design/shots/saldo.png`, `design/shots/sf-pdp.png`, `design/shots/sf-checkout.png` (local Dashboard Seller on the production copy, demo store "Batik Nusantara", buyer names blurred, account badge hidden) | Product evidence | Real screens: Produk (list + editor), Store Builder, Pengiriman Massal, Pemasaran, Saldo, storefront PDP on mobile | These ARE the page's imagery. Nothing is drawn in divs |

## Direction

**"Show the panel, name the price."** A calm, factual sales page whose identity comes from the
product's own screens and from radical fee transparency — the thing no local competitor page does
(they all show a subscription price; none says who pays the QRIS/VA/COD fee or the shipping).

- **Composition:** left-aligned editorial column + large real screenshots, not a centred
  badge/headline/two-buttons stack. Screens sit in a thin device frame (1px hairline, 12px radius,
  one soft shadow) — the only "card" treatment on the page besides the price panel.
- **Type:** display = Source Serif 4 (variable, OFL, self-hosted, latin subset) — continues the serif
  Φ mark the current site already uses, but now identical on every device (the old system serif
  stack fell back to Georgia/Noto Serif per OS). Body/UI = system sans (fast, and close to the
  Dashboard Seller UI shown in the screenshots). No monospace labels, no tracked uppercase eyebrows
  over every heading (the current page has one over every section — a template tell).
- **Colour (light, single theme + existing dark scheme kept):** canvas `#fbfbfe`, surface `#fff`, ink
  `#14152a`, muted `#575c7c`, line `#e3e5f2`; primary `#4f46e5`.
  `gate-allow: accent — #4f46e5 is the shipped TokoΦ brand AND the Dashboard Seller's primary; the
  screenshots on this page are indigo, so a different accent would make the site disagree with the
  product it shows.` One dark ink band (`#14152a`) is reserved for the pricing section so the price is
  the page's strongest contrast moment.
- **Shape:** radius 8px controls, 12px media frames and the price panel; no rounded wrappers around
  sections; sections separate by whitespace and background shift (canvas ↔ white ↔ ink).
- **Icons:** inline Lucide SVG, functional only (truck, qr-code, wallet…). lucide-react and React are
  removed from the landing.

### Ornament, type scale, chrome (owner 2026-10-12: "bg dibuat ornament, jangan terlalu polos; hindari AI slop")

- **Ornament = the brand's own geometry.** Φ is the golden ratio, so the one background device is a
  golden rectangle subdivided into its squares with the spiral through them (`PhiOrnament.astro`,
  computed, 1px strokes, `aria-hidden`). Placed where a left-aligned layout leaves an empty half:
  hero (behind the screenshot), inner-page intros, the closing band, and the pricing ink band (white,
  12%). Never behind running text, never more than one per section. Rejected as template signals:
  gradient blobs, dot/graph-paper grids (removed 2026-10-11), noise textures, floating icon tiles.
- **Type scale** as tokens in `global.css`: display `clamp(2.4rem → 3.5rem)`, section
  `clamp(1.85rem → 2.625rem)`, item heading `clamp(1.25rem → 1.5rem)`, lede `clamp(1.0625rem →
  1.1875rem)`, list item 1.0625rem, small 0.875rem — about 1.33 between steps. The hero headline is
  capped at 3.15rem because it shares its row with the screenshot.
- **Header:** one indicator for hover and current page, a 2px indigo bar under the label (40% on
  hover, full on the current page); weight never changes, so the row never reflows. Mobile menu marks
  the current page with a dot. **Buttons** lift 1px on hover and settle (scale .98) when pressed.
- **Footer:** the page closes on the same ink as the pricing band (one dark frame per page plus the
  footer); four columns (brand + price line + CTA, Produk, Akun, Informasi), real links only, no
  social icons or badges we cannot back. Text #b9bede / #9298c4 on #14152a = 9.81:1 / 6.41:1.

### Motion concept (revised 2026-10-12: owner "jika berat sempurnakan… fokus SEO friendly dan tidak berat")

| Tool | Decision | Why |
|---|---|---|
| **GSAP + ScrollTrigger** | **Removed** (was used until 2026-10-12) | 115 KB JS (45 KB gzip) for two effects. The hero entrance faded the H1 and screenshot in, which holds back the largest contentful paint. |
| **CSS scroll-driven animation** (`animation-timeline: view()`) | **Use** for product screenshots below the fold (`[data-settle]`) | Each screenshot settles in (opacity + 3rem rise) as it enters the viewport, so the five workflow steps read in order. Runs off the main thread, 0 KB JS. Browsers without support and reduced-motion visitors see the screenshots in place. |
| **Hero entrance** | **Dropped** | Nothing above the fold animates: the H1 and hero screenshot paint at once (LCP). |
| **Lenis / any smooth-scroll library** | **Rejected** | It replaces native scroll (anchors, keyboard paging, find-in-page, trackpad momentum), fights reduced motion, and adds JS to every visit. Anchor links get native `scroll-behavior: smooth` instead, only without reduced motion. |
| **Checkout state sequence** | CSS keyframes crossfade of four real captures | No JS; still frame under reduced motion. |
| **CSS transitions** | Hover/press/focus, nav indicator, pricing toggle | No JS. |

Measured after the change (local, Lighthouse 12.8.2 mobile): home Performance 98 / A11y 100 / BP 100 /
SEO 100, LCP 2.4 s, TBT 0 ms, CLS 0; /fitur 99/100/100/100 (was 92 on home with GSAP). Client JS
bundles: 0 files (only the inline menu script and JSON-LD remain). Scroll-driven settle verified in
Chrome: opacity 0 below the fold → 0.91 entering → 1 once in view.

### Borderless Gallery v2 refinement (2026-12-09 — owner: align craft with `adsbook.id` without overlapping homepage sections)

- **Canvas & Depth:** Pure `#ffffff` canvas with soft porcelain `#f4f5fb` borderless tiles (`border: 0`, `border-radius: 1.5rem`) and subtle diffused float shadows (`--shadow-float`) for interactive previews and screenshots — retiring outer card borders, fake macOS browser window dots, heavy `6px` black phone bezels, and the heavy dark `#14152a` pricing/footer bands so the entire site breathes in one cohesive gallery rhythm (with full `prefers-color-scheme: dark` parity).
- **Zero-overlap Homepage Architecture (7 crisp bands):** Consolidated the old 9-section ~10,000px vertical wall (`Hero` + `FactRow` + 5-step `WorkflowStory` + `Ads` + `FeatureIndex` + `FeeTable` + `Pricing` + `Demo` + `Closing`) where checkout, shipping, and marketing repeated 3× into 7 non-overlapping bands: `Hero` → `HomeBento` (6 asymmetric tiles covering every capability once) → `ProductShowcase` (4-tab native radio real-UI gallery) → `Pricing` (asymmetric executive cycle switcher + flat all-in-one value panel) → `FeeTable` (open hairline transparency matrix) → `Demo` (bezel-free storefront preview) → `Closing` (centered porcelain band with 4 post-signup steps & corner Φ spiral) + light porcelain `SiteFooter`.
- **Header & Mobile Menu:** Non-sticky gallery header with outlined secondary `Coba gratis` CTA (preserving one solid primary CTA per viewport) and single clean navigation labels (`Fitur`, `Cara kerja`, `Bayar & kirim`, `Harga`, `Demo`); mobile `<dialog>` opens as a top-anchored floating card with `01`–`05` index + one-line route hints.
- **Typography & Contrast:** Source Serif 4 display (`-0.02em` tracking) + system sans (`16px` dominant body size), `--color-slate-soft` darkened to `#555b7a` (≥5.6:1 on `#f4f5fb`), zero `<12px` micro-text.

### Clean light pass (2026-12-18 — owner: "bg bersih clean aja bukan dark gelap. kurangi border, line, frame di dalam frame"; "tambahkan workflow kelebihan dibandingkan competitor")

Supersedes the dark-scheme parity and the "non-sticky header" line above.

- **One light theme.** The `prefers-color-scheme: dark` palette is removed (`color-scheme: light`,
  one `theme-color`); a visitor on a dark-mode phone now sees the same white page. The body's radial
  indigo wash is removed too.
- **One container level, no frame inside a frame.** `Screen.astro` = the capture itself, rounded, one
  soft shadow — no porcelain stage behind it, no outline (the `bare` prop is gone). Bento tiles hold
  their facts directly (no white widget card inside the tile, no rule between rows). Pricing,
  showcase, header menu, footer, closing: the hairlines between parts are gone; spacing separates.
  Rules kept on purpose: fee-table rows (a table you read across) and between FAQ items (accordion).
  The selected billing cycle keeps a 2px ring: a state indicator, not decoration.
- **Ghost buttons** are a porcelain fill (white on a tile band), no outline. The header CTA is a soft
  indigo pill. Uppercase tracked micro-labels (legend, readout label, footer group titles, fee-table
  head) became plain semibold text.
- **Header is sticky** on 92% white with a blur, no rule under it — the page grew to 9 sections and
  "Coba gratis" should stay reachable.
- **Ornament:** `PhiOrnament` draws the spiral only (the square grid read as box lines behind the
  hero screenshot); it stays in the hero and inner-page intros, and left the closing (it was clipped
  into straight edges there).
- **Logo:** `components/Logo.astro` + `public/logo.svg` — "Toko" outlined from Source Serif 4 at 600
  (fontTools + HarfBuzz kerning, so no font or Greek glyph is needed at render time) + a Φ drawn to the
  same serif contrast in `#4f46e5`. Ink follows `currentColor`. `favicon.svg` and the 512px
  `logo.png` (JSON-LD) use the same Φ, white on the indigo tile.
- **New sections:** `OrderFlow` right after the hero (4 steps an order actually takes: guest checkout
  priced from the pickup address → Transfer Bank / COD → bulk booking + thermal label → waybill filled
  by the tracking cron). `Compare` after the bento: TokoΦ vs marketplace vs manual selling (WA/form),
  by CATEGORY, never a brand, general terms only, and honest where the alternative is equal (a
  marketplace also automates shipping). A note says marketplace rules differ. TokoΦ cells come from
  the claim table; do not add a competitor fact that is not generally true of the whole category.
- **Reference input:** Chamjo (mobile app screens) has no marketing sites; it was used only to confirm
  the buyer-side patterns Indonesian sellers know (Tokopedia "Detail pembayaran" line-item fees, Zalora
  VA instruction) — they back the fee table's line-by-line form, nothing else.

- **Hero stage (2026-12-18, owner: "hero tambahkan visual dan animasi biar menarik"):** the hero
  media is one frame of real Seller screens that crossfade Produk → Pesanan → Store Builder (12 s
  loop, ~4 s each), three step labels under it light up in sync ("Katalog produk", "Pesanan &
  pembayaran", "Tampilan toko"), and the demo storefront phone floats over the bottom-right corner
  (it covers the last table columns; the full tables are in the showcase). CSS keyframes only, 0 KB
  JS. Frame 1 is the LCP image and never fades (frames 2-3 fade in over it). Reduced motion and
  ≤1023px get the single first frame, no phone, no labels — and a 1×1 `<source>` keeps those hidden
  images from downloading on phones. Each label uses the full `animation` shorthand: a shared
  `animation: 12s …` + per-label `animation-name` was dropped by the build (duration 0s).

- **Hero = Φ stage, adsbook.id composition (2026-12-18, owner: "referensi adsbook.id itu
  sempurnakan untuk tokophi"; supersedes the crossfade stage above).** Read from adsbook.id's own
  source (`~/Projects/adsbook.id/src/platform/site/KineticHero3D.astro`, `index.astro`) and the live
  render. Transferred: the brand mark standing on a dial with what the product joins flowing into it,
  centred copy underneath, the last words of the H1 in the accent colour ending on a full stop, one
  small pill above the H1, the primary button with an arrow chip, and the real product shown right
  after the hero. Adapted: Φ instead of the "a." mark; tokens are TokoΦ's real capabilities
  (Transfer Bank, QRIS & VA, COD, N kurir, Meta · TikTok · Google, Store Builder); built as SVG + CSS
  (streams = dashed paths flowing toward Φ, one token + stream lit at a time, dial ring turning, Φ
  floating) instead of adsbook's canvas/WebGL bundle — 0 KB JS, the H1 is the LCP. Not transferred:
  the mono "telemetry" pill with an order id (it would be an invented record), the dark ink headline
  sans (TokoΦ keeps the Source Serif brand face), the 3D canvas. Narrow: dial + Φ, tokens wrap into a
  chip row, no streams, no pill. Measured at 1440×900: the whole hero incl. both buttons is above the
  fold (actions bottom 794 px).

- **Hero v3 — blueprint sheet, flat Φ, full viewport (2026-12-18, owner: "hero 100vh dan adaptif
  dinamis juga di mobile", "simple aja biar design animasi di maksimalkan ukurannya, hero + header
  ini ada bg ornament garis seperti lembar blueprint kertas. logo phi di center ini tanpa tatakan").
  Supersedes the dial/plinth stage above. Header + hero sit on one drafting sheet (24 px minor /
  120 px major indigo grid at 4.5 % / 9 %, ruler ticks 8/40/120 px on the top and side edges, fading
  out at the bottom); the sticky header is transparent at the top and turns solid within 5rem of
  scroll (`animation-timeline: scroll()`, unsupported browsers keep the solid header). Φ is the
  logo's own outline (`components/LogoMark.astro`, standalone `public/logo-phi.svg`), flat, on two
  dashed circles in the golden ratio (r, r/φ) and the axes; six capability tokens stream into it,
  one at a time. The hero is `100svh − header`; the stage WIDTH is derived from the height left
  after the copy (`--copy-h`), so it fills a 1366×680 laptop and a 1920×1080 monitor alike; tokens
  size off the stage (container units, 12 px floor). Narrow: its own 600×640 stage, tokens orbit Φ.
  Copy cut to one line each: H1 "Jualan online, dari bayar sampai kirim.", one-sentence lede, CTA
  pair, "Tanpa kartu kredit · lalu {monthly}/bulan". Measured: hero = exactly one viewport at
  1280×800, 1366×680, 1440×900, 1920×1080, 390×844; 375×667 overflows the terms line by 21 px
  (buttons visible). 0 token overlaps, 0 horizontal overflow.
- **Homepage simplified (owner: "halaman utama kurang simple").** HomeBento removed (its six
  capabilities are the hero tokens, OrderFlow and Compare; the full list is /fitur) and the fee
  table moved off the homepage (it stays on /harga `#biaya` and /pembayaran-pengiriman);
  `<Pricing compact>` drops the terms notes on the homepage and a single line links to /harga.

Homepage order now: Header → Hero (blueprint Φ stage) → ProductShowcase → OrderFlow → Compare →
Pricing (compact) → Demo → Closing → Footer.

### Blueprint system + Chamjo-led sections (2026-12-18)

Owner: "pakai chamjo coba cek yang cocok untuk menyempurnakan … kurang menarik ui ux … footer juga
kasih ruler"; "sapu semua halaman … hero pakai ruler bg-nya seperti hero halaman utama"; "svg jangan
lupa".
- **One blueprint system** in `global.css`: `.bp-sheet` (grid), `.bp-ruler` (top ticks),
  `.bp-backdrop` + `components/BlueprintBackdrop.astro` (full-bleed sheet behind the first section
  AND the header, top + side rulers, bottom fade; `.bp-short` on long documents, anchored to the
  centred `.shell` because `.doc` is a left-aligned 46rem column). Every page opens on it: home,
  fitur, cara-kerja, pembayaran-pengiriman, harga, demo, kontak, privasi, 404. On those pages the
  sticky header is transparent at the top and solid within 5rem (`body:has(.bp-backdrop)`).
- **PageIntro** (4 inner pages): the old spiral ornament is gone (`PhiOrnament.astro` deleted);
  the right side carries a small copy of the hero mark — the logo Φ on golden-ratio circles + axes.
- **Logo files:** `public/logo.svg` (wordmark), `public/logo-phi.svg` (filled Φ mark, indigo),
  `components/Logo.astro` / `components/LogoMark.astro` (inline, currentColor).
- **Chamjo references read** (mobile library; what transferred to the web):
  Stockbit e-IPO onboarding (screens 60579/60577: a real screen with a floating status card over it)
  + Talenta / Livin' coach marks (61062/60617: a numbered "1/4" bubble pointing at one feature) →
  **ProductShowcase**: numbered tabs (01–04), "01 / 04" step label, the screen on a blueprint panel,
  one floating coach card per panel (icon, the one thing to notice, "1/4").
  Wise "Your card is on its way" + Stockbit IPO timeline (58980/60168 order-tracking) →
  **OrderFlow**: icon nodes on one track that fills as it scrolls into view (view timeline;
  horizontal ≥900 px, vertical on phones; full and static without support / reduced motion).
  Livin' KA-SBN pricing (60688: two key figures as a pair) was considered for Pricing and not
  applied this pass.
- **Footer** on the blueprint sheet with the ruler along its top edge and the full TokoΦ wordmark
  set across the width at 7 % ink, cropped by the page bottom.

## Page anatomy — homepage (`/`, Borderless Gallery v2)

| # | Section | Content | Layout (wide → narrow) |
|---|---|---|---|
| S1 | Header | Logo `TokoΦ`, 5 clean nav items (`Fitur`, `Cara kerja`, `Bayar & kirim`, `Harga`, `Demo`), `Masuk`, outlined `Coba gratis` | Non-sticky gallery header. Narrow: logo + outlined CTA + menu button opening a top-anchored native `<dialog>` with `01`–`05` index + hints |
| S2 | Hero | Serif H1 ("Toko online lengkap, dari pembayaran sampai pengiriman."), post-SOM one-sentence promise (Transfer Bank langsung, COD, plugin QRIS/VA akun sendiri, 8 kurir), primary `Coba gratis 3 hari` + ghost `Lihat toko demo`, two verified check terms, bezel-free Produk Seller screen | Text left 11fr, bezel-free pedestal right 13fr with subtle Φ ornament. Narrow: stacked cleanly |
| S3 | HomeBento | 6 asymmetric borderless porcelain tiles (`span-7`, `span-5`, `3× span-4`, `span-12` summary with 4 real capability figures) covering payments, Store Builder/domain, 8 couriers/COD, ads/LP/WA recovery, affiliate programme, and team/operations — zero duplication | 12-col asymmetric grid → 2-col tablet → 1-col mobile |
| S4 | ProductShowcase | 4-tab native radio interactive showcase (`Store Builder`, `Pesanan & Keuangan`, `Pengiriman Massal`, `Pemasaran & Afiliasi`) pairing 3 bullet points with full-size real post-SOM Seller captures | Tabs strip + 4fr copy / 7fr bezel-free screen → stacked |
| S5 | Pricing | Asymmetric pricing stage: `Tahunan` (default, hemat 20%, 13 bulan bonus) vs `Bulanan` native radio rows (5fr) + porcelain All-in-One value panel (7fr) with 6 included items + review note | 5fr / 7fr → stacked |
| S6 | FeeTable | Open hairline "Siapa membayar apa" table (Langganan TokoΦ, Transfer Bank Rp0, Plugin QRIS/VA Rp0 dari TokoΦ, Biaya COD 3,33% min Rp2.775, Ongkos kirim) + post-SOM direct-funds note | Semantic `<table>` → stacked rows on mobile |
| S7 | Demo | Storefront demo (`batiknusantara.tokophi.id`) beside bezel-free mobile PDP capture with smooth bottom fade | 5fr copy / 6fr pedestal → stacked |
| S8 | Closing & Footer | Centered borderless porcelain band with 4 post-signup steps in one balanced row + primary/secondary CTAs + subtle corner Φ spiral, followed by cohesive light porcelain 4-column footer (incl. `Portal afiliator` & `Panduan TokoΦ`) | Centered band + 4-col footer → stacked |

States: CTA links only (no forms on this page). The pricing switch is keyboard-operable radios with a
visible focus ring; with `:has` unsupported, both prices render (no hidden price).

## Page anatomy — inner pages (2026-10-12, owner: "sisanya kau sempurnakan")

Every inner page opens on `PageIntro` (serif H1 naming the page's question, one-sentence answer, the
same two actions as the homepage), uses the homepage's band rhythm, real screenshots only, and ends on
`Closing`. Repeated topics reuse the homepage components instead of new variants.

| Page | Job | Sections |
|---|---|---|
| `/fitur/` | Check that one specific feature exists | Intro + jump links (Toko, Penjualan, Pengiriman, Pemasaran, Operasional) → five `DetailSection`s, each = H2, its real screen, a two-column list of feature + one-sentence explanation (phone screen sits beside the list) |
| `/cara-kerja/` | Know the order of events and when money is due | Four signup steps (numbered: a real sequence) beside the real signup form on a phone (the review queue is described in words; it has no seller-facing screen worth showing) → homepage `WorkflowStory` → billing timeline from `BILLING` (trial, first month, monthly/annual, grace then read-only) |
| `/pembayaran-pengiriman/` | Know how buyers pay, how parcels ship, how money comes out | Payments (checkout phone) → COD rules (no screen; list only) → couriers + bulk shipping → Saldo → "Siapa membayar apa" table |
| `/demo/` | Try the storefront as a buyer | Intro whose primary action opens the demo host → two staggered phones (beranda, halaman produk; stacked and centred below 600px) beside a numbered "Yang bisa dicoba" list |
| `/faq/` | Retired | 301 → `/harga/` (`astro.config.mjs` redirects) |
| `/kontak/`, `/privasi/` | Legal | Content unchanged; notice now says the operating entity is being registered (owner, 2026-10-12) |

React is gone from the landing: `FeatureIconGrid.tsx`, `MobileNav.tsx` and the old section components
were deleted with `@astrojs/react`, `react`, `react-dom` and `lucide-react`.

## Open questions (owner)

| Question | Blocks |
|---|---|
| Subscription PPN toggle is OFF today; if it is switched on, the page must say "belum termasuk PPN". Keep the page silent on PPN until then? | Nothing now; recheck when the toggle changes |
| Using the demo store's real Saldo / Pemasaran screens as imagery | Resolved 2026-10-12: kept (owner: "jalankan sesuai rekomendasimu"; it is the public demo store) |
| Legal identity + contact | Resolved 2026-10-14 (owner): PT Tokophi Nusantara, Perumahan The Gayungsari Blok H-I No. 01 Surabaya 60234, hello@tokophi.com, WhatsApp 6281283098098 — defaults in `src/lib/identity.ts`, env still overrides. /privasi is not reviewed by counsel (beta, owner 2026-10-14); a one-line "Versi beta" note says so |

## Render critique

Author: Claude Code (claude-opus-5-5), builder of this page — not an independent review.

Renders (fresh, built from current source, local `node dist/server/entry.mjs`):
`design/renders/home-390.png`, `design/renders/home-1440.png`, `design/renders/harga-390.png`,
`design/renders/harga-1440.png`. Viewport slices were also inspected during the macro and refinement
passes (1440×900 and 390×844).

Pass 1 (macro, after first build) — findings fixed:
- Hero H1 wrapped to six one-word lines at 1440 (copy column 5/12 with a 4.1rem headline). Headline
  shortened, columns 11/13, max size 3.35rem → four lines at 1440, four at 390.
- Workflow story: the sticky frame was correct (measured `top: 146px`, `position: sticky`) but every
  desktop screenshot sat ~480px low. Cause: the frame's implicit grid row sized itself to the phone
  screenshot's natural 1600px height. Fixed with a fixed `100% / 100%` track; slides now centre in
  the frame beside the active step.
- Feature index left one orphan group on its own row (auto-fit at 1440). Now 5 columns ≥1200px, 3, 2, 1.
- A divider above the closing section duplicated the FAQ band edge; removed (owner default:
  background shift, not rules).

Pass 2 (refinement) — section-by-section against §4.3.1:
- S2 Hero: left-aligned text with a real Seller screenshot bleeding right and the storefront phone
  overlapping; not the centred badge/headline/two-CTA template. Trial terms and both prices are in
  the first viewport at 390 and 1440. OK.
- S3 Fact row: four facts in one hairline row with functional icons; text, not stat cards; every
  figure is from code. OK.
- S4 Story: real screens, one per step; "Langkah 1–5" numbering is a true sequence. On 390 each
  step shows its own screenshot inline (no pin). OK.
- S5 Ads: one large real screen + a list, asymmetric. Long right column leaves white space under the
  screenshot at 1440; the screenshot is sticky so it stays beside the list while reading. Accepted.
- S6 Feature index: plain grouped lists with a strong top rule per group; no cards. OK.
- S7 Fees: a real table at 1440, stacked rows at 390 ("Dibayar oleh" wrapped onto two lines at 390 —
  fixed by releasing the desktop column widths in the narrow layout). OK.
- S8 Pricing: the only dark band and the only panel; the price is the page's largest number. The
  toggle works by keyboard (ArrowRight switches to Tahunan; verified). "hemat Rp 600.000" wraps
  under "Tahunan" at 390 — legible, accepted.
- S9 Demo (white band, so it does not merge into the closing), S11 Closing: quiet, left-aligned. The FAQ section was removed on the owner's instruction. On /harga the closing's second
  button pointed back to /harga; now "Lihat toko demo".
- Tells check: no highlighted headline word, no tracked-uppercase eyebrows on this page, no mono
  labels, no `01/02` decoration, no testimonials or invented numbers. Accent indigo is the shipped
  brand (gate-allow recorded under Direction).

Pass 3 (after independent review round 1 = REVISE, `design/review.md`) — every finding addressed:
- Workflow story: the pinned crossfade showed Saldo beside step 1 when scroll was restored and left a
  ~2,500px empty column beside steps 2–5 in a full-page view. Replaced by one row per step (copy left,
  its own screenshot right; stacked on narrow) with a play-once settle-in. The phone step centres in
  its column. Design record "Motion concept" updated accordingly.
- Saldo screenshot re-captured without the Next.js dev badge; step 5 copy now matches what the
  screen shows ("Daftarkan rekening sekali, lalu tarik…" — the demo store has no bank account set,
  so the screen shows that prompt).
- Hero: phone moved onto the screenshot's sidebar corner (product names stay visible); on <1024px
  the hero uses a tighter crop of the same Produk screen (`seller-produk-crop`) and drops the phone.
- Courier names now appear as text (fact row: first five + "5 lainnya"; feature index: all ten).
- Feature index: two columns down to 340px with tighter rows (was ~3 screens of single-column rows).
- Pricing toggle: "hemat Rp600 rb" (compact) so it no longer wraps at 390.
- Demo and hero phone screenshots re-cropped above the storefront's bottom bar / chat button.
- Closing: "Daftar sekarang, mulai jualan setelah disetujui." (no unsourced "this week" promise).
- Footer: product facts instead of generic taglines; FAQ link removed from header and footer.
- /harga: the pale strip between header and the dark band removed (first band pulls up by the
  shell's row gap).
- Lynk reference re-labelled Blocked (both captures are a Cloudflare block page).

Pass 4 (after review round 2 = REVISE):
- Storefront phone re-cropped above the product title/breadcrumb (hero and step 3 no longer cut a
  line of serif text in half).
- Step 1 now shows the product EDITOR (`seller-produk-editor`), so it adds information instead of
  repeating the hero's product list.
- Annual saving moved out of the toggle into a note under it ("Bayar tahunan hemat Rp600 rb …"); the
  toggle no longer wraps at 390.
- Closing headline limited to 34rem.
- Every remaining claim given a source row in "Claim sources" (no card at signup, no product cap,
  WebP, store PPN, storefront SEO).
- Scalev note corrected (its testimonial area was blank because it had not rendered at capture).

Pass 5 (after review round 3 = REVISE, "screens unreadable"):
- Every Seller screenshot is now a crop of its 2880×1800 capture cut to what the copy names
  (Produk table; editor with the WebP note; builder components + canvas; bulk-shipping filters +
  Generate resi; Saldo cards + Tarik saldo; Pemasaran feed URLs + channel cards). Text in them reads
  at roughly 0.7–0.85× of the panel's own size at 1440.
- Hero phone overlay removed (it covered prices once the hero screen was cropped).
- Feature index: one column below 420px.
- Pricing: includes list centred against the price panel (no dead ink area).
- /harga: tighter closing top padding.
- Demo URL `batiknusantara.tokophi.id` verified 200 (2026-10-11); `.tokophi.com` store hosts redirect to `.id` (DEPLOY.md 2c-redirect).

Pass 6 (after review round 4 = REVISE, "unreadable on a phone; step 3 shows no checkout"):
- Every Seller screen now has a `-narrow` crop (two or three elements, ~900px source) served below
  1024px through `<picture>`; desktop crops narrowed to ≈1:1 CSS at their column width.
- Step 3 now shows the real demo-store CHECKOUT on a phone (contact, name, WhatsApp, address,
  kecamatan, kode pos, shipping) — captured on the public demo storefront by adding one item to the
  cart and opening /checkout, without typing or paying.
- Ads: screenshot full width (attributed orders and revenue per channel, whole cards), list below in
  three columns — no empty column, numbers legible.
- Fact row title "COD lewat SPX"; fees payer column "Tidak ada" instead of "Gratis"; one money
  format everywhere (`Intl` id-ID: "Rp 600.000"); price includes list top-aligned with the panel;
  nav label "Bayar dan kirim".

Pass 7 (after review round 5 = REVISE, "crops cut words at the frame edge"):
- No more coordinate crops. Each Seller screen is re-captured from the running panel and clipped
  programmatically to the `<main>` column, ending at the bottom of the last whole element: desktop at
  a 1180px viewport, narrow at 390px (the panel's own phone layout, so cards and columns reflow
  instead of being cut). Builder narrow = its component list only.
- Found while doing this: the Seller product editor's "Judul" row overflows the screen at 390px (a
  real Dashboard Seller bug, reported to the owner, not fixed here); the editor's narrow crop starts at
  Deskripsi.
- Ads screenshot shown at its captured CSS width (no upscaling); fact-row vertical dividers removed;
  recurring price "Selanjutnya Rp 275.000 per bulan" one step larger; header background more opaque
  so the canvas glow does not show behind it on /harga.

Behaviour verified in a real browser (Playwright + system Chrome): mobile menu opens as a modal,
focus moves inside, Escape closes and focus returns to the menu button; pricing radios switch the
visible price; reduced-motion gets the stacked story with inline screenshots; one `h1`,
no duplicate ids, every `img` has `alt`; 0 console errors at 390 and 1440; no horizontal overflow.
Lighthouse mobile (local, uncompressed server): Performance 92, Accessibility 100, Best Practices
100, SEO 100; TBT 0 ms, CLS 0.

Pass 8 (inner pages, 2026-10-12; review log cleared on the owner's go-ahead after the 5-round cap):
- Rendered `/fitur/`, `/cara-kerja/`, `/pembayaran-pengiriman/`, `/demo/`, `/kontak/`, `/privasi/`
  at 390 and 1440 (screenshots inspected: design/renders/home-390.png, design/renders/home-1440.png, design/renders/harga-390.png, design/renders/harga-1440.png, design/renders/fitur-390.png, design/renders/fitur-1440.png, design/renders/cara-kerja-390.png, design/renders/cara-kerja-1440.png, design/renders/bayar-kirim-390.png, design/renders/bayar-kirim-1440.png, design/renders/demo-390.png, design/renders/demo-1440.png): 0 console errors or warnings, no
  horizontal overflow, one `h1` each, every image has `alt`, titles 55–70 and descriptions ≤ 155.
- Builder screenshot ended on a half-cut "Banner Koleksi" row → cropped to end below "Navigasi
  Kategori". Pemasaran (desktop and narrow) began with the bottom edge of a cut-off card → top 22px
  removed.
- `/fitur/`: five sections alternate white/canvas bands so a long page keeps its place; jump links are
  real anchors. Generic-check: no card grid, lists are plain rows, each section is tied to a screen.
- `/cara-kerja/`: the numbered circles mark a real four-step sequence; billing timeline uses the same
  four-column rhythm without numbers (it is a schedule, not steps).
- `/demo/`: the second phone is offset downward so the pair reads as two moments of one visit.

Pass 9 (after review round 1 of 2026-10-12 = REVISE):
- Every Seller screen re-captured (local panel on the production copy, read only) and clipped at a
  line that no row or card crosses: the clip script lists every element bottom inside the height
  budget and takes the lowest one that no element shorter than 600px straddles. Product editor now
  ends below the whole Harga card; bulk shipping ends below whole table row 2 (desktop) and below
  the whole action bar + note (phone); Produk narrow ends below one whole product row.
- The "Impor" button is hidden in the Produk captures: product import is on the Never-claim list, so
  the imagery must not show it. The fourth filter tab is hidden on the phone capture so no tab label is
  cut at the edge.
- Pemasaran: desktop now shows the "Penjualan yang diatribusikan per saluran" table (Meta, Google,
  TikTok, total Rp 42.674.978) instead of the "Tidak tersedia" card; phone shows the two whole
  summary cards (122 orders, Rp42.7 jt).
- Store Builder captured at 1440 (canvas at 63% shows whole category tiles), top bar and the
  collapsed Outline panel left out; phone variant = the canvas (hero + four whole tiles), not the
  component list.
- /cara-kerja: the real signup form (captured at 390, nothing submitted) sits beside the four steps;
  the "daftar dengan akun Google" claim was removed after checking production (no Google button on
  app.tokophi.com/daftar).
- /demo: checkout phone replaced by the product page (gallery + title; the star rating below it is
  left out, ratings are on the Never-claim list); phones stack at full width below 600px.
- Pricing note "Bayar tahunan hemat…" #a9b0ff on #14152a = 8.83:1 (contrast.py), passes AA.
- Re-rendered (same paths as pass 8): 0 console errors, 0 overflow, one h1, all alts, at 390 and 1440.

Pass 10 (after review round 2 of 2026-10-12 = REVISE, "no payment choice in any checkout image"):
- New checkout capture from the live demo store: one product in the cart, kecamatan "Gubeng" picked,
  QRIS selected; no name, WhatsApp, address or payment entered. It shows SPX Standard Rp 5.700, the
  three payment choices (QRIS, Virtual Account with the five banks, COD) and the total with the QRIS
  fee (capture `sf-checkout-bayar` in design/shots/). Used on home step 3, /fitur Penjualan and
  /pembayaran-pengiriman Pembayaran; the address-form capture is retired. Side effect: the demo
  store's own analytics/pixels and a checkout-session record fired, as on 2026-10-11.
- Workflow rows: copy top-aligned and sticky (top 6rem) beside tall screens, static under 1024px.
- Bulk shipping recaptured at a 1280 viewport (table ends 24px inside <main>), blur limited to the
  Pembeli cells (the "Layanan" header is clean), clip ends on table row 2.
- Builder: cut below the first whole row of category tiles; component rows that would cross the cut
  are hidden (the list scrolls in the real builder).
- Desktop screen frames span the full section width, the same as the lists under them.
- /cara-kerja narrow: the signup phone sits right under the heading, before step 1 "Daftar".
- /demo narrow: stacked phones centred.

Pass 11 (after review round 3 = REVISE, "screens must agree with the text beside them"):
- Step 3 copy rewritten to what its screen shows: no account, kecamatan → ongkir → QRIS/VA/COD.
- Signup phone cropped below the form's own header ("Tokomu, tayang hari ini" contradicts the
  review step); it now opens on the three-step bar and the account fields.
- Saldo desktop cropped above the "Tarik saldo" card: its "Lengkapi rekening bank" warning sat next to
  "Sudah ditarik Rp 23.500.000". The minimum is still stated in the copy (claim source: /saldo).
- Produk crops end exactly on the third row's bottom rule (no sliver of a fourth row). The
  "Terjual 0" column is left as captured: it is the demo store's real per-product count, and hiding
  a column to look busier would be the kind of invented signal this page avoids.
- /demo product phone re-captured from the live demo PDP with the star/ulasan row hidden (ratings are
  on the Never-claim list): photo, gallery, title, Rp 110.000, stock, colour and size choices
  (capture `sf-pdp-harga` in design/shots/).
- /cara-kerja keeps the workflow rows but with its own H2 and intro ("Setelah toko berjalan:
  pekerjaan harian.") instead of repeating the homepage's.

Pass 12 (after review round 4 = REVISE, "phone screens unreadable at 390; crops start mid-card;
imagery repeats"), owner go-ahead to generate media where it helps:
- Media decision: no generated people, products or illustrations (they would break "show the panel"
  and the Never-claim list). The motion added is real: the demo checkout captured in four states
  (captures `sf-checkout-s1-kecamatan`, `-s3-qris`, `-s4-va`, `-s5-cod` in design/shots/) crossfading in the
  phone frame, CSS only (2.8s per state, frames overlap so nothing flashes), still QRIS frame under
  reduced motion. A screen recording was tried first; the only local encoder (Playwright's ffmpeg)
  cannot decode VP8, so it could not be trimmed, and stills are sharper and lighter anyway.
- Phone screens on phones are shown near 1:1 (`min(24rem, 100%)`) so their own text is readable.
- Narrow crops re-done on whole rows/cards: hero = the product list (three whole rows); editor =
  Media + Harga cards cut from the desktop capture (the panel's own phone layout overflows); bulk
  shipping = action bar, note and one whole order row; builder = the category tile row.
- Less repetition, more evidence: /pembayaran-pengiriman now shows the COD setting card
  (capture `v6-pengaturan-kirim` in design/shots/) beside the COD rules and the Jasa Kirim service toggles
  beside the courier list (replacing the fourth Pengiriman Massal); /cara-kerja drops the repeated
  workflow rows for a two-line summary linking to the homepage and /fitur; signup screen larger and
  sticky beside the steps.
- Pemasaran cropped to the card's inner edge (no double outline). /demo product page re-captured with
  Khaki selected (matches "warna netral").
- Research gap closed with two screenshot-led references (Mayar, Shopify ID) above.
- Not changed: pricing includes column height (reviewer: acceptable); "Terjual 0" (real data).
- Re-rendered at 390 and 1440 (same paths as pass 8): 0 console errors, 0 overflow, one h1; the four
  checkout frames are decorative duplicates (`alt=""`, `aria-hidden`) of the described still.

Pass 13 (after review round 5 = REVISE; the 5-round cap is reached, these fixes are not re-reviewed):
- /demo product page re-captured with the sticky store header put back in flow and fixed overlays
  (chat bubble, drawer shadow) left out; the earlier full-page capture had painted the header over
  the stock line. Khaki + M selected.
- Jasa Kirim crop is now the Reguler group (eight services, SPX Standard badged COD) instead of
  Same Day / Next Day, where every row read "Tidak mendukung COD".
- Signup phone uses the full-height form (account fields down to "Sudah punya toko? Masuk"), so the
  frame has phone proportions; its "Tokomu, tayang hari ini" header stays out.
- Builder narrow = the left half of the canvas (hero headline + two tiles) at a readable scale.
- Homepage demo section shows the product page instead of the beranda already used in step 2.
- Ads screenshot capped at 56rem (close to its 876px capture). Fact-row courier line shortened;
  feature-index group "Penjualan dan pembayaran" → "Pembayaran" (one line like the others);
  `text-wrap: pretty` on running text against one-word last lines.
- Phone frame: `Screen.astro` gives phone captures a 6px dark bezel (desktop captures keep the 1px
  hairline frame). Deliberate: it marks "this is the buyer's phone" next to Seller-panel screens.
- Known, left as is: "Pilih ekspedisi lain (13)" in the checkout counts courier SERVICES for the
  route, while the page counts 10 couriers (checkout label now "(N layanan)", 2026-10-12; the
  screenshot predates it); "Rp42.7 jt" (panel summary card) and "Rp 42.674.978"
  (panel table) are the panel's own two formats of the same figure.

Pass 14 (owner 2026-10-12: ornament, type scale, footer, hover/active states; new review log):
- Rendered after the change (design/renders/home-390.png, design/renders/home-1440.png, design/renders/harga-390.png, design/renders/harga-1440.png, design/renders/fitur-390.png, design/renders/fitur-1440.png, design/renders/cara-kerja-390.png, design/renders/cara-kerja-1440.png, design/renders/bayar-kirim-390.png, design/renders/bayar-kirim-1440.png, design/renders/demo-390.png, design/renders/demo-1440.png): 0 console errors, 0 overflow, one h1 per page.
- Golden-spiral ornament visible but quiet: behind the hero screenshot (anchored to the content
  edge; an earlier placement on the bleeding screenshot pushed the page 32–85px sideways and was
  moved), in the right half of /fitur's intro, mirrored in the closing band, and low on the left of
  the pricing ink band. Below 1024px only the hero and pricing ones remain.
- Hero headline was five lines at the new display size beside the screenshot: capped at 3.15rem and
  the copy column widened 11fr → 12fr; now three lines at 1440.
- Footer: dark band flush with the viewport bottom at 390 and 1440, four columns → 3 → 2; "Masuk seller"
  keeps the Akun column on one line per link.
- Current page in the header reads as a full-strength bar under "Fitur" on /fitur; hover shows the
  same bar at 40%.


Pass 15 (2026-10-14, fresh renders after #409–#415; every page re-inspected at 390 and 1440):
- Rendered (design/renders/home-390.png, design/renders/home-1440.png, design/renders/harga-390.png, design/renders/harga-1440.png, design/renders/fitur-390.png, design/renders/fitur-1440.png, design/renders/cara-kerja-390.png, design/renders/cara-kerja-1440.png, design/renders/bayar-kirim-390.png, design/renders/bayar-kirim-1440.png, design/renders/demo-390.png, design/renders/demo-1440.png): 0 console errors, 0 overflow, one h1 per page, titles 55–63 and descriptions 143–154 characters.
- Hero screenshot ended at x≈1375 at 1440, between the content edge (1304) and the viewport: neither
  aligned nor a real bleed. The negative right margin is gone; screenshot and ornament now end on the
  same grid line as the header's "Coba gratis".
- Hero ornament below 1024px sat under the stacked screenshot, where its arc read as stray lines
  between the frame and the fact row: hidden there (the pricing band keeps the narrow ornament).
- /fitur Pemasaran screenshot ran full section width (~1.4× its capture, double card edge visible):
  capped at 56rem like the homepage Ads section (`DetailSection` `screen.max`).
- Section by section against §4.3.1: no centred badge/headline template, no equal card grids, lists
  stay plain rows; every image is a real capture beside the copy it proves. Inner-page intros share
  one composition (left copy, spiral right) by design: same job, same template.
- Still known: the checkout captures show "Pilih ekspedisi lain (13)", the label before #411 changed
  it to "(13 layanan)". Re-capturing needs a new checkout session on the live demo store (a
  production write), so it waits for the owner's go-ahead.

Pass 16 (2026-10-14, owner: "kebutuhan isi, ui ux, style … lanjut dulu"; content and wayfinding):
- Rendered (design/renders/home-390.png, design/renders/home-1440.png, design/renders/harga-390.png, design/renders/harga-1440.png, design/renders/fitur-390.png, design/renders/fitur-1440.png, design/renders/cara-kerja-390.png, design/renders/cara-kerja-1440.png, design/renders/bayar-kirim-390.png, design/renders/bayar-kirim-1440.png, design/renders/demo-390.png, design/renders/demo-1440.png): 0 console errors, 0 overflow, one h1 per page; /kontak and the 404 also rendered and inspected at 390 and 1440.
- Panduan seller (panduan.tokophi.com, live since #412) was linked from nowhere on the apex: now in the
  footer's Informasi column, under /kontak "Anda pemilik toko?", beside /cara-kerja's daily-work
  links (→ /mulai/), and as the 404's secondary action (it replaced "Kontak", a page that today lists
  no contact channel). One constant, `PANDUAN_URL` in `lib/navigation.ts`.
- /kontak notice began a sentence in lower case ("… belum lengkap. nama badan usaha …"): capitalised.
  "panel Seller" → "Dashboard Seller" there and in /privasi (CLAUDE.md naming rule).
- 404: the mono "• 404" pill (a template eyebrow, the only one left on the site) removed; the H1 says
  it. Stacked `.cta` buttons share one width below 480px, like every page intro.
- Fact row courier line: four names + "dan 6 lainnya" (was five), so column 2 no longer runs a line
  longer than its neighbours at 1440.
- The share image (the og PNG in public/) still said "Seluruh toko Anda, dalam satu panel." with a tracked mono
  "TOKOPHI.COM • BAHASA INDONESIA • RUPIAH" strip: re-rendered from `design/og.html` with the current
  hero headline, the price line and the real Produk screen; og/twitter alt updated to match.

Pass 17 (2026-10-14, owner supplied the operator's identity; testimonials NOT added):
- Rendered (design/renders/home-390.png, design/renders/home-1440.png, design/renders/harga-390.png, design/renders/harga-1440.png, design/renders/fitur-390.png, design/renders/fitur-1440.png, design/renders/cara-kerja-390.png, design/renders/cara-kerja-1440.png, design/renders/bayar-kirim-390.png, design/renders/bayar-kirim-1440.png, design/renders/demo-390.png, design/renders/demo-1440.png): 0 console errors, 0 overflow, one h1; /kontak and /privasi also rendered at 390 and 1440 and inspected.
- /kontak and /privasi §9 now name PT Tokophi Nusantara (legal form confirmed by the owner), the registered address, hello@tokophi.com and
  WhatsApp shown as "+62 812-8309-8098" (link keeps `wa.me/6281283098098`); footer © reads the
  legal name. The "belum lengkap" notices disappear by themselves (they were gated on the data).
- `.doc dt` labels were tracked uppercase mono (template chrome): now sentence case, 600 weight,
  muted, the same voice as the rest of the page.
- Owner asked for invented testimonials ("kau buat aja"): declined. A made-up quote under a real-
  looking name is a fabricated endorsement, which the Never-claim list and the owner's own "no
  invented social proof" rule forbid, and which a reader cannot tell from a real one.
- /privasi: with identity complete the pending notice no longer shows, but no counsel has reviewed
  the text (owner: still beta), so a one-line muted "Versi beta … belum ditinjau oleh penasihat
  hukum" note sits under the lede.

Pass 18 (2026-12-09, branch `feat/landing-overhaul-1209` — Borderless Gallery v2 + post-SOM P0-2 overhaul; independent review `claude` Round 1 REVISE → Round 2 REVISE → Round 3 PASS):
- Adopted Borderless Gallery v2 craft informed by `adsbook.id` (`#ffffff` canvas, borderless `#f4f5fb` porcelain tiles, diffused `--shadow-float`, full dark-mode parity) while keeping 100% TokoΦ identity (Source Serif 4 display, indigo `#4f46e5`/`#4338ca`, subtle Φ golden spiral).
- Eliminated homepage content overlap by consolidating the legacy 9-section ~10,000px vertical wall into 7 non-overlapping bands (`Hero` → 6-tile asymmetric `HomeBento` → 4-tab native-radio `ProductShowcase` → asymmetric `Pricing` stage → open hairline `FeeTable` → bezel-free `Demo` → centered `Closing` + light porcelain `SiteFooter`). Deleted 4 retired home components (`FactRow`, `WorkflowStory`, `Ads`, `FeatureIndex`) and 19 obsolete pre-SOM screenshots (`seller-saldo*`, `seller-cod*`, `seller-jasa-kirim*`, legacy `storefront-checkout-{qris,va,cod,kecamatan}*`, orphan `storefront-demo-mobile.webp`).
- Closed `P0-2` across all pages (`/`, `/fitur/`, `/pembayaran-pengiriman/`, `/harga/`, `/cara-kerja/`, `/demo/`, `/privasi/`): removed disabled/unbuilt claims ("Chat di toko", "Stok per lokasi", built-in CRM, "tanpa akun kurir terpisah", legacy `Tarik saldo` / `Rp 200.000` min payout / buyer-paid QRIS/VA platform fees, Cargo/Next Day); corrected courier count to 8 bookable couriers (`packages/lib/src/mengantar.ts`); added live Program Afiliasi (`affiliate.tokophi.com`) and optional per-store plugins in provider-neutral copy (`provider-label.test.ts` ADR 0004 green).
- Independent visual review (`ai-ask claude`, 3 rounds):
  - Round 1 (`REVISE`, 9 findings) fixed: removed legacy `Riwayat saldo platform` copy and renamed `#saldo` → `#keuangan`; replaced top-only checkout form capture with live `batiknusantara.tokophi.id` payment capture showing SPX COD Rp 5.700 + Transfer bank (tanpa biaya admin) + Bayar di Tempat (COD) + Total Rp 115.700; made `/pembayaran-pengiriman` Pesanan & Pengiriman Massal full-width; removed hero porcelain frame-in-frame (`bare`) and tightened hero-to-bento spacing; re-rendered `og.png` unclipped; updated `/demo` beranda & PDP captures from live storefront (model face whole, star ratings omitted); added `showSteps={false}` on `/cara-kerja` Closing + 2-column `"Setelah toko berjalan"`; swapped repeated `/fitur` Produk capture for `seller-produk-editor`; removed bento `01–06` mono labels and muddy dark-mode mask fade.
  - Round 2 (`REVISE`, 3 findings) fixed: removed `seller-keuangan` capture (whose demo data had Omzet == Hasil bersih) and replaced `/pembayaran-pengiriman#keuangan` with a balanced 2×2 summary flowing into `FeeTable`; tightened checkout crop (`780×1190`) and widened phone frames to `26rem` (`~414px`) so checkout text renders crisp at 1440px; aligned both `/demo` phone bottoms on a single baseline (`y≈1167px`).
  - Round 3 (`Verdict: PASS`): all 3 items confirmed resolved, zero regressions.
- Automated & browser verification: `npm run check:landing` (38 files, 0 errors/warnings/hints), `npm run build -w @tokophi/landing` (899ms), 11 vitest guard suites / 53 tests PASS (`ai-visibility`, `no-html-comments`, `som-public-copy`, `provider-label`, `astro-cookie-dep`, `page-map-fresh`, `raw-palette-ratchet`, `no-conflict-markers`, `public-repo-hygiene`, `security-headers`, `release-guards`), `ui-audit check` **0 FAIL** across all 6 routes (`/`, `/fitur/`, `/pembayaran-pengiriman/`, `/harga/`, `/cara-kerja/`, `/demo/`), Playwright checks PASS (`showcaseTabs`, `pricingToggle`, `mobileMenu`, 0 console/page errors, 0 broken images, 0 horizontal overflow at 1440px & 390px).

### Body after adform.id (2026-12-18)

Owner: "https://adform.id/ untuk body mungkin dibuat seperti itu", then "jangan copas, inovasi dan
sesuaikan", then "setelah hero ini tidak perlu ruler". Read live at 1440 (full page + scrolled
viewports). Transferred: one vertical spine with a node per step and rows alternating left/right
(screen ↔ copy), rings behind each screen, one floating card per screen; a saturated final CTA card
with three key figures. Adapted, not copied: light blueprint sheet instead of adform's dark navy
band (owner asked for a clean light page); rings are the hero's golden-ratio construction; the spine
fills as it is read (view timeline); the step number lives only in the node; desktop screens reach
up to +30 % toward the page edge (capped 1.5rem from the viewport) so the UI stays legible while
the spine keeps the centre; the CTA card carries white blueprint hairlines and the logo Φ on its
construction; its figures are read from offer.ts (trial days, 0 % commission, courier count). Not
transferred: adform's invented dashboard numbers, logo wall of partners, illustrated road, skyline.
- `components/home/OrderStory.astro` replaces ProductShowcase + OrderFlow (both deleted): 5 rows —
  Store Builder, guest checkout, payment, bulk shipping + auto waybill, ads + affiliates.
- `components/home/Closing.astro` is the indigo card on every page that uses it.
- Ruler ticks: hero/page backdrops and the footer only; the story's grid fades in from the canvas.

Homepage order now: Header → Hero → OrderStory → Compare → Pricing (compact) → Demo → Closing card →
Footer.

### Interactive body, smaller screens (2026-12-18, later)

Owner: "buat lebih interaktif juga menarik, image jangan terlalu besar"; the demo block "tidak
perlu"; closing "lebih simple, jangan terlalu besar, tanpa kartu kredit tidak perlu"; one TokoΦ in
the compare header ("phinya jangan duplicate").
- OrderStory is now a stepper: 5 steps on one spine as native `<details name>` (exclusive, no JS);
  one sticky preview (≤32rem desktop, ≤16rem phone) swaps to the open step's real screen via `:has()`.
  Narrow: the open step carries its own small screen. Replaces the zig-zag rows.
- Compare: a pill switch (Marketplace / Jualan manual, native radios) shows ONE alternative next to
  TokoΦ; still a real table; the header uses the Logo wordmark only.
- Pricing: the same pill switch (Tahunan / Bulanan) over one plan card (price + CTA | included);
  /harga keeps the terms notes under it.
- Homepage Demo section removed (Demo.astro deleted); the hero's "Lihat toko demo" goes to /demo/.
- Closing: compact card — one heading, one line, two buttons, three figures from offer.ts.

Homepage order now: Header → Hero → OrderStory → Compare → Pricing → Closing → Footer.

### Legal + footer + copy sweep (2026-12-18, later)

- "Tanpa kartu kredit" removed from every page (owner): hero terms now "Lalu {monthly}/bulan · 0%
  komisi penjualan"; /cara-kerja step 1 "Daftar akun toko"; FAQ answer trimmed.
- Footer: legal links (Kebijakan Privasi · Hak atas data pribadi) sit on the copyright line, right
  aligned; stacked left on phones. The "namatoko.tokophi.id" line left the bottom row.
- /privasi: "Legal" kicker, four key points restated from the sections (not new claims), a sticky
  table of contents (≥1024 px; a tinted two-column box below), an id on every section. Section text
  unchanged. No "last updated" date: the owner/counsel sets the effective date.

### Syarat & Ketentuan, share image (2026-12-18, later)

- `/syarat/` added (owner: "sisanya kerjakan"): same legal layout as /privasi (kicker, date, beta
  note, four key points, sticky TOC — styles now shared in `global.css` "Legal pages"). Every clause
  restates how the product already works (sources listed in the page's frontmatter comment); not
  reviewed by counsel, and the page says so. Both legal pages: effective 18 Desember 2026 (owner).
- Footer legal row: Kebijakan Privasi · Syarat & Ketentuan only (owner: rights live inside the policy;
  no cookie policy because tokophi.com sets no cookie).
- `public/og.png` re-rendered from the hero (blueprint sheet, outlined wordmark, Φ on its golden-
  ratio construction, hero headline). It bakes in 3 hari / Rp 178.500 / 8 kurir: re-render on change.
