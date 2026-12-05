# SHIP-CONFIG-1204 — shipping & COD configuration: scan + consolidation proposal

**Status: PROPOSAL — owner review, nothing built.** Owner 2026-12-04: "konsep pengiriman sudah? ui ux sama kebutuhan
di super admin … jangan sampai ada duplicate konfigurasi dan rapikan. scan. dan mudahkan … saat ini terlalu
berantakan dan tumpang tindih." Scan = source on `main` `25b959f0` (no DB, no browser). Related, also undecided:
`~/Projects/ongkir/RECOMMENDATION-tokophi.md` (P2: ongkir without Mengantar, COD only with Mengantar).

## 1. Where shipping is configured today

### Seller (`app.tokophi.com`)

| # | Screen | Card | What it writes / shows |
|---|---|---|---|
| S1 | Pengaturan → **Alamat** | `sender-address-card.tsx` "Alamat Pengirim" | pickup address, kecamatan/kelurahan → `sender_mengantar_area_id` (the ongkir origin) |
| S2 | Pengaturan → **Pengiriman** | `mengantar-card.tsx` | Mengantar account state, email conflict, "Buka Alamat" button that jumps to S1 |
| S3 | Pengaturan → Pengiriman | `jasa-kirim-card.tsx` "Bayar di Tempat (COD)" | `store_settings.cod_enabled` + `cod_couriers` |
| S4 | Pengaturan → Pengiriman | `jasa-kirim-card.tsx` "Gratis Ongkir Otomatis" | `free_ship_enabled` + `free_ship_min_idr` (a promo) |
| S5 | Pengaturan → Pengiriman | `jasa-kirim-card.tsx` "Jasa Kirim" | per-service selection `store_shipping_methods`; copy still says Same Day / Next Day / Kargo groups that Mengantar does not sell |
| S6 | Dashboard | Mengantar notice banner | deep link to S1 |
| S7 | `/daftar` | Mengantar consent + optional Mengantar email | account creation at signup |

### Super Admin (`rich.tokophi.com`)

| # | Screen | Block | What it writes / shows |
|---|---|---|---|
| A1 | Pengaturan → **Pembayaran langganan TokoΦ** | COD switch (`gw-cod`) | `platform_cod.enabled` — the platform COD kill-switch, inside the SUBSCRIPTION payment section |
| A2 | Pengaturan → **Kurir** | `MengantarKeys` (`mengantar-panel.tsx`) | Partner id/secret per env, production Partner origin |
| A3 | Pengaturan → Kurir | courier + service list | `platform_couriers` on/off, per-service `codAllowed` |
| A4 | **Pengiriman** (menu) | "Kesiapan multi-seller" | readiness steps — a second status view of A2 |
| A5 | Pengiriman | "Akun Mengantar toko" | per-store accounts, retry, rotate |
| A6 | Pengiriman | "Hasil booking belum diketahui", "Pesanan Mengantar tanpa akun aktif" | ops queues |
| A7 | Pengiriman | "Bagi Hasil Partner Mengantar" | share rule |
| A8 | **Kode Daftar** | provider per signup code | always `"mengantar"` (the only `ShippingProvider` left) |
| A9 | — (no UI) | `platform_cod.max_amount_idr`, `allowed_provinces` | DB only |

## 2. Overlaps and clutter found

| # | Finding | Why it hurts |
|---|---|---|
| F1 | **COD is configured on 4 switches across 3 screens** (A1 kill-switch, A3 per-service, S3 store on/off, S3 store couriers) + Mengantar per route. A1 sits in *subscription payment*. | Nobody can answer "why is COD not showing?" from one screen. |
| F2 | **Seller shipping is split in two sections** (Alamat vs Pengiriman); the Mengantar card's main action is a jump to the other section. | Setup order (address → couriers → COD) is not visible. |
| F3 | **Mengantar platform setup is split** between Pengaturan → Kurir (A2 keys/origin) and Pengiriman (A4 readiness of those same keys). | Two places to check one fact. |
| F4 | **Kurir list lives in Pengaturan**, everything else about shipping lives in the Pengiriman menu. | Two menus for one domain. |
| F5 | **Kode Daftar still asks for a shipping provider** (A8) though only Mengantar exists; PAGE_MAP still says "KiriminAja / Mengantar". | A dead choice on screen. |
| F6 | **COD cap + allowed provinces have no UI** (A9). | Only changeable by SQL. |
| F7 | **Gratis Ongkir Otomatis** (S4) is a promotion living in shipping settings; discounts live under Diskon. | Seller looks for it in the wrong menu. |
| F8 | Jasa Kirim copy/groups still shaped by KiriminAja speed classes (S5 comment + groups). | Options that cannot appear at checkout. |

## 3. Proposal — one place per audience

### Seller: Pengaturan → **Pengiriman**, one page, three numbered steps

1. **Alamat gudang** — the S1 card moved here (the `?section=alamat` deep link keeps working as an alias).
   Saved = ongkir can be quoted.
2. **Layanan kirim** — the S5 list, Mengantar-shaped groups only (Reguler, Hemat).
3. **COD** — S3; locked with one sentence why when it cannot be on (platform off / no Mengantar account yet).
   Below it, the Mengantar status card (S2) as "Akun pengiriman", no longer a jump button.

A status strip on top: ✓/✕ for "Alamat", "Layanan", "COD", so the seller sees what is missing.
Gratis Ongkir (S4) moves to **Diskon** as its own tab ("Gratis ongkir otomatis"), same columns, no data change.

### Super Admin: one menu **Pengiriman** with tabs

| Tab | Contents (from) |
|---|---|
| **Kurir & COD** | courier on/off + per-service COD (A3), COD kill-switch (A1 moved out of Pembayaran), COD cap + provinces (A9 new fields) — one "Simpan" |
| **Mengantar** | Partner keys + production origin (A2) and readiness (A4) together, share rule (A7) |
| **Akun toko** | A5 |
| **Perlu tindakan** | A6 queues |

Pengaturan keeps Pembayaran langganan (AutoLaris only), Keuangan, Tim. Kode Daftar drops the provider choice
(writes `"mengantar"` implicitly; keeps the discount + note).

### What does NOT change

Data model, `lib/cod.ts` (the one COD answer), `shipping-quote.ts` (the one price), RBAC floors, audit logging.
This is moving and merging screens, not new rules. No migration, except optional A9 fields reuse existing columns.

## 4. Work breakdown (after approval)

| # | Task | Size |
|---|---|---|
| 1 | Super Admin: Pengiriman tabs; move A2/A3/A1 in; remove Kurir from Pengaturan; COD cap/provinces fields | M |
| 2 | Super Admin: Kode Daftar without provider choice | S |
| 3 | Seller: Pengiriman 3-step page (Alamat moved in, status strip, COD lock reason), alias `?section=alamat` | M |
| 4 | Seller: Gratis ongkir → Diskon tab | S |
| 5 | Jasa Kirim copy/groups cleaned of KiriminAja classes | S |
| 6 | Docs: PAGE_MAP regen, `shipping-cod.md`, Panduan pages | S |

Each: route/action gates unchanged (`route-roles.test.ts`, `rbac-census.test.ts`), browser QA 390/1440 light/dark.

## 5. Owner decisions needed

1. Approve the two target layouts in §3 (or change them).
2. Gratis Ongkir → Diskon: yes/no.
3. Order vs P2 (`ongkir` recommendation): build this consolidation first (works with today's Mengantar-only model,
   and the COD lock reason in step 3 is exactly where P2's "COD only with Mengantar" would show) — recommended.
