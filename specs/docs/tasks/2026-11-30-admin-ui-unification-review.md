# Seller + Super Admin UI unification review — 2026-11-30

**Scope:** visual/system consistency of `apps/admin` (Seller) and `apps/super-admin` (Super Admin) against
`@tokophi/ui` (shadcn on Base UI). Read-only review at `main` `3b1ce65a`; nothing was built, run or rendered.
**Not repeated here:** the functional findings of `2026-11-16-seller-superadmin-ui-review.md` (UIR-01…26,
O-01…O-25). Where a finding below touches one of those, it says so.
**Evidence rule:** every claim cites `file:line`. Counts come from `grep` over `*.tsx` at this commit.
Items marked *(inferred)* or *(needs browser check)* were not verified at runtime.

---

## Verdict

The Seller panel already has a good, well-argued set of composed admin patterns (`PageHeader`, `EmptyState`
with three kinds, `ConfirmDelete`, `ResponsiveTable`/`DataCard`, `SearchInput`, `TabStrip`, `ListPagination`,
`KpiTile`/`DeltaBadge`). They live in `apps/admin/components/admin/`, so Super Admin cannot import them and
has re-built each one inline, a little differently every time: 14 hand-rolled page headers, 5 stat-tile
variants, about 14 ad-hoc empty `<p>` lines, hand-rolled tab buttons, its own pager, its own date and
"x ago" formatters. Both apps already share the shadcn primitives. The real gap is one layer up, plus colour.
Status colour bypasses the token system in both apps: 1,123 raw palette classes and 366 `dark:` overrides,
versus 0 in `packages/ui`. The common badge recipe (`text-amber-600` on `bg-amber-500/12`) works out to about
2.9:1 contrast (computed, not measured), which fails AA for 12 px text. The design tokens are copied three
times instead of imported. The shadcn CLI config points at paths that were deleted in July, so "use shadcn"
cannot be done the standard way today.

## Architecture recommendation

**Grow `@tokophi/ui` into the single library with two layers. Do not create a new package, and do not share
the app shells.**

```
packages/ui/src/
  styles/globals.css         ← the ONE token source (both apps @import it)
  components/ui/*            ← shadcn primitives (registry-managed)        → @tokophi/ui/<name>
  components/admin/*         ← domain-free composed admin patterns (NEW)   → @tokophi/ui/admin/<name>
```

- **Layer 1 (`ui/*`):** shadcn primitives, as today. Add missing primitives through the registry (`alert`
  first), then add **semantic tone variants** (`success`, `warning`, `info`) to `Badge`/`Alert`, backed by
  new tokens.
- **Layer 2 (`admin/*`):** the Seller patterns listed above, moved as they are, with their comments. Rule:
  **domain-free**. No `@tokophi/db` types, no `@/` app aliases, no RBAC, no data. A domain badge
  (`OrderStatusBadge`, `StatusBadge` for stores) stays in its app as a small map `status → { label, tone }`
  that renders `<Badge variant={tone}>`.
- **Shells stay separate.** `Sidebar`/`Topbar` (billing chip, store switcher, Saldo chip, RBAC nav,
  notifications) and `PlatformShell` (rank badge, store search form, operator password dialog) share little
  data and are pinned by different contract tests (`apps/super-admin/lib/platform-shell-contract.test.ts`).
  Share the small pieces (`ThemeToggle`/`useIsDark`, the nav-row class recipe, shell metrics) and keep each
  shell in its app.

**Trade-offs considered**

| Option | For | Against | Verdict |
|---|---|---|---|
| A. `@tokophi/ui` + `admin/*` subpath | No new package; both apps already depend on it, already list it in `transpilePackages` (`apps/*/next.config.ts:27`) and already `@source` it; one exports line. | `admin/*` needs `next/link` (`empty-state.tsx:4`, `responsive-table.tsx:1`), so `@tokophi/ui` gains a `next` peer dependency. | **Recommended.** The only consumers are the two Next apps (no Astro app imports `@tokophi/ui`, verified). Mark the ceiling `// lazy: next peer; swap to a render-prop link if a non-Next surface ever imports admin/*`. |
| B. New `packages/admin-kit` | Keeps `@tokophi/ui` framework-free. | New `package.json`/tsconfig, two more `transpilePackages` and `@source` entries, a second version surface. All for 2 consumers with identical deps. | Rejected until a third consumer with a different stack appears. |
| C. Shared `AppShell` component | One shell. | The shells differ in data and behaviour, and each is pinned by its own contract test. Merging couples Seller billing UI to the operator console. | Rejected. Share pieces, not the shell. |
| D. Status quo (copy per app) | Zero work. | The drift documented below *is* this option's result. | Rejected. |
| E. Adopt the shadcn `Sidebar` block | Registry-standard shell. | Rewrites two working, test-pinned shells for no user-visible gain. | Out of scope; revisit only if a shell is rebuilt anyway. |

## Findings

Severity: **P1** = blocks the unification goal, or a user-visible accessibility/safety failure ·
**P2** = drift users see, or a real bug class · **P3** = tidy-up.

| ID | Sev | Area | Evidence | Recommendation |
|---|---|---|---|---|
| UX-01 | P1 | Pattern layer missing | Seller's patterns are app-local (`apps/admin/components/admin/{page-header,empty-state,confirm-delete,responsive-table,search-input,tab-strip,list-pagination}.tsx`, `dashboard/kpi-tile.tsx`). Super Admin imports none of them; its own components are only `components/bits.tsx` and `route-denied.tsx`. Adoption in Seller: PageHeader 37 files, ConfirmDelete 21, SearchInput 13, EmptyState 11. | Move them to `@tokophi/ui/admin/*` unchanged (Phase 3), then adopt them in Super Admin (Phase 4). |
| UX-02 | P1 | Status colour / contrast | 1,123 raw palette classes in the two apps (admin `app` 611, admin `components` 193, of which 25 are storefront previews under `components/theme/` and are legitimate; super `app` 277, `bits.tsx` 42) and 366 `dark:` colour overrides. `packages/ui/src`: 0. The recipe `bg-X-500/12 text-X-600 dark:text-X-400` appears 36× for emerald and 36× for amber. Computed contrast on white (approximate sRGB of Tailwind v4 oklch values): amber-600 on amber-500/12 ≈ **2.9:1**, orange-600 ≈ 3.2:1, emerald-600 ≈ 3.3:1, sky-600 ≈ 3.6:1. AA needs 4.5:1 for 12 px `Badge` text. Seller's `order-status.tsx:7` already uses amber-700 (≈4.5:1), so someone noticed once. *(Computed, needs browser contrast check.)* | Add `--success`/`--warning`/`--info` (+ `-foreground`) tokens in both themes, tuned to ≥4.5:1, plus `Badge`/`Alert` variants (Phase 2). Convert status maps to `variant=` (Phase 5). Add a ratchet guard on the raw-palette count. |
| UX-03 | P1 | Confirm before destructive | Super Admin store detail "Hapus" user deletes the `store_users` row on one click: `apps/super-admin/app/(platform)/toko/[id]/store-detail.tsx:374` → `removeStoreUser` (`apps/super-admin/lib/actions.ts:1271`, `.delete` at `:1286`). Not in O-09, which lists Cabut VIP and password resets only. Super Admin has no confirm component at all. | Use the shared `ConfirmDelete` (Phase 4b). Fold in O-09's Super Admin items in the same PR. |
| UX-04 | P2 | Tokens triplicated | `packages/ui/src/styles/globals.css` (151 lines) is exported as `@tokophi/ui/styles.css` (`packages/ui/package.json` exports) but **imported by nothing**. `apps/super-admin/app/globals.css:1-151` is a byte-identical copy (diffed). `apps/admin/app/globals.css:27-183` repeats the same block and adds app-only parts: storefront preview tokens `:14-25`, scrollbars `:151-162`. Identical today, so the risk is future drift: a brand change needs three edits. | Both apps `@import "@tokophi/ui/styles.css"` and keep only their extras (Phase 1). |
| UX-05 | P2 | shadcn CLI broken | Only `apps/admin/components.json` exists. Its aliases `ui: "@/components/ui"` and `utils: "@/lib/utils"` point at paths deleted on 2026-07-14 (verified absent). `npx shadcn add` there would recreate the deleted local copy. `packages/ui` and `apps/super-admin` have no `components.json`, although both apps install `shadcn` 4.23 as a devDependency. | Add `packages/ui/components.json` (style `base-nova`, aliases into the package) and point the app configs at `@tokophi/ui` per the shadcn monorepo docs. Verify flags with the installed CLI's `--help` (Phase 1). |
| UX-06 | P2 | Page header drift | Super Admin has 14 hand-rolled page `<h1>` blocks and 0 `PageHeader`: `(platform)/page.tsx:139-144`, `toko/toko-client.tsx:226-229` (empty description slot left as a blank line), `paket/paket-client.tsx:79-82`, `analitik/page.tsx:68-71`, `pencairan/page.tsx:25`, `tiket/page.tsx:18`, `kode-daftar/page.tsx:18`, `pengiriman/page.tsx:35`, `pengaturan/pengaturan-client.tsx:279`, `log-sistem/page.tsx:62`, `affiliate/page.tsx:35`, `toko/[id]/store-detail.tsx:212`, `tiket/[id]/thread-client.tsx:46`, `update-log/update-log-client.tsx:130` (`font-semibold`; the others use `font-bold`). Seller's `PageHeader` (`page-header.tsx:3-8`) adds `line-clamp-2`, `mb-5` and a wrapping action slot. | Adopt `PageHeader` on every Super Admin list/index page (Phase 4a). Detail pages keep their `text-xl` title (a de-facto convention in both apps: list = 2xl, detail/editor = xl). |
| UX-07 | P2 | Stat/KPI tile drift | Five shapes for one tile. Super Admin: `analitik/page.tsx:76-84`, `paket/paket-client.tsx:87-95`, `toko/toko-client.tsx:269-277`, `toko/[id]/store-detail.tsx:264-271` (`Card gap-0 p-5`, `text-sm` label, `size-8` icon square); the dashboard uses `Card size="sm"` + `text-xl` + `text-xs` label (`(platform)/page.tsx:150-158`); refund queue uses `mt-1 text-2xl` (`pencairan/refund-queue.tsx:107-124`). Seller: `KpiTile` (`dashboard/kpi-tile.tsx:92-127`: `text-xs` label, `leading-none` figure, inline icon) plus 8 hand-rolled copies (`crm/page.tsx:174`, `crm/followup/followup-client.tsx:293`, `pelanggan/pelanggan-client.tsx:359`, `pelanggan/keranjang/keranjang-client.tsx:136`, `pelanggan/ulasan/ulasan-client.tsx:137,152,164`, `pemasaran/pemasaran-client.tsx:123`). | One `KpiTile` in `@tokophi/ui/admin/kpi-tile` (`badge` optional), used by both (Phase 4a). |
| UX-08 | P2 | Decoration the 2026-11-03 review rejected | Tinted icon squares per category on the Toko stat row (`toko/toko-client.tsx:123-126`, rendered `:272`). Gradient + hover-lift + shadow card in the Seller sidebar (`panduan-card.tsx:16`, mounted `sidebar.tsx:51`). Super Admin deliberately removed its own gradient sidebar card (`platform-shell.tsx:193-196` comment) and pins its absence in a test (`platform-shell-contract.test.ts`, "ornament" assertion). | Drop the tints when the tiles move to `KpiTile` (Phase 4a). PanduanCard: owner decision D3. |
| UX-09 | P2 | Empty states | Super Admin has about 14 ad-hoc empties: `toko/toko-client.tsx:429`, `toko/[id]/store-detail.tsx:380,399,419`, `toko/[id]/saldo-section.tsx:207,250`, `(platform)/page.tsx:467`, `analitik/page.tsx:168`, `pengiriman/pengiriman-client.tsx:157`, `pengaturan/pengaturan-client.tsx:654`, `update-log/update-log-client.tsx:173`, `log-sistem/page.tsx:104`, `kode-daftar/kode-daftar-client.tsx:158`, `affiliate/affiliate-accounts-client.tsx:58`. Some already separate "filtered" from "first-run" by hand (`log-sistem/page.tsx:104`, `affiliate-accounts-client.tsx:58`), which is exactly `EmptyState kind`. Seller still has 7 ad-hoc empties (e.g. `obrolan/obrolan-client.tsx:142`, `tema/tema-client.tsx:450`, `akun/langganan/page.tsx:145`, `dashboard-client.tsx:184`). | `EmptyState` with `kind="kosong" \| "filter"` (Phase 4a; Seller remainder in the same or the next PR). |
| UX-10 | P2 | Tabs/filters | Super Admin hand-rolls segment tabs as plain `<button>`s with an active class and no `role="tab"`/`aria-selected`/`aria-pressed`: `toko/toko-client.tsx:283-299`, `tiket/tiket-client.tsx:34-35`, `pencairan/pencairan-client.tsx:197-203` (checked: no ARIA state on those lines). Only `paket/paket-client.tsx` uses `@tokophi/ui/tabs`. Seller uses `Tabs` in 11 files plus `TabStrip` for phone overflow. | `Tabs` + `TabsList` inside `TabStrip` (Phase 4b). AT behaviour *needs browser check*. |
| UX-11 | P2 | Account menu a11y | Super Admin's account menu puts raw `<button>`s inside `DropdownMenuContent` (`platform-shell.tsx:265-279`), so they are not Base UI `Menu.Item`s and probably miss arrow-key roving focus *(inferred; needs browser check)*. Seller uses `DropdownMenuItem` (`topbar.tsx:341-349`). Both colour "Keluar" with a class (`topbar.tsx:349` `text-destructive`) instead of the primitive's `variant="destructive"` (`packages/ui/src/components/ui/dropdown-menu.tsx:84`). | `DropdownMenuItem` (form submit via `render`/`onClick`) with `variant="destructive"` (Phase 6). |
| UX-12 | P2 | Dates in client components | `packages/lib/src/format.ts:80-105` documents that a client-rendered date without `timeZone` caused React #418 and shifted rows across midnight, and provides `dateShort`/`dateTimeShort` pinned to WIB. Only 3 files use them. Client components (`"use client"` verified) still call `toLocale*("id-ID")` with no `timeZone`: Super Admin `toko/[id]/saldo-section.tsx:45-47` (also shadows the shared name `dateShort` with a different format), `tiket/[id]/thread-client.tsx:17`, `pencairan/refund-queue.tsx:192`, `pencairan/pencairan-client.tsx:266`; Seller `affiliate/affiliate-client.tsx:59`, `components/admin/obrolan/thread.tsx:21`, `components/admin/pengaturan/pengguna-card.tsx:33`. | Use `@tokophi/lib/format` `dateShort`/`dateTimeShort` (Phase 7). Hydration warnings *need browser check*. |
| UX-13 | P2 | Tables on phones | Super Admin has 9 table screens. Only `affiliate/affiliate-accounts-client.tsx` has a phone card fallback. The rest scroll sideways inside `overflow-x-auto` (`(platform)/page.tsx:418`, `toko/toko-client.tsx:334`, `toko/[id]/saldo-section.tsx:252`, `log-sistem/page.tsx:107`, `paket/paket-client.tsx:149`, `pengiriman/pengiriman-client.tsx:161,223,281`), which is the exact pattern `responsive-table.tsx:6-12` argues against. Toko is already O-13. | `ResponsiveTable` + `DataCard` per screen (Phase 8; size depends on owner decision D4). |
| UX-14 | P2 | Callouts / alerts | 36 hand-rolled callout boxes (`border-X/NN bg-X/5`), 26 in Seller and 10 in Super Admin; e.g. `sidebar.tsx:9-12,39`, `(platform)/page.tsx:193,201`. There is no `Alert` primitive in `packages/ui`. Money-owed uses a third red family, `rose-*` (`(platform)/page.tsx:367-369`, `pencairan/refund-queue.tsx:107-110`, `analitik/page.tsx:114`), next to `red-*` and `destructive`. | Add `alert` from the registry with tone variants (Phase 2), convert callouts (Phase 5). `rose`/`red` → `destructive`. |
| UX-15 | P2 | Native `confirm()` | Seller order detail voids a shipment through the browser's `confirm()` (`pesanan/[id]/order-detail.tsx:409`). That is browser chrome, unstyled, and on an `en-US` browser it shows "OK/Cancel". Every other destructive step uses `ConfirmDelete`. (`window.confirm` for unsaved-changes navigation in `produk/[id]/product-editor.tsx:536` and `tema/[id]/builder-client.tsx:162` is acceptable: it is a leave-page guard.) | `ConfirmDelete` (Phase 4b). |
| UX-16 | P3 | Shell metrics drift | Header `h-16` (`topbar.tsx:188`) vs `h-14` (`platform-shell.tsx:201`). Sidebar `w-64 … lg:flex h-dvh` (`sidebar.tsx:31`) vs `w-60 … md:flex h-svh` (`platform-shell.tsx:178`). Group label `text-[11px] font-semibold uppercase tracking-wider` (`nav-links.tsx:167`) vs `font-mono text-[10.5px] … tracking-[0.16em] /70` (`platform-shell.tsx:115`). Nav count: `Badge` (`nav-links.tsx:104`) vs a hand-rolled amber pill (`platform-shell.tsx:98`). `scrollbar-none` exists only in Seller (`apps/admin/app/globals.css:160`). The breakpoint difference may be deliberate (the Seller bar carries more controls). | Align label, count badge and heights to one recipe; keep breakpoints per app unless the owner decides otherwise (D2) (Phase 6). |
| UX-17 | P3 | Duplicated helpers | `useIsDark` + `ThemeToggle`: `topbar.tsx:41-72` and `platform-shell.tsx:46-70`, with the same `themeScript` in both root layouts (`apps/admin/app/layout.tsx:17`, `apps/super-admin/app/layout.tsx:17`). `initials()`: `apps/admin/components/admin/initials.ts:5`, `apps/super-admin/components/bits.tsx:12`, inline at `platform-shell.tsx:139`. Five "x ago" copies with different rounding (`(platform)/page.tsx:115`, `tiket/tiket-client.tsx:16`, `pencairan/pencairan-client.tsx:49`, `pencairan/refund-queue.tsx:55`, Seller `obrolan/obrolan-client.tsx:20`) next to `timeAgo` (`packages/lib/src/format.ts:72`). | `initials` → `@tokophi/lib`; `ThemeToggle` → `@tokophi/ui/admin/theme-toggle` (Phase 6); `ago` → `timeAgo` (Phase 7, keep `"belum pernah"` for `null` at the call site). |
| UX-18 | P3 | Pagination ×4 | Seller `ListPagination` (client state, fixed size 10, `list-pagination.tsx:13`), Seller `saldo/saldo-pager.tsx:23` (links), Super Admin primitives inline (`log-sistem/page.tsx:13-20`, `update-log/update-log-client.tsx:15`), and a custom `PageButton` (`toko/[id]/saldo-section.tsx:49-63`). `apps/super-admin/lib/list-page.ts` header notes the size constant "is NOT importable from here". | One shared `ListPagination` that takes `pageSize` and either `onPageChange` or `hrefFor(page)` (Phase 7). Keep `list-page.ts` (pure, tested) as the decision module. |
| UX-19 | P3 | Charts | Super Admin `revenue-chart.tsx:14-33` uses raw `ResponsiveContainer` + inline tooltip `contentStyle`; Seller uses `@tokophi/ui/chart` `ChartContainer` (`sales-chart.tsx:13`). | `ChartContainer` + `ChartTooltipContent` (Phase 7). |
| UX-20 | P3 | Unused / trap primitives | Zero consumers: `select.tsx` (CLAUDE.md forbids it), `skeleton.tsx`, `tooltip.tsx`, `scroll-area.tsx` (`progress` has 1). No `loading.tsx` anywhere in either app, so a navigation shows no skeleton *(the actual navigation feel needs a browser check)*. | Delete `select.tsx` (it invites the forbidden API). Keep `skeleton`; add one route-group `loading.tsx` per app only if the browser check shows a blank wait (Phase 8). |
| UX-21 | P3 | Toast wording | Super Admin success toasts end with a period 12/12; Seller 45/78. | Rule: a toast is one sentence ending in a period. Fix as files are touched; not worth a sweep PR. |
| UX-22 | P3 | Page widths | `max-w-[1400px]` ×19, `[1100px]` ×7, `5xl` ×5, `6xl` ×3, `4xl`/`3xl`/`[800px]`. Lists/dashboards consistently use 1400 in both apps. Forms vary. | No component. Document it: list/dashboard = `max-w-[1400px]`, form/editor = `max-w-3xl` (wide editors `max-w-5xl`). Fix when touched. |

**Not duplicates (do not merge):** Seller `pelanggan/segment-badge.tsx` (customer RFM segment) vs Super Admin
`bits.tsx:51` `SegmentBadge` (store billing segment) are different domains with the same name. `TICKET_UI` in
`apps/admin/app/(admin)/bantuan/ticket-status.tsx:4` vs `apps/super-admin/app/(platform)/tiket/tiket-client.tsx:11`
use different labels on purpose ("Menunggu balasan" for the merchant, "Perlu dibalas" for us). Share the
tone, keep each app's labels.

## Phased plan

One PR per phase, each from a fresh `origin/main`. "Both builds" = `npm run build:admin && npm run build:super`.
"Lint" = `npm run lint` (`next build` does not run ESLint). Every UI phase needs rendered evidence at 390 px and
1440 px, light + dark, 0 console errors, on the screens it touches (CLAUDE.md "Adding a screen" §4).

### Phase 1 — One token source + working shadcn CLI (S)
- **DONE 2026-11-30 (branch `feat/ui-unify-1-tokens`):** both apps' `globals.css` start with `@import "@tokophi/ui/styles.css"`; the package scans its own `src` (`@source ".."`), so the apps' `@source "../../../packages/ui/src"` is gone. Seller keeps only what is its own (storefront preview `@theme`, the thin page scrollbar, `scrollbar-none`). `packages/ui/components.json` added (aliases resolve into `packages/ui/src`, `shadcn info` confirmed); the stale `apps/admin/components.json` (pointing at the deleted local copy) removed. **Finding:** shadcn CLI 4.23 writes `import { cn } from "cn"` into every registry component regardless of `aliases.utils`, and tries `npm install cn` (refused here by `EALLOWSCRIPTS`). So the workflow is `npx shadcn view <name>` → write the file with `import { cn } from "../../lib/utils"`; guard `packages/ui/src/ui-library.test.ts` fails on a `from "cn"` import and on any app that re-copies the tokens.
- **Scope:** both `globals.css` replace the shared block with `@import "@tokophi/ui/styles.css"`. Move
  `@source "../components"` (relative to the package stylesheet) into the package file, so consumers no
  longer need `@source "../../../packages/ui/src"`. Seller keeps the storefront preview `@theme` block and its
  scrollbar rules; decide whether the thin page scrollbar moves into the shared file (a visible change for
  Super Admin, so note it in the PR). Add `packages/ui/components.json`; fix the app configs' aliases.
- **Files:** `packages/ui/src/styles/globals.css`, `apps/admin/app/globals.css`,
  `apps/super-admin/app/globals.css`, `packages/ui/components.json` (new), `apps/admin/components.json`,
  `apps/super-admin/components.json` (new, only if the CLI needs one per app).
- **Done when:** both builds + lint pass. In a browser, `getComputedStyle(document.documentElement)` gives the
  same `--primary`/`--radius`/`--chart-1` on both apps, light and dark. A dialog, a badge and a table render
  styled on both (proves the `@source` move). `npx shadcn add alert --dry-run` (from the configured location)
  targets `packages/ui/src/components/ui/`. `rg -c "oklch\(" apps/*/app/globals.css` shows only app-specific
  tokens.
- **Risk:** Tailwind v4 resolving the package `@import` and the relative `@source`. If classes go missing,
  the build passes but the UI is unstyled, so the browser check is the gate, not the build.

### Phase 2 — Semantic tone tokens, `Badge` variants, `Alert` (S)
- **DONE 2026-11-30 (branch `feat/ui-unify-2-tones`):** `--success`, `--warning`, `--info` (light + dark) in the shared stylesheet, mapped as `--color-*`; `Badge` variants `success | warning | info` (shape of `destructive`); registry `Alert` added with the same three tones (body text stays foreground). Lightness chosen by measurement. **Rendered** contrast (production build, text on its own `/10` light or `/20` dark fill): light success 4.99 · warning 4.91 · info 5.12; dark 5.19–6.47 — all ≥ 4.5:1 on `--card` and `--background`. Guard `packages/ui/src/tone-contrast.test.ts` (13) recomputes it from the stylesheet; red when `--warning` is raised to L 0.62. **New finding:** the EXISTING `destructive` badge renders **3.97:1** in light mode (fails AA) — left unchanged here (it is shadcn's stock token and used across both apps); fixing it is a one-token change for phase 5.
- **Scope:** add `--success`, `--warning`, `--info` + `-foreground` (light and dark) to the shared stylesheet
  and map them in `@theme inline`. Add `success | warning | info` to `badgeVariants` (`badge.tsx:7-28`), using
  the existing `destructive` variant's shape (`/10` fill, token text). `shadcn add alert`, then give it the
  same tone variants. No call-site changes.
- **Done when:** both builds pass. A contrast check (browser devtools or a script over computed colours)
  records ≥4.5:1 for each badge variant's text at 12 px on `--card` and `--background`, in both themes, in
  BUILD-LOG.
- **Risk:** low. Additive only.

### Phase 3 — Create `@tokophi/ui/admin/*` by MOVING Seller's patterns (M, mechanical)
- **DONE 2026-11-30 (branch `feat/ui-unify-3-admin-kit`):** `git mv` of `page-header`, `empty-state`, `confirm-delete`, `responsive-table`, `search-input`, `tab-strip`, `list-pagination`, `dashboard/kpi-tile` → `packages/ui/src/components/admin/` (comments intact, relative imports inside the package); export `"./admin/*"`; `@tokophi/lib` dependency + `next` peer. 48 Seller files' import lines rewritten, no shims. Guard: `ui-library.test.ts` "the shared package stays domain-free" (no `@tokophi/db`, `@/`, relative path out of the package, `next/headers|server|navigation`, `server-only`, `"use server"`), each rule proved red on a planted file. Equivalence: Seller compiled CSS **byte-identical**; Super Admin gains the moved components' classes only (0 of its 1167 selectors lost or changed); 16 Seller renders (8 routes × 1440/390, private clone) identical to `main` except one icon that also flips 16↔18 px when `main` is compared with itself.
- **Scope:** move `page-header`, `empty-state`, `confirm-delete`, `responsive-table`, `search-input`,
  `tab-strip`, `list-pagination`, and `dashboard/kpi-tile` (as `kpi-tile`) into
  `packages/ui/src/components/admin/`, comments intact. Add `"./admin/*"` to the exports and `next` as a peer
  dependency. Rewrite imports in `apps/admin` (import lines only, no shims). Add a guard test:
  `packages/ui/src` imports no `@tokophi/db`, no `@/`, no `next/headers`/`server-only` (prove it red against a
  mutated copy).
- **Files:** the 8 components; their importers (PageHeader 37, ConfirmDelete 21, SearchInput 13, EmptyState 11,
  ListPagination 5, ResponsiveTable 4, KpiTile 4, TabStrip 3); `packages/ui/package.json`;
  `apps/admin/lib/no-silent-delete.test.ts:105-107` (its import-path regex pins `@/components/admin/confirm-delete`);
  `apps/admin/lib/form-labels.test.tsx:11`; `specs/docs/CODE_MAP.md`; regenerate `PAGE_MAP.md`
  (`node scripts/gen-page-map.mjs`).
- **Done when:** `npm test` (the `no-silent-delete` mutation proofs still go red), both builds, lint;
  `rg "components/admin/(page-header|empty-state|confirm-delete|responsive-table|search-input|tab-strip|list-pagination)|dashboard/kpi-tile" apps`
  returns nothing; screenshots of `/pesanan`, `/produk`, `/analitik` show no visual change.
- **Risk:** low. A pure move; the path-pinning tests above are the known traps.

### Phase 4a — Super Admin adopts header, tiles, empties (M)
- **PART 1 DONE 2026-11-30 (branch `feat/ui-unify-4a-sa-adopt`): headers + tiles.** `PageHeader` on all 12 Super Admin index pages (`rg "<h1"` in `(platform)` now finds only the two detail pages, `error.tsx`, `not-found.tsx`); the decorative title icons on Log Sistem / Akun Affiliate dropped. `KpiTile` replaces the hand-rolled `gap-0 p-5` tiles on Toko, Analitik, Paket and the store page (`rg 'gap-0 p-5'` → 0); the tinted icon squares are gone (UX-08). `PageHeader.desc` widened to `ReactNode` and `KpiTile.badge` made optional (both used by Super Admin; Seller unchanged). **Left for part 2:** EmptyState for the ~14 empties (UX-09); the Dashboard's dense 6-up `size="sm"` KPI row kept as is (a different, deliberate density — revisit with the owner).
- **PART 2 DONE 2026-11-30 (branch `feat/ui-unify-4a2-empty`):** `@tokophi/ui/admin/empty-state` on the list-level empties — Toko (`kosong` vs `filter`, told apart), Tiket, Pencairan, refund queue, Pengiriman (both), Log Sistem and Akun Affiliate (`filter` vs `kosong`; the page's own "Hapus filter/pencarian" button is referenced, not duplicated), Paket invoices, store-page transactions. Inline one-line empties inside small cards (store members/invoices/activity, dashboard activity, kode daftar, operator team, geo) kept as text on purpose: a 56 px illustrated block inside a 4-row card is noise. **Dashboard (owner-approved recommendation):** the six KPIs are `KpiTile`s in two rows of three (our money: MRR · ARR · Diterima; operations: Saldo merchant · Toko aktif · Pendaftar baru); the sky-blue Saldo figure dropped (its caption already says "bukan pendapatan kami").
- **Scope:** `PageHeader` on the 13 index/list headers in UX-06. `KpiTile` replaces the 5 tile shapes (UX-07),
  dropping the tinted icon squares (UX-08). `EmptyState` for the ~14 empties (UX-09), using `kind="filter"`
  where the screen already tells the cases apart.
- **Done when:** in `apps/super-admin/app/(platform)`, `rg "<h1"` finds only the detail pages, the error page
  and the not-found page; `rg 'className="gap-0 p-5"'` finds 0. Screenshots of every touched screen at both
  widths; console clean.
- **Risk:** visual only. `platform-shell-contract.test.ts` is unaffected.

### Phase 4b — Behaviour patterns: confirm + tabs (S–M)
- **DONE 2026-11-30 (branch `feat/ui-unify-4b-confirm`):** confirm dialog (`@tokophi/ui/admin/confirm-delete`) in front of: store page — remove member, reset member password, reset owner password, Cabut VIP (×2); Pengaturan — reset another operator's password; Seller order page — void shipment (was the browser's `confirm()`). Cabut VIP's copy states the OUTCOME, computed server-side (`getStoreBillingIfUncomped` = `computeBilling` with `comped: false`) — e.g. "Toko langsung masuk mode baca-saja …" — instead of the old toast "kembali berbayar". Real tabs (`Tabs`/`TabsList`/`TabsTrigger` in `TabStrip`) on Toko, Tiket and Pencairan: `role=tablist/tab`, `aria-selected`, arrow-key navigation; same count chip as Seller's Pesanan. Guard `apps/super-admin/lib/no-one-click-destroy.test.ts` (red against `main`'s store page).
- **Scope:** `ConfirmDelete` before Super Admin "Hapus" user (UX-03) and the O-09 Super Admin items (Cabut VIP,
  the three password resets). Seller shipment void (UX-15). `Tabs` + `TabStrip` for the hand-rolled tabs
  (UX-10). Extend `no-silent-delete.test.ts`, or add a Super Admin twin, so the new confirms are pinned.
- **Done when:** the browser shows each dialog opening, and "Batal" leaves the DB row unchanged (SQL before and
  after, on a clone or test DB, never the shared `tokophi` DB without announcing). Tabs are keyboard-operable,
  with the active tab announced (accessibility tree snapshot). The guard is red on a mutated copy.
- **Risk:** medium. These are behaviour changes on operator money/access screens.

### Phase 5 — Status colour onto tokens (M–L; split 5a Super Admin, 5b Seller)
- **DONE (Phase 5a Super Admin + WCAG AA `--destructive` fix) 2026-12-02 (branch `feat/ui-unify-5a-sa-tones-contrast`):**
  - Tuned light `--destructive` in `packages/ui/src/styles/globals.css` from `oklch(0.577 0.245 27.325)` (3.97:1 on `/10` fill, failed AA) to `oklch(0.52 0.22 27.325)` (5.01:1 badge contrast, 6.02:1 solid white button) and pinned `"destructive"` alongside `success`/`warning`/`info` in `packages/ui/src/tone-contrast.test.ts` (17/17 pass).
  - Converted ALL 115 raw Tailwind palette lines across 17 Super Admin source files (`components/bits.tsx`, `lib/health-types.ts`, `platform-shell.tsx`, `(platform)/page.tsx`, `analitik/page.tsx`, `paket/paket-client.tsx`, `pencairan/{page,pencairan-client,refund-queue}.tsx`, `pengaturan/{pengaturan-client,mengantar-panel,provider-keys}.tsx`, `pengiriman/pengiriman-client.tsx`, `tiket/{tiket-client,[id]/thread-client}.tsx`, `toko/{toko-client,[id]/store-detail,[id]/saldo-section}.tsx`, `affiliate/affiliate-accounts-client.tsx`) to semantic status/chart tokens (`success`/`warning`/`info`/`destructive`/`primary`/`secondary`/`chart-*`), `<Badge variant>`, and `<Alert variant>`. Raw palette count in `apps/super-admin`: **115 → 0**, pinned permanently by `test/raw-palette-ratchet.test.ts` (with mutation self-proof).
  - **Phase 5b (Seller)** remains gated on owner decision **D1** (`order-status.tsx` 6-state tone mapping).
- **Scope:** every status map becomes `status → { label, tone }` and renders `<Badge variant={tone}>`.
  Super Admin: `bits.tsx:22-119`, `toko/[id]/saldo-section.tsx:27-41`, `pencairan/*`, `tiket-client.tsx:11`,
  `pengiriman-client.tsx:38`, dashboard queue tiles. Seller: `order-status.tsx` (after owner decision D1),
  `bantuan/ticket-status.tsx`, `pelanggan/*-badge.tsx`, `dashboard/kpi-tile.tsx:52-56`, `live-activity.tsx:8-13`,
  `dashboard/action-queue.tsx:16-20`, then the callouts → `Alert` (UX-14). Add a **ratchet test**: count raw
  palette classes in `apps/admin/{app,components}` (excluding `components/theme/**` storefront previews and
  brand hexes) and `apps/super-admin`; fail if the count rises above the stored baseline; each PR lowers it.
- **Done when:** the ratchet baseline drops by the converted count (target: under 150 from 1,123); contrast
  re-checked on the busiest screens (`/pesanan`, `/toko`, `/pencairan`) in both themes; screenshots.
- **Risk:** medium. A colour carries meaning (e.g. Retur ≠ Batal, `order-status.tsx:11-13`). Decide D1 before
  starting 5b.

### Phase 6 — Shell alignment without merging shells (S)
- **DONE (unblocked scope) 2026-12-01 (branch `feat/ui-unify-6-7-cleanup`):** shared `ThemeToggle` / `useIsDark` / `useThemeToggle` in `@tokophi/ui/admin/theme-toggle` adopted by both Seller `topbar.tsx` and Super Admin `platform-shell.tsx`; shared `initials()` moved to `@tokophi/lib/format` (re-exported in Seller & Super Admin); Super Admin account menu converted to accessible `DropdownMenuItem` (`variant="destructive"` on `"Keluar"` in both shells); Super Admin nav count pill converted to `<Badge variant="secondary">` and sidebar group-label typography aligned; `platform-shell-contract.test.ts` updated. Header height / sidebar width remain gated on **D2**; `PanduanCard` remains gated on **D3**.
- **Scope:** `ThemeToggle`/`useIsDark` → `@tokophi/ui/admin/theme-toggle`, used by both shells. Super Admin
  account menu → `DropdownMenuItem` with `variant="destructive"` for Keluar (UX-11). Nav count → `Badge`. One
  group-label recipe; header height and sidebar width per D2. `initials` → `@tokophi/lib`.
- **Files:** `topbar.tsx`, `platform-shell.tsx`, `nav-links.tsx`, `bits.tsx`, `initials.ts`;
  `platform-shell-contract.test.ts` (asserts `function ThemeToggle` *inside* the shell; change it to assert the
  shared import is rendered).
- **Done when:** tests + both builds; keyboard-only run through both account menus (arrow keys reach every
  item); screenshots of both shells at 390/1024/1440.
- **Risk:** low–medium, because two shell contract tests are touched.

### Phase 7 — Formatting and small duplicates (S)
- **DONE 2026-12-01 + 2026-12-02:**
  - Formatters, `timeAgo`, `RevenueChart` (`feat/ui-unify-6-7-cleanup`, PR #525): all 7 unpinned `"use client"` Date `toLocale*` sites replaced with WIB-pinned `dateShort`/`dateTimeShort` from `@tokophi/lib/format` and guarded permanently by `test/client-date-timezone.test.ts`; 5 duplicate UI `ago()` helpers replaced with `timeAgo`; `apps/super-admin/app/(platform)/revenue-chart.tsx` converted to `@tokophi/ui/chart` `ChartContainer` + `ChartTooltipContent`. Verified in UTC Chrome with 0 hydration warnings.
  - Shared `ListPagination` (`feat/ui-unify-5a-sa-tones-contrast`, 2026-12-02): extended `@tokophi/ui/admin/list-pagination` to server-safe dual mode (`hrefFor` real links OR `onPageChange` with explicit Enter/Space handling and no `href="#"`, custom `pageSize`, `<PaginationEllipsis />`, `className`) and adopted across Super Admin `toko/[id]/saldo-section.tsx` (removing custom `PageButton`), `log-sistem/page.tsx` (Server Component), and `update-log/update-log-client.tsx` (Client Component). Pinned by `test/pagination-keyboard.test.ts` and `packages/ui/src/ui-library.test.ts`.
- **Scope:** dates → `dateShort`/`dateTimeShort` (UX-12); `ago` → `timeAgo` (UX-17); a shared `ListPagination`
  with `pageSize` + `hrefFor` (UX-18), replacing `saldo-section.tsx` `PageButton` and `saldo-pager.tsx`;
  `RevenueChart` → `ChartContainer` (UX-19).
- **Done when:** `rg 'toLocale(Date|Time)?String\("id-ID"' apps/*/app apps/admin/components` finds none
  without `timeZone`; with the browser TZ set to UTC, `/toko/[id]`, `/pencairan`, `/tiket/[id]` and Seller
  `/affiliate` show no hydration error; `test/pagination-keyboard.test.ts` green.
- **Risk:** low.

### Phase 8 — Optional, owner-sized: phone tables, loading, cleanup (M)
- **SAFE CLEANUP DONE 2026-12-01 (branch `feat/ui-unify-6-7-cleanup`):** deleted unused `packages/ui/src/components/ui/select.tsx` (0 importers) and dead `apps/super-admin/lib/session.ts` (`impersonation.test.ts` updated to assert absence). Super Admin mobile table conversion remains gated on **D4**.
- **Scope:** `ResponsiveTable` for the Super Admin tables in UX-13 (per D4). One `loading.tsx` per route group
  only if the browser check shows a blank wait (UX-20). Delete `select.tsx`.
- **Done when:** no horizontal scroll inside a table at 390 px on the converted screens; build passes after the
  deletion (0 importers, verified).

## Owner decisions needed

- **D1 · Order status tones.** Six order states vs five semantic tones. Keep the categorical blue/violet for
  Baru/Dikirim, or map Baru = info, Diproses = warning, Dikirim = info, Selesai = success, Batal = destructive,
  Retur = warning-strong? Retur must stay distinct from Batal (`order-status.tsx:11-13`).
- **D2 · Shell metrics.** One header height (64 vs 56 px) and sidebar width (256 vs 240 px) for both, or keep the
  Seller's larger chrome? Breakpoint (`lg` vs `md`) can stay per app.
- **D3 · PanduanCard** (`panduan-card.tsx:16`): keep it as the one accent in the Seller sidebar, or make it a
  plain row in line with the 2026-11-03 restraint ruling?
- **D4 · Super Admin on phones.** Operators rarely work on a phone. Convert all 9 tables (Phase 8), or only Toko
  (O-13) and Pencairan?

## Out of scope

- The functional findings O-01…O-25 of the 2026-11-16 review (except where a phase above folds one in, as named).
- Renaming anything (`apps/admin`, packages, routes, identifiers). "Seller" stays copy-only.
- `apps/admin/lib/**` (tenant/RBAC/data). It is app-local by design.
- Storefront, landing, account, affiliate and docs (Astro, their own design language). `apps/admin/components/theme/**`
  (Store Builder previews) deliberately use the storefront palette (`apps/admin/app/globals.css:7-25`).
- Adopting the shadcn `Sidebar` block, or a single shared `AppShell` (see Architecture, options C and E).
- A Storybook or a visual-regression harness. Screenshots per PR are the evidence here.
- A shared message-thread component for the near-identical ticket threads
  (`apps/admin/app/(admin)/bantuan/[id]/thread-client.tsx`, `apps/super-admin/app/(platform)/tiket/[id]/thread-client.tsx`;
  95 diff lines). The gain is small. Revisit if either is redesigned.
- Dark-mode redesign. The contrast checks in Phases 2 and 5 cover both themes, but no new dark palette is proposed.
