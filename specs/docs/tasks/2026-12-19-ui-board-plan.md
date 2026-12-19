# UI-BOARD — interactive work-board dashboards, fewer lines, one library

Owner request, 2026-12-19: "konsep interaktif dashboard seperti monday.com dengan visual dan mengurangi
garis-garis di dalam admin seller, affiliate maupun user admin, juga termasuk super admin. Bikin satu
kesatuan library aja biar gampang tarik menariknya, jadi tidak duplikat banyak library. Bikin susunan
dulu dan menyempurnakannya, baru lakukan development paralel."

Status: F0 built (BUILD-LOG 2026-12-19 12:05 UTC). Lanes P1 to P6 start after F0 is merged.

## 1. Goal and limits

- **Goal.** Seller, Super Admin, Affiliate and Akun read as one product: work shown as colour-coded
  boards and widgets you can act on, surfaces separated by tone instead of lines, every shared piece
  drawn from `@tokophi/ui`.
- **Reference.** The work-board patterns popularised by monday.com are the model for BEHAVIOUR (status
  as a colour cell, grouped boards, switchable views, widget dashboards, item side panel). Its brand,
  palette, icons and layout are not copied; tokens stay TokoΦ's (`@tokophi/ui/styles.css`), sizes stay
  the adopted contract (`design/admin-contract.json`).
- **Not in scope.** Storefront, landing, Panduan, sign-in screens (just redone), Store Builder editor.
  No data-layer, server-action, RBAC, schema or migration change. No new dependency in phase F0 to P5.
- **Rules that stay.** No verdict by colour alone (glyph + word). `orders.status` has one writer and
  one legal transition table (`apps/admin/lib/order-status.ts` `ALLOWED`). Money via `IDR()`. A figure
  with no source is "—". Sizes: body 16 px, nothing under 12 px, 44 px touch targets on phones.

## 2. What exists today (measured on `17a44aff`)

| Surface | Stack | Local component files | Files importing `@tokophi/ui` | `border` classes | `<Card` |
|---|---|---|---|---|---|
| Seller `apps/admin` | Next 16, React 19 | 85 | 129 | 470 | 202 |
| Super Admin `apps/super-admin` | Next 16, React 19 | 3 | 37 | 115 | 54 |
| Akun `apps/account` | Astro 7 + React islands | 11 | 16 | 20 | 2 |
| Affiliate `apps/affiliate` | Astro 7 + React islands | 14 | 17 | 11 | 12 |

- One library already exists: `packages/ui` with 24 primitives (`@tokophi/ui/<name>`) and 10 composed
  admin patterns (`@tokophi/ui/admin/<name>`). All four apps import `@tokophi/ui/styles.css`. There is
  no second component library to remove; the duplication is in app-local copies:
  - four badge families: Seller `order-status.tsx`, Super Admin `bits.tsx` (Status, Segment, Invoice,
    Health), Affiliate ledger states, Akun order rows;
  - three panel wrappers: `Card` used raw, Akun `Panel.astro`, Affiliate `MoneySummary.astro`;
  - four app shells with separate sidebar and header code.
- Where the lines come from: `Card` draws `ring-1 ring-foreground/10` on every instance (256 uses);
  `Table` draws `border-b` on every row; page sections add their own `border` and `divide-y` on top.
  Two of the three sources are single lines of code in the library.

## 3. Direction — "Board"

Six patterns. Each is one component in `@tokophi/ui/admin/*`, domain-free, usable from Next and from
Astro (rendered static, hydrated only when it has behaviour).

| # | Pattern | Component | What the user sees |
|---|---|---|---|
| B1 | Surface by tone | `Card` default changes; new `surface.tsx` | Soft grey canvas, white panels with no outline, a faint shadow only on raised layers. Lines remain on inputs, focus rings and table headers only |
| B2 | Status cell | `status-cell.tsx` + one tone map | A filled, full-height colour cell with glyph + word. One vocabulary for order, payment, shipment, store, invoice, commission states |
| B3 | Grouped board | `board-group.tsx` | A list split into collapsible groups by state; each group has a colour edge, a count and a sum. Rows separated by spacing and hover tone, not rules |
| B4 | View switch | `view-switch.tsx` | Same data as Tabel, Papan (columns by state) or Ringkasan; the choice is kept in the URL |
| B5 | Widgets | `stat-widget.tsx`, `distribution-bar.tsx`, existing `kpi-tile.tsx`, `chart.tsx` | Dashboard tiles: a number with delta, a segmented bar of how items split by state, a trend chart, a short queue. Clicking a segment opens the list filtered to it |
| B6 | Item panel | `item-panel.tsx` (on `sheet.tsx`) | Clicking a row opens a side panel with the essentials and the next action, without leaving the list. The full page stays one click away |

Interaction rules:
- Every colour segment, group header and widget is a link to a filtered list (URL state), so the
  dashboard is navigation, not decoration.
- Papan view moves an item with a "Pindahkan ke…" menu that offers only legal next states. Drag is an
  enhancement on top and never the only way; it is NOT in the first delivery (needs a dependency and a
  keyboard model).
- No entry animation on refresh; hover and focus feedback only.

## 4. One library — the contract

- `@tokophi/ui/<primitive>`: unchanged API. `Card` loses its outline by default; `variant="outline"`
  keeps one for the few places that need it (named in the PR).
- `@tokophi/ui/admin/<pattern>`: B1 to B6 above plus the existing ten. Domain-free by test
  (`packages/ui/src/ui-library.test.ts`): no order, store or money vocabulary inside the library; apps
  pass labels and tones in.
- `@tokophi/ui/admin/status-tones`: the single tone map (`neutral, info, progress, good, warn, bad,
  done`), each with a glyph. Apps map their own states to a tone in ONE file per app.
- App-local copies to delete when their lane lands: Super Admin `bits.tsx` badges, Akun `Panel.astro`,
  Affiliate `MoneySummary.astro` panel markup, Seller `order-status.tsx` styling (the mapping stays).
- Lanes do not edit `packages/ui`. A lane that needs something missing reports it; the library owner
  (main session) adds it once.

## 5. Phases

**F0 — Foundation (sequential, main session, one PR).**
1. Baseline: a script (`scripts/ui-line-count.mjs`) counts visible lines (elements with a rendered border, ring, outline or divider
   inside the viewport) on 8 reference screens at 1440 and 390, and stores the numbers.
2. Tokens: canvas tone, panel tone, seven status tones in light and dark, contrast checked.
3. `Card` and `Table` defaults (B1); B2 to B6 components with tests; `ui-library.test.ts` extended.
4. Shared Seller pieces that more than one lane reads move to the new patterns here, so no lane has
   to touch them: `components/admin/order-status.tsx` (read by dashboard, pesanan, pelanggan, saldo,
   the command palette) and `components/admin/recent-orders.tsx`.
5. Proof on ONE screen, the Seller dashboard, at 1440 and 390, with before and after line counts, plus
   one unchanged screen from each of the other three apps to show the new defaults did not break them.
Done when: suite green, `tsc` and `eslint` clean on both Next apps, `astro check` clean on Akun and
Affiliate, proof screenshots viewed, the line count on the Seller dashboard at least halved.

**P1 to P6 — parallel lanes (one agent, one worktree, one PR each; merged one at a time).**

| Lane | Territory | Delivers |
|---|---|---|
| P1 Seller core | `apps/admin/app/(admin)/page.tsx`, `dashboard-client.tsx`, `components/admin/dashboard/**`, `pesanan/page.tsx`, `pesanan/pesanan-client.tsx` | Widget dashboard (B5); Pesanan as grouped board with Tabel and Papan views and item panel (B3, B4, B6) |
| P2 Seller catalogue | `apps/admin/app/(admin)/{produk,pelanggan,diskon,promo,flash-sale}/**`, list screens only (editors stay for F6) | Lists on B1 to B3, status cells, line clean-up |
| P3 Seller money | `apps/admin/app/(admin)/{keuangan,saldo,analitik,affiliate,crm}/**`, `components/admin/{saldo,keuangan,analitik}/**` | Money and analytics screens as widgets (B5) and grouped boards (B3) |
| P4 Super Admin | `apps/super-admin/**` | Dashboard widgets; Toko grouped by segment; `bits.tsx` badges replaced by B2 |
| P5 Affiliate | `apps/affiliate/**` | Commission dashboard widgets; ledger as grouped board |
| P6 Akun | `apps/account/**` | Orders as grouped board by state; panels on B1 |

Each lane's brief carries: its territory, the files it must not touch, the six patterns, the size
contract, and its done-when: suite green, typecheck and lint clean for its app, browser proof at 390
and 1440 with 0 console errors and no horizontal overflow, line count reported before and after.

**F7 — Integration (sequential, main session).** The Seller screens no lane owns (pengaturan, akun,
plugin, tema list, blog, halaman, navigasi, obrolan, bantuan, files, pemasaran, and the product and
discount editors) on B1; shells
aligned (sidebar and header from one pattern where the stack allows); full `npm run test:db`; line
audit across all reference screens; BUILD-LOG, STATUS, PAGE_MAP; then deploy on the owner's word.

## 6. Risks and how each is held

| Risk | Held by |
|---|---|
| Changing `Card` and `Table` defaults moves 256 + every table at once | F0 proves it on reference screens of all four apps before any lane starts; `variant="outline"` is the escape hatch |
| A board that lets a user move an order to an illegal state | The menu lists only `ALLOWED` targets and calls the existing `setOrderStatus` action, which stays the boundary; no new status write is added |
| Colour as the only signal | `status-cell` renders glyph + word always; a test fails a tone without a glyph |
| Two lanes editing the same file | Territories above are disjoint; `packages/ui` is closed to lanes |
| Astro apps cannot hydrate everything | Library components render static by default; only view switch, group collapse and item panel hydrate |
| Dark theme regressions | Every token ships light and dark; proof screenshots include dark for the dashboard |
| Scope growth into flows and data | No data-layer or action change in any lane; anything needing one is reported, not built |

## 7. Open decisions for the owner (defaults are used unless changed)

1. Drag and drop on the Papan view: default NOT in this delivery (menu-based move only).
2. Sidebar and header: default keep the current shells and only remove their lines in F7.
3. Deploy cadence: default one deploy after F0 + P1 (the Seller proof), one after the rest.

## 8. Refinement pass (2026-12-19, against the tree at `17a44aff`)

- Territories checked against the real folders. The first draft left 16 Seller sections unowned and
  put `keuangan` in a list lane; a third Seller lane (P3 Seller money) and an explicit F7 list fix that.
- `order-status.tsx` is imported from five places across two lanes; it moved into F0.
- Akun and Affiliate already hydrate React islands (10 `client:` directives) and already import 12
  library modules, so the library reaches all four apps without a new integration.
- Only 4 `Card` uses pass their own ring or border class; the default change needs no mass edit.
- 40 files render a `Table`; its row rule changes in one place.
- The reference tool Chamjo holds mobile screens and has no entry for the named reference; the six
  patterns are described here in words instead of from captured screens.
- Lane count is 6, each one agent in its own worktree, started only after F0 is merged.

## 9. Owner addendum, 2026-12-19: precision pass and notifications

Owner's words: "Review dan scan antar halaman, isi halaman, sub menu halaman, button, dropdown, dll.
Pastikan interactive uiux … Penggunaan icon juga dimaksimalkan. Konfigurasi juga. Memastikan presisi.
Field dan kebutuhan field rapi. Sistem presisi. Notification mungkin buat list. Sound notification.
Bedakan ada order masuk, atau kebutuhan notifikasi lain."

**9.1 Precision checklist (applies to every lane and to F7).** Per screen, including its sub-menus,
tabs, dialogs, dropdowns and empty states:
1. Every dropdown and dialog opened once in a browser; none overflows at 390 px or throws.
2. Icons: each action button, dropdown item, tab and status has a fitting lucide icon (one stroke
   weight, `aria-hidden` beside its label; icon-only buttons carry an `aria-label`). The same action
   uses the same icon everywhere. No tinted icon tile (`design/admin-contract.json`).
3. Feedback: clickable rows, tiles and segments have a hover tone and a focus ring; async buttons show
   a pending state and cannot be submitted twice.
4. Precision: controls in one row share a height (32, 36 or 40 px), one gap scale, aligned baselines;
   numbers right-aligned in `tabular-nums`.
5. Fields: visible label, a hint inside the field where the format is not obvious, the right
   `type`/`inputMode`/`autoComplete`, the error under the field in Indonesian, optional fields marked
   "(opsional)". A field is removed only when its form's action provably ignores it.
6. Configuration screens: related fields grouped under a short heading, one primary Save per form in
   one position, destructive actions separated and confirmed.

**9.2 Notification centre (Seller), built by the main session.** The bell opens a LIST, not a menu.
- Two families: "Pesanan masuk" (one row per order a buyer placed in the last 48 h; orders the seller
  typed in are excluded) and "Perlu ditindak" (standing tasks with a count: transfer to confirm,
  parcels to ship, low stock, affiliate applicants, reviews to moderate, tickets answered).
- Derived live from the owning tables (`apps/admin/lib/data/notifications.ts`); no table, no migration.
- Polled every 45 s while the tab is visible (`GET /api/admin/notifications`, 401 without a session).
- Sound, synthesised (no audio files): a new order plays two rising notes twice; a task whose count
  rose plays one short note; a count that fell is silent; the first load announces nothing.
- Per device: read state and the two sound switches with a volume live in localStorage
  (Pengaturan, Notifikasi). Ceiling: they do not follow the seller to another device, and a closed tab
  cannot ring. Upgrade path: a store-scoped notifications table plus Web Push.
- Not built: Super Admin, Affiliate and Akun notification lists; email, WhatsApp or push delivery.
