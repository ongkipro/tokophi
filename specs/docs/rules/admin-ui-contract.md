# Admin UI contract — Seller + Super Admin (volum-default, adopted 2026-12-08)

The owner asked (2026-12-08) for the Seller admin to take the **volum-admin** look and geometry:
pages, menus, columns, sidebar, headlines. Super Admin follows because it shares `@tokophi/ui`.
What we adopted is the **contract**, never the components: volum-admin is Radix-based; TokoΦ stays
on ONE library, shadcn `base-nova` on Base UI in `packages/ui` (`npx shadcn@latest info --json` in
`packages/ui`: `base: "base"`, `iconLibrary: "lucide"`).

Contract file: `design/admin-contract.json` (a copy of `volum-default` from
`~/dotfiles/skills/local/admin-dashboard/assets/size-contracts/` plus TokoΦ notes and exemptions).

## The numbers

| What | Rule |
|---|---|
| Buttons | sm/xs 32 (`h-8`), default 36 (`h-9`), lg 40 (`h-10`); icon buttons `size-8`/`size-9` |
| Inputs / selects | 36 (`h-9`), `rounded-md`; **16px below `md`** (`text-base md:text-sm`) — iOS zooms on focus below 16 |
| Text | floor 12px (`text-xs`); no `text-[10px]`/`text-[11px]` |
| Radius | 4/6/8/10 only — cards `rounded-lg`, controls `rounded-md`, pills allowed; never `rounded-xl+` |
| Table | head `text-xs` muted, cells 14px incl. mono ids (`font-mono text-sm tabular-nums`) |
| Shell | sidebar `w-64` (256), top bar `h-16` (64); nav rows `min-h-8 rounded-md px-2`, active `bg-muted font-medium`; group labels sentence case `text-xs font-medium`, no uppercase tracking |
| KPI | label (14/500 muted) · value (24/700) · one comparison. **No icon** (`KpiTile` ignores `icon`) |
| Icons | lucide only, `size-4` muted next to text; **no tinted icon tiles** (a centred box with `bg-primary/10` etc. around a glyph). Empty/error states: a plain `size-8` glyph |
| Decoration | no gradients, no glass/backdrop blur, shadow ≤ 3px blur outside overlays |

Exempt: `apps/admin/components/theme/**` (the Store Builder canvas renders the shopper storefront),
initial avatars (people, not icons), merchant content thumbnails (product/category emoji or photo on
`bg-muted rounded-lg`).

## Guards

- `packages/ui/src/admin-contract.test.ts` — the source half: radius (incl. arbitrary `rounded-[Npx]`),
  text floor (incl. `text-[10.5px]`), icon tiles (order-independent class tokens, `size-N` or
  `h-N w-N`, and tints arriving through `cn(…, tint ?? …)`), gradients (incl. `bg-[linear-gradient]`),
  KpiTile has no icon, shared button/input heights (no `h-7`/`size-7` on Button), every native
  `<select>` 16px. Parses with the TypeScript AST, scans `.ts` + `.tsx` incl. `apps/*/lib`. Proven red
  per assertion; v1's regex version was bypassable (Gemini Neon review 2026-12-08) and was rewritten.
- `packages/ui/src/ui-primitive-library.test.ts` — reads module specifiers from the AST (static,
  side-effect, re-export, `import()`, `require()`, subpaths; comments ignored). One primitive library: no Radix/React Aria/
  HeadlessUI/MUI/Chakra/Mantine/antd/cmdk/vaul anywhere, `@base-ui/react` only inside
  `packages/ui`, lucide the only icon set, no app-level `components/ui`, no such package declared.
- Rendered half: measure with `~/Projects/volum-admin/scripts/admin-geometry.mjs` (`judge`) against a
  running build. It has no cookie support; wrap it with a Playwright context carrying the `session`
  (Seller) or `platform_session` (Super Admin) cookie. 2026-12-08: Seller 38 routes × 390/1366 and
  Super Admin 12 routes × 390/1366, zero contract failures.

## Product listing text (owner 2026-12-08)

Product title max **70** characters incl. spaces, short description max **180**
(`apps/admin/lib/product-text.ts`, enforced in `createProduct`/`updateProduct`, editor `maxLength`
+ counter). Counted as `String#length` after `trim()`, the same unit as `maxLength`; `productFields`
stores the trimmed value. A value already over its limit from before the rule (11 titles up to 100
chars on 2026-12-08; the old editor allowed a 200-char short description) is accepted only UNCHANGED,
so a price/stock edit is never blocked by text nobody touched; the input stop grows to fit it but the
counter always shows the real limit. `duplicateProduct` cuts both on a grapheme boundary
(`fitText`, `Intl.Segmenter` — an emoji is never split) and keeps " (Salinan)".
