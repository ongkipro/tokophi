# Seller + Super Admin UI review — buttons, actions, system, UX — 2026-11-16

**Branch:** `fix/seller-superadmin-review-1116` (worktree `tokophi-ui-review`, from `main` `d6db6598`) · **Executor:** Main Session
**Owner request:** "review button function action | sistem | tampilan ui ux dashboard seller dan super admin menu/menu,
page/page, review dan simpulkan kemudian buat report jika ada yang kurang juga perbaikan".

**Scope:** every route of `apps/admin` (Seller, 58 pages) and `apps/super-admin` (15 pages): each interactive control
traced button → handler → server action → gate → data, plus the rendered page at two widths.

**Method**

1. Six read-only code reviews in parallel (Seller ops · produk · pelanggan/CRM · promo/konten · pengaturan/akun ·
   Super Admin), each instructed to try to disprove its own findings. Their notes are not evidence on their own:
   every finding below marked ✔ was re-checked by the main session in code, SQL or a browser; findings marked
   *(agent)* were confirmed by a reviewer reading the code and were not re-run here.
2. A real-browser crawl (Playwright / Chromium, `id-ID`) of 73 routes at **1440 px and 390 px** plus the signed-out
   front doors — 170 renders. It collected console errors, failed requests, page-level horizontal overflow,
   unnamed controls, unlabeled inputs and full-page screenshots, then requested every internal link offered on any page.
   It ran on a **private clone** of the local DB (`tokophi_uireview`, migrated to the repo head) with a throw-away
   `AUTH_SECRET`, so no shared state was touched (see ENV-1 for why the shared DB could not be used).
3. Every fix was driven in the browser against that clone (26 scripted checks), then the whole crawl was re-run.

---

## Verdict

The two panels are structurally sound: no dead routes, no page-level horizontal overflow at 390 px, every internal
link resolves, ESLint 0 errors, Base UI conventions clean (no `asChild`, no `Select`, every `Button` rendered as a
link carries `nativeButton={false}`), every Seller action gated by `requireCapability` and every Super Admin page and
action by its rank gate.

The defects sit one layer down, in what a button **does** and what a number **counts**. Six recurring patterns:

1. **Money and numbers parsed two ways.** A preview and the save used different parsers (product price, PPN rate).
2. **Counts taken from a capped page.** The Dashboard counted the 50 newest orders. Customers (50), Super Admin stores
   (50) and affiliate commissions (300) have the same shape and are still open.
3. **Irreversible actions on one click.** Order cancel and complete, product archive, team-member removal: fixed.
   Several hard deletes are still open (O-09).
4. **Controls a role sees but can never use, or the reverse.** Ticket desk vs the `support` rank, owner hand-over at
   `admin` rank, owner-only forms shown to Admin/CS.
5. **Columns and settings with no writer.** Customer totals, ad channels, suppliers, page views, article comments,
   Halaman SEO, Notifikasi switches. The UI shows a number or a switch that nothing produces or reads.
6. **Errors thrown inside transitions.** A suspended or forbidden write replaces the whole page with "Halaman ini gagal
   dimuat", gives the wrong reason and loses the input (O-01). It is systemic and is the largest open item.

---

## A. Fixed on this branch

| ID | Sev | Finding | Fix | Evidence |
|---|---|---|---|---|
| UIR-01 ✔ | P0 | **Product editor saved the wrong price.** The margin preview parsed `150.000` as 150000, but the payload used `Number()`: saved **Rp150**; `150,000` saved **Rp0**; `12,5` g weight failed with a bare "Gagal menyimpan produk". No server check. | Digits-only inputs and ONE parser for the payload (`toNum`). Server boundary `lib/product-numbers.ts` refuses non-integer or negative values in `createProduct`/`updateProduct`. | Browser: typing `150.000` → field `150000`. `product-numbers.test.ts` (3). |
| UIR-02 ✔ | P1 | **PPN `11,5` saved as 100%.** The client stripped it to `115`, the server clamped to 100, success toast. `/api/public/order` charges that rate. | Digits-only field. `saveTaxSettings` REFUSES non-integer or out-of-range values (no clamp). | Browser: toast "Tarif PPN harus angka bulat antara 0 dan 100.", `store_settings` row unchanged. |
| UIR-03 ✔ | P1 | **Dashboard counted only the 50 newest orders.** Demo store: "Perlu dikirim" **17** vs sidebar badge and tab **41**; "Status Pesanan · Seluruh pesanan" summed to 50 of 222; "Uang tertahan" partial; tiles linked to an unfiltered list. | `getOrderTotals()`: one SQL aggregate over all orders. "Perlu dikirim" uses the badge/tab predicate and links to `?tab=perlu_dikirim`. `getOrders({limit:6})` only feeds "Pesanan Terbaru". | Browser: tile = badge = SQL = 41; status sum = 222 = SQL. |
| UIR-04 ✔ | P1 | **Terminal order moves ran on one click:** list ⋯ "Batalkan" (restock, payment fail, claw-back), list "Selesaikan" and detail "Tandai selesai" (money released to Saldo; COD booked as collected). | `ConfirmDelete` before each. The copy states what happens to THIS order: the amount released on completion; on cancel, restock plus either "the bill closes" or "the buyer's payment is recorded for refund" (paid, non-COD), and that a booked shipment is NOT cancelled. | Browser: dialogs open, status unchanged after "Batal"; copy checked on a paid-VA and a COD order. |
| UIR-05 ✔ | P1 | **Product editor archived on one click from two places**, labelled "Hapus produk". "Arsipkan" and "Duplikat" were shown to roles the action refuses. | `produk/[id]/archive-product.tsx`: "Arsipkan produk" + confirm (list copy). Duplikat gated by `products:write`; the duplicate menu item was removed. Added to `no-silent-delete.test.ts`. Editor size ceiling lowered 1580 → 1562 (extracted, not appended). | Browser: dialog. Guard incl. mutation proofs. |
| UIR-06 ✔ | P1 | **Saving a kategori "Otomatis" emptied it on the storefront.** Nothing evaluates `collection_conditions`, and the save deleted every `collection_products` row. 7 of the demo store's 8 categories are "otomatis". | An otomatis save keeps membership. The option cannot be picked for a new or manual category. Copy says it is not live yet. | Browser: members 3 → 3 after Simpan; option disabled on a manual category. |
| UIR-07 ✔ | P1 | **1–2 MB image uploads failed with 413.** Uploads are Server Actions (Next default body limit 1 MB) while the UI and `MAX_BYTES` promise 2 MB. | `experimental.serverActions.bodySizeLimit: "3mb"`. `MAX_BYTES` stays the boundary. | Browser: a 1.79 MB JPEG uploads on `/files`. |
| UIR-08 ✔ | P1 | **Login lost the email after a wrong password, and email + password on the 2FA step.** Signup lost every step after a refusal and was then silently blocked by hidden `required` fields. Cause: React 19 resets a `<form action>` after every action. | `onSubmit` + `startTransition(() => action(formData))` on both forms. | Browser (login): refusal shown, email and password kept. Signup uses the same mechanism and was not driven. |
| UIR-09 ✔ | P1 | **`/akun/langganan` told an operator-suspended store, and a new store awaiting review, to "Bayar … untuk mengaktifkan kembali".** Paying unlocks neither. | The page follows the layout banner's rule: the lock reason for `operatorSuspended` / `pendingApproval`; badge and Status box use the lock's own label ("Menunggu persetujuan" / "Ditangguhkan oleh platform", as the sidebar chip); money sentences read `billingStatus`; a bill still owed under a lock is named as separate. | Browser: both states staged in the clone (4/4 checks, screenshots). |
| UIR-10 ✔ | P1 | **Every new article was authored "Ongki Pratama"** in every store (storefront byline and JSON-LD `Person`). "Judul SEO" and "Deskripsi meta" were discarded under a success toast, though the columns exist and the storefront reads them. | Author defaults to empty. `seoTitle`/`seoDesc` wired through type, read, action and editor. | Browser: `/blog/baru` author empty; SEO title saved, in DB, and back on reopen. |
| UIR-11 ✔ | P1 | **Super Admin: the `support` rank could not reply to or close tickets.** The actions gated at the default `admin`; `/tiket` is support's own floor. | `platformGate("support")` in `replyTicketAdmin` / `setTicketStatus`. | Browser: a support operator's reply lands (messages 2 → 3). `rank-floors.test.ts`. |
| UIR-12 ✔ | P1 | **Super Admin: an `admin`-rank operator could make any user OWNER of any store.** `setStoreUserRole` accepted `"owner"` at admin rank; `addStoreUser` wrote the role unchecked. Not reachable through the menu, but through a direct Server Action call. | Owner rank required to move anyone to or from owner. Runtime role whitelists (`STORE_ROLES`, `ADDABLE_STORE_ROLES`). | `rank-floors.test.ts`: red on `main`'s `actions.ts` (6/6), green on the fix. |
| UIR-13 ✔ | P1 | Super Admin store detail: the Advertiser and CS role buttons/menu items were **blank**. "Hapus" user showed a red and a green toast together. | Labels completed. `run()` reads the action's refusal shape. | Browser: role buttons named. |
| UIR-14 ✔ | P2 | Super Admin Pengiriman: a refused "Adopsi" / "Lepas booking" closed the dialog and discarded the typed reference and reason. | `done()` only on success. | Code. |
| UIR-15 ✔ | P2 | Super Admin had no error or not-found boundary (Next's English defaults, outside the shell). | `(platform)/error.tsx` + `not-found.tsx`, Indonesian. | Browser: unknown store → "Data tidak ditemukan" inside the shell. |
| UIR-16 ✔ | P2 | Seller team card: Advertiser/CS badges blank; role box wrong ("Admin — … pengaturan", "hapus toko", 3 of 6 roles); "Keluarkan" ran on one click. | `ROLE_LABEL` from `lib/rbac-policy`; role box rendered from `MANAGEABLE`; confirm before removal. | Browser: role box lists every role. |
| UIR-17 ✔ | P2 | Pengaturan → Alamat was the one owner-only card with no gate: Admin/CS got a live form that could only fail. | `useCan("settings:write")`: read-only fields and a one-line reason. | Browser: Admin role sees no "Simpan alamat", sees the reason. |
| UIR-18 ✔ | P2 | Ulasan: CS/Gudang saw Terbitkan / Balas / Hapus, and every click failed. | `useCan("content:write")`. | Browser: CS 0 menus, owner 76. |
| UIR-19 ✔ | P2 | Tema: ticks on Kategori survived the switch to Produk; "Terapkan ke terpilih" sent collection ids as product ids, matched nothing, and toasted success. | `key={tab}` remounts the table. | Browser: selection 1 → 0 after switching. |
| UIR-20 ✔ | P2 | `/crm` returned **500** when every WA template was deleted (`WA_TEMPLATES[0].body`). `{{total}}` was sent to buyers literally. | `tpl?.body ?? ""`; `total` mapped as in Follow-up. | Browser: 0 templates, 5 due items, 200, 0 raw tokens. |
| UIR-21 ✔ | P2 | Saldo: the "Tarik saldo?" dialog stayed open after a successful request, reading "Rp 0 akan dikirim". | Controlled dialog closes on success. | Browser (clone): payout created, dialog closed. |
| UIR-22 | P3 | Faktur printed "MENUNGGU PEMBAYARAN" for a failed or cancelled invoice. | Third state "GAGAL / DIBATALKAN". | Code (no `gagal` invoice on the demo store). |
| UIR-23 | P3 | Dashboard greeting fell back to a hard-coded "Ongki". | No name → "Halo 👋". | Code. |
| UIR-24 ✔ | P3 | "[tiptap warn] Duplicate extension names found: ['link']" on every Halaman/Blog editor mount. | `StarterKit.configure({ link: false })` (StarterKit 3 bundles Link). | Re-crawl console. |
| UIR-26 ✔ | P2 | Super Admin store detail overflowed a 390 px phone by 77 px once a store had a member with a long email and the "Customer Service" role button (the grid column sized to its content). | `grid-cols-1` (minmax(0,1fr)) + `shrink-0` avatar. | Re-crawl: overflow 77 → 0 with those members present. |
| UIR-25 ✔ | doc | `AGENTS.md` and `rules/super-admin.md` said resetting another operator's password "does not exist". It has existed since #166. | Both corrected. | `actions.ts` `resetPlatformAdminPassword`. |

---

## B. Open — prioritized

### P1

- [x] **O-01 ✔ Errors thrown inside transitions replace the page (systemic).** **FIXED 2026-11-30 (REV-1130-5, PR #495, live `0f34f73c`):** the two gate errors carry their sentence in `digest` (`lib/gate-error.ts`, survives a production build); every Seller transition is `useActionTransition` (80 hooks in 60 files) which toasts the refusal and keeps the page; 50 local `catch` toasts show it via `refusalOr`; `error.tsx` names the refusal if one still slips through. Guard `lib/gate-error.test.ts`. Measured on a lapsed clone: product Simpan → toast "Langganan ditangguhkan — …", title + price kept, 0 crashes. `requireCapability` throws
  `SuspendedError` / `ForbiddenError` (`lib/rbac.ts:42-48`). About 30 Seller handlers await an action inside
  `startTransition` with no `catch`.
  - **What happens:** on a read-only store (lapsed subscription, operator suspension, new store awaiting review) or a
    forbidden role, the page is replaced by `error.tsx` "Halaman ini gagal dimuat — datanya tidak berhasil diambil".
    The reason is wrong and the input is lost.
  - **Pengaturan saves:** store-profile, jasa-kirim, pajak, retur, pengaduan, domain, pengguna, affiliate, plugin and
    mengantar cards.
  - **Pesanan:** `advance`; detail `checkOngkir` / `makeShipment` / `cancelNow` / `trackNow` / `createBill`; massal
    `run` / `printSelected`.
  - **Others:** Saldo `withdraw` / `saveBank`; promo and landing editors; pemasaran; navigasi; affiliate `useAction.run`;
    obrolan send.
  - **Production masking:** messages thrown for the seller (`lib/actions/customers.ts`, `crm.ts`) are masked by Next in
    production into generic English.
  - **Fix:** one pattern. Return `{ ok:false, error }` for the two gate errors through the `guard()` wrapper that
    `lib/actions/flash.ts` / `menus.ts` already use; the layout already knows `bill.readOnly`, so disable write
    buttons with the reason.
  - **Done when** a write on a suspended clone store shows the Indonesian reason in a toast on every listed screen,
    with input kept.
- [x] **O-02 ✔ Super Admin audit trail is anonymous for most writes.** **FIXED 2026-11-30 (branch `fix/o02-audit-operator`):** `logStore(who, …)`/`logPlatform(who, …)` take the operator as a required first argument (34 call sites threaded through `admin`/`gate.admin`; leaving it out is a `tsc` error) and `withOperator` appends " · oleh <email>" unless the sentence already names them; the redundant "oleh platform" phrases removed. The three silent actions now log: `replyTicketAdmin` (on the store's history, length only — the body stays in `support_messages`), `setTicketStatus` (subject + new state), `syncCouriersFromKiriminaja` (counts, new couriers, and every courier it switched OFF). Guard `apps/super-admin/lib/audit-operator.test.ts`. 25 of 34 `platform_activity` writes do not name
  the operator, while `app/login/page.tsx` promises a trail.
  - **Affected:** payouts, refunds, invoices, manual invoice, payout policy, VIP/comp/trial, the three password resets,
    store-user add/remove/role, gateways (platform COD switch), couriers. `syncCouriersFromKiriminaja`,
    `replyTicketAdmin` and `setTicketStatus` log nothing.
  - **Fix:** `logStore(admin, storeId, text)` / `logPlatform(admin, text)` append `oleh <email>`, so leaving it out is a
    type error.
- [x] **O-03 ✔ Customer totals have no writer.** **FIXED 2026-11-30 (`fix/o03-o04-customers-stock`):** `customerCols` derives orders count, total spent and last order from the store's non-`batal` orders (correlated subqueries, columns named not interpolated); `segmentFor` derives the segment with the seed's rule; the list sorts by derived spend; the search palette reads the derived count. On the production copy 9 of 34 demo customers with orders had stored 0 — e.g. "Thobroni Ali" now reads 1 pesanan · Rp435.090. Tests `customer-totals.test.ts` (DB), `customer-segment.test.ts`. `customers.orders_count` / `total_spent_idr` / `segment` /
  `last_order_at` are written only by the seed.
  - **Measured:** on the local clone, 13 of 37 customers that have orders show 0 pesanan / Rp0 / "Baru". This drives
    the Pelanggan list, the segment tabs, "Pelanggan VIP" and "Rata-rata Belanja".
  - **Fix:** derive from `orders` (correlated subquery in `customerCols`, non-`batal`).
- [x] **O-04 ✔ Product save overwrites live stock.** **FIXED 2026-11-30 (`fix/o03-o04-customers-stock`):** the editor sends each variant's `loadedStock` (`lib/loaded-stock.ts`); `updateProduct` skips stock the merchant did not change and compare-and-sets the rest (`WHERE available = loaded`), rolling the whole save back with "Stok berubah sejak halaman ini dibuka … Muat ulang halaman, lalu simpan lagi." (carried in the gate digest so it survives production). A client without `loadedStock` keeps the old write. Test `products-stock-cas.test.ts` (DB, red 2/7 with the old absolute write). `updateProduct` writes `inventory_levels.available` absolutely,
  from the value loaded when the editor opened. Orders that arrived in between are un-counted, which leads to
  oversell.
  - **Fix:** send the loaded stock and skip unchanged rows, or compare-and-set like `updateStock` (`expected`).
- [x] **O-05** — **DONE 2026-12-07 (UI-1207):** `updateDiscount` now writes `starts_at` when the status asks for a schedule change (Aktif on a not-yet-started voucher → starts now; Terjadwal + "Mulai dalam N hari" → starts in N days); a plain edit still leaves it alone. The editor shows "Mulai dalam (hari)" under Terjadwal (default 1, was a hidden +2). Test `apps/admin/lib/actions/discounts-schedule.test.ts` (3, red on the old action). Original finding: **Discount "Aktif / Terjadwal / Nonaktif" toggle does nothing on an existing voucher** *(agent; the readers
  were re-checked ✔)*.
  - Readers use the dates (`nonaktif` = off), and `starts_at` is never written on update.
  - A new "Terjadwal" voucher starts at a hard-coded now + 2 days.
  - → owner decision D1.
- [x] **O-06 ✔ Pemasaran shows no channel cards on real stores** — **DONE 2026-12-01 (`fix/rev-1130-o06-o07-o08-o12`):** `getAdChannels()` in `apps/admin/lib/data/marketing.ts` now always returns all 3 canonical channels (`meta`, `google`, `tiktok`) merged with optional `ad_channels` labels + real non-`batal` attributed `orders` (`marketing.test.ts`, real Postgres); `pemasaran-client.tsx` exports CSV with a confirmation toast.
- [x] **O-07 ✔ Purchase orders are impossible on real stores** — **DONE 2026-12-01 (`fix/rev-1130-o06-o07-o08-o12`):** `createPurchaseOrder` (`apps/admin/lib/actions/purchases.ts`) verifies variant ownership first, serializes first-use supplier creation via `pg_advisory_xact_lock`, creates the supplier inside the same `withTenant` transaction when missing, and reuses it case-insensitively (`purchases.test.ts`, 5/5 real Postgres).
- [x] **O-08 Files "Hapus" deletes the file from disk on one click, with no in-use check** — **DONE 2026-12-01 (`fix/rev-1130-o06-o07-o08-o12`):** `deleteMedia` (`apps/admin/lib/actions/media.ts`) now runs inside `withTenant`, checks references in `product_media`, `collections`, `articles`, `stores` (`logoUrl`/`faviconUrl`), and `page_templates.sections`, and refuses in-use deletions naming where the file is used without touching DB or disk (`media-in-use.test.ts`, real Postgres); `files-client.tsx` already gates delete behind `ConfirmDelete` and touch-visible actions.
- [x] **O-09 One-click irreversible actions** — **DONE 2026-12-01 (`fix/rev-1130-o09-o10`):** Super Admin half + shipment void done 2026-11-30 (UI-UNIFY 4b); Seller half completed — `ConfirmDelete` wired and pinned in `apps/admin/lib/no-silent-delete.test.ts` (42/42 pass incl. mutation proofs) for `discount-editor.tsx` (`deleteDiscount`), `page-editor.tsx` (`deletePage`), `article-editor.tsx` (`deleteArticle`), `collection-editor.tsx` (`deleteCollection`), `pembelian-client.tsx` (`cancelPurchaseOrder`), and `domain-card.tsx` (`removeDomain`, `setPrimaryDomain`).
- [x] **O-10 "Proses" is offered on unpaid prepaid orders** — **DONE 2026-12-01 (`fix/rev-1130-o09-o10`):** `setOrderStatus` now refuses `baru → diproses|dikirim` with `reason: "unpaid-order"` (`order-status-refusal.ts`) for unpaid non-COD orders while leaving COD, paid orders, cancellations, and background `applyOrderStatusChange` callers untouched (`unpaid-advance.test.ts`, real Postgres); `pesanan-client.tsx` and `order-detail.tsx` hide `"Proses"` / `"Proses pesanan"` on unpaid non-COD orders.
- [ ] **O-11 ✔ Halaman "Judul SEO" / "Deskripsi meta" are discarded.** `pages` has no SEO columns. → owner decision D2.
- [x] **O-12 Product editor variants** — **DONE 2026-12-01 (`fix/rev-1130-o06-o07-o08-o12`):** top-level `#p-harga` is now read-only/disabled displaying the computed variant price range + `"Diatur per varian"` when `useVariantRows` is true; `"Perbarui stok"` now selects the target variant combo (`stockComboKey`) and writes into `variantMap` so pressing `Simpan` persists through `updateProduct` with `loadedStock` CAS intact (`variant-stock.test.ts`, `product-editor-controls.test.ts` 38/38). Dialogs extracted to `product-editor-dialogs.tsx` (`product-editor.tsx` `1,414/1,562` lines).

### P2

- [x] **O-13** — **DONE 2026-12-07 (UI-1207), measured at 390px in a browser:** Pelanggan + Keranjang → `ResponsiveTable` cards; Follow-up WA, Saldo Mutasi / Dana dalam proses / Penarikan → secondary columns fold under the first cell below `sm`; their tab strips scroll inside `TabStrip`; Saldo date inputs share one row. Super Admin Toko not touched in this pass. Original: **Tables cut off on phones** (screenshots): Pelanggan, Keranjang Ditinggal, Follow-up WA, Saldo → Mutasi
  (Seller) and Toko (Super Admin). The right-hand columns and actions are off-screen inside a scroll box. Use
  `ResponsiveTable` / `DataCard`, as Pesanan and Produk do.
- [x] **O-14** — **DONE 2026-12-07 (UI-1207):** picker was already a `<select>` below `lg`; the chosen section is now written to `?section=` (`history.replaceState`), so reload/Back/shared links land on it (verified: reload keeps `domain`). Original: **Pengaturan on a phone.** The 11-item section list and the summary card stack about 700 px above the
  content. Tapping a section changes content below the fold, and the section is not kept in the URL.
- [x] **O-15** — **DONE 2026-12-07 (UI-1207):** below `sm` the icon tile and the Edit/Hapus buttons hide (both stay in the ⋯ menu) and the nested indent shrinks; nested titles read in full at 390px. Original: **Navigasi at 390 px.** Nested menu items show 1–2 characters of their title (five icon buttons per row).
- [x] **O-16 Hidden limits** — **DONE 2026-12-07 (UI-1207):** Super Admin `getStores()` has no LIMIT any more (guard `apps/super-admin/lib/stores-uncapped.test.ts`, red on the old code; /toko rendered all 18 stores on a clone). Earlier in the same pass: customers cap raised to 1,000 with `countCustomers()` feeding "Total Pelanggan" and "dari N" in the footer (largest store 35 rows); affiliate "Siap dibayar" now SQL over all commissions (`totals`), payable rows sort first IN SQL so none falls outside the 300 cap, and a capped list says so (test in `affiliates.test.ts`, red without the ordering). Original (latent at today's sizes):
  - customers: 50, no pagination; "Total Pelanggan" caps at 50.
  - Super Admin stores: 50; the worklist, totals and search miss the rest.
  - affiliate commissions: 300; "Siap dibayar" is summed client-side.
- [x] **O-17 Order detail flow** *(fixed 2026-12-02, branch `feat/rev-1130-p2-polish`)*:
  - On `diproses` when unbooked and billable, "Cek Ongkir" is promoted to the primary (`default`) button while "Tandai dikirim (manual)" becomes secondary (`outline`) with an explicit tooltip explaining it does not book a courier.
  - "Cek Ongkir" is gated on `canWrite && !isTerminal`.
  - "Buat Tagihan" (`canBill`) excludes COD and terminal (`batal`/`retur`/`selesai`) orders.
  - Added "Batalkan" behind `ConfirmDelete` on order detail (works on phone & desktop, with honest restock/refund/booked-shipment copy). Pinned by `apps/admin/lib/p2-polish-guards.test.ts`.
- [ ] **O-18 Super Admin rank display is inconsistent** *(agent)*. `support` sees owner-only buttons on the store
  detail; `admin` sees "Undang" and "Rekonsiliasi", while other owner-only buttons are hidden. → owner decision D4.
- [x] **O-19 Super Admin one-time credentials** *(fixed 2026-12-02, branch `feat/rev-1130-p2-polish`)*: extracted shared non-backdrop-dismissable, copyable `apps/super-admin/components/credential-reveal-dialog.tsx` (`disablePointerDismissal`, `showCloseButton={false}`, `select-all`, one-click Copy + fallback toast) and wired across operator invite/reset (`pengaturan-client.tsx`), store creation (`toko-client.tsx`), store owner/user reset & add (`store-detail.tsx`), and affiliate reset (`affiliate-accounts-client.tsx`). Pinned by `apps/super-admin/lib/o19-o20-guards.test.ts`.
- [x] **O-20 Super Admin copy that is not true** *(fixed 2026-12-02, branch `feat/rev-1130-p2-polish`)*:
  - Renamed "Kirim pengingat bayar" → "Catat pengingat bayar" in `store-detail.tsx`.
  - Added `getStoreMrr(storeId)` reusing `subscriptionKpiBucket` so "Kontribusi MRR" honestly shows `Rp0` for trial/comped/vip/suspended/demo stores.
  - Gated Dashboard & Analitik PPN 11% copy on live `getPlatformFinance().subscriptionPpnEnabled`. Pinned by `apps/super-admin/lib/o19-o20-guards.test.ts`.
- [ ] **O-21 Super Admin Pengaturan** *(agent)*: after "Sync", the list does not re-seed, so the next "Simpan" writes
  stale flags back.
- [ ] **O-22 ✔ Pengaturan → Notifikasi:** five switches persist nothing, and two default ON.
- [ ] **O-23 Dead or decorative controls** *(agent)*:
  - row checkboxes with no bulk action (Pelanggan, Halaman, Blog);
  - Blog "Tag" input plus fixed badges;
  - Halaman "Template tema" (the storefront never reads it);
  - "Dilihat" / "Komentar" columns, which have no writer;
  - the collection toolbar;
  - the order-detail copy icon.
- [x] **O-24 Previews show wrong URLs** *(fixed 2026-12-02, branch `feat/rev-1130-p2-polish`)*: passed live `storefrontHost` through `StoreProvider` (`useStoreHost()`), replaced `/pages/` → `/halaman/`, `/blogs/…/` → `/blog/`, and `tokoanda.com` → `{storeHost}` across Halaman, Blog, Produk, and Kategori editors/lists. Pinned by `apps/admin/lib/p2-polish-guards.test.ts`.
- [x] **O-25 Obrolan** *(fixed 2026-12-02, branch `feat/rev-1130-p2-polish`)*: `Composer` now awaits `onSend` and clears the draft only when send succeeds (`!== false`); added `@tokophi/lib/chat-cursor` + Postgres UTC microsecond `to_char(... 'US"Z"')` across Seller Obrolan (`apps/admin/lib/{data,actions}/chat.ts`) and Storefront chat (`apps/storefront/src/{lib/chat.ts,pages/api/chat/{poll,send}.ts}`) so cursors preserve all 6 microsecond digits and never re-fetch the last message every 5 s. Pinned by `packages/lib/src/chat-cursor.test.ts` and `apps/admin/lib/p2-polish-guards.test.ts`.

### P3

- Copy:
  - "kamu" and "Anda" are mixed within Pengaturan;
  - "Inclusive" / "Exclusive" appear in English;
  - the command palette title says "Pencarian admin";
  - "Kategori" (list) and "koleksi" (editor) name the same thing.
- **A11y (crawl):**
  - unlabeled inputs: the product editor's dimension and variant-option inputs (27 on one product), customer tag
    input, chat and ticket reply textareas, Super Admin store search;
  - many sub-28 px touch targets on Super Admin Log Sistem (25) and Seller CRM Pipeline (22).

---

## C. Environment findings

- **ENV-1 ✔ — RESOLVED 2026-11-16 10:53 UTC. The shared local `tokophi` DB was 10 migrations behind** (117 applied; repo and production head `0126`, 127).
  On `main`, the Seller Dashboard, Pesanan and Keuangan answer **500** locally
  (`relation "affiliates" does not exist`). Every agent verifying a Seller change locally hits this.
  - **Why:** `tokophi-sync-prod` had been disabled since 2026-11-05 (it still targeted the retired `volumdev`).
  - **Fix (owner-approved):** reconfigured for the dedicated host — SSH alias `tokophi-new-ops`, `sudo docker`,
    container and uploads volume resolved at run time, remote preflight before anything local is touched. The guarded
    original is kept in `~/.config/ai-local/backups/`.
  - **Result:** run → 101 tables / 180,122 rows identical to production, local 127 migrations, 391 uploads mirrored,
    previous DB kept as `tokophi_pre_sync_20261116_175350`. `main`'s Seller `/`, `/pesanan`, `/keuangan` and `/affiliate`
    answer 200.
  - This review ran on a private clone, `tokophi_uireview`, migrated to head.
- **ENV-2 (P3, dev-only):** a Super Admin Log Sistem hydration attribute mismatch (`data-slot` on `PaginationLink`
  rendered from a Server Component), with no visible effect. The Tema builder at 390 px regenerates on the client
  (Puck layout classes differ). "Encountered a script tag…" appears on every 404 render in dev, in both apps.

## D. Owner decisions

- **D1 · Discounts:** one model. Either an on/off switch plus a real start date, or remove "Terjadwal".
- **D2 · Halaman SEO:** add `pages.seo_title` / `seo_desc` (migration; the storefront then reads them), or remove the two
  fields.
- **D3 · Kategori otomatis:** build the evaluator (storefront or job), or retire the mode. UIR-06 stops the data loss
  either way.
- **D4 · Super Admin role display:** hide what a rank cannot use (`navFor` / `isOwner` already do), or show-and-refuse
  (`shipping-provider-card.tsx`). Pick one.
- **D5 · Pixel master switch off:** should it also stop server-side CAPI delivery? Today it does not, and the card says
  "Belum terhubung".
- **D6 · "Selesaikan" on a COD order with a tracked booking:** keep it (now behind a confirm), or let tracking alone
  complete it.

## E. Verification

- `npm run test:db` on a private test DB, final tree: **271 files / 2688 tests passed** (DB suites included).
- New guards:
  - `apps/super-admin/lib/rank-floors.test.ts`: red on `main`'s `actions.ts` 6/6, green on the fix; includes mutation
    proofs.
  - `apps/admin/lib/product-numbers.test.ts`.
  - `no-silent-delete.test.ts` gains the product editor (with its built-in mutation proofs).
- `npm run build:admin` / `npm run build:super` pass. `tsc --noEmit` clean on both apps. ESLint: 0 errors, the same 12 warnings as `main`.
- `scripts/verify-source-size.mjs` passes, with the product editor ceiling lowered to 1562.
- `PAGE_MAP.md` regenerated.
- Browser, against the private clone: 16/16 (round 1), 10/10 (round 2), 1/1 (CRM with due items present), 4/4
  (Langganan, both lock states) and 2/2 (cancel copy for a paid-online vs a COD order) scripted checks pass, with 0 console
  errors from the changed screens.
- Full re-crawl after the fixes, 170 renders:
  - 0 dead links; 0 page-level overflow (after UIR-26).
  - Tiptap duplicate-extension warnings 8 → 0; console/page errors excluding 404 noise 11 → 5.
  - The 5 remaining are ENV-2's two pre-existing hydration mismatches ×2 widths, and a dev-only LCP hint on `/files` that appears because the test upload now renders.
  - The only non-200s are the dormant `/pelanggan/akun` and a crawl artifact (`/promo/<id>` takes a product id).

## F. Not covered

- **Files that only got a gate/return-shape read:** `lib/actions/shipping.ts` (1641 lines), the Puck builder
  internals, `@tokophi/ui` primitives.
- **Behaviour not exercised:**
  - the storefront side of every Seller setting;
  - dark-mode contrast;
  - keyboard paths beyond the checks above;
  - print layout of `/faktur`;
  - the signup flow end to end.
- **Not run:** Safari popup behaviour for "Buka Dashboard Seller", and any production read or write.
