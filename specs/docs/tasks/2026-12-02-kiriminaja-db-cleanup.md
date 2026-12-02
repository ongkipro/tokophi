# KiriminAja DB cleanup after SOM-9 — plan (2026-12-02)

> **Owner decisions 2026-12-02:** Step A **approved and executed** (migration `0133`, see BUILD-LOG).
> Step B **not done — demo orders stay**: "biarkan dulu demo tetap ramai" and "untuk demo pesanan bukan
> di hilangkan jika perlu tambahkan untuk view demo lebih komplex". Rule from now on: demo data is never
> removed to tidy up; if the demo needs to look richer, ADD rows (e.g. `seed:recent`), never delete.

**Status:** Step A applied in the repo (migration `0133`, deploy pending); step B declined; §4 later.
**Owner request:** "untuk db kiriminaja mungkin bisa kita bersihkan jika tidak terpakai" → step 1 (comments) done,
step 2 (this plan) prepared.
**Measured:** 2026-12-02, read-only on production (`begin read only` … `rollback`, aggregates only), image `04c7ba71`.

## 1. What is KiriminAja-named, and what it does today

| Object | Size / rows (prod) | Still used? | Decision |
|---|---|---|---|
| `kiriminaja_areas` (7,030 kecamatan) | 2.1 MB | **Yes — core.** Checkout area search, `orders.ship_district_id`, seller pickup `store_settings.sender_kecamatan_id`, the Mengantar bridge `mengantar_area_id` (6,990 / 7,030 bridged) | **KEEP.** Name is historical; renaming touches every address column for no user benefit. Documented as core address data in `schema.ts` (step 1). |
| `kelurahan` (78,764 villages, all with kodepos) | 21 MB | **Yes — core.** Kelurahan list + kodepos autofill at checkout, Mengantar bridge (71,489 bridged) | **KEEP.** |
| `kelurahan.ka_kelurahan_id` | 74,017 filled | **Yes.** `store_settings.sender_kelurahan_id` and `orders.ship_kelurahan_id` store this id; `mengantar-bridges.ts` joins on it for the seller's pickup area | **KEEP for now.** Retiring it is §4 (separate, larger change). |
| `shipping_aggregator` (+ enum `aggregator_provider`) | 1 row, 64 kB; keys already wiped by `0132`, `enabled=false` | **No.** Zero runtime readers (`grep` over `apps/` + `packages/`); only `seed-guard.ts`, `verify-rls.ts`, and one source-guard test name it | **DROP** — §3 step A. |
| `orders.ka_order_id`, `orders.ka_payment_status` | 7 orders carry `ka_order_id` (last 2026-08-03) | Read by the order page, labels, bulk shipping, Super Admin (history display) | **KEEP** as history. |
| Open orders on the old provider | see §2 | No tracking exists for them since SOM-9 | **CLOSE** — §3 step B. |

## 2. Open orders that predate Mengantar (production, 2026-12-02)

`orders.shipping_provider IS NULL OR = 'kiriminaja'` and `status IN ('baru','diproses','dikirim')`: **77**.

| Store | Status | KiriminAja booking (`ka_order_id`) | Resi | Count | Placed |
|---|---|---|---|---|---|
| demo `batiknusantara` | `baru` | – | – | 9 | 2026-06-30 → 08-02 |
| demo `batiknusantara` | `diproses` | – | – | 32 | 2026-06-30 → 09-17 |
| demo `batiknusantara` | `diproses` | – | ✅ | 1 | 2026-07-16 |
| demo `batiknusantara` | `diproses` | ✅ | – | 1 | 2026-07-16 |
| demo `batiknusantara` | `dikirim` | – | – | 31 | 2026-06-30 → 07-31 |
| demo `batiknusantara` | `dikirim` | ✅ | – | 2 | 2026-07-16 → 08-01 |
| **one real merchant store** | `diproses` | – | ✅ | **1** | 2026-08-23 |

- 76 of 77 are on the **demo store**, mostly seed rows (dated from the seed anchor 2026-06-30) and sandbox test orders.
- The 3 KiriminAja-booked ones (`PHI-196227493HGZ`, `PHI-206107047PVE`, `PHI-4970`) are demo, all SPX COD, booked on the KiriminAja **sandbox** in July/August — no real parcel exists behind them.
- **1 real merchant order** (`diproses`, has a resi, 2026-08-23) needs a human decision: ask the seller whether the parcel was delivered.

## 3. Proposed steps (each needs the owner's "ya" first)

### Step A — drop `shipping_aggregator` and its enum (migration `0133`)

- **Pre-checks:**
  - The production backup sidecar shows a dump younger than 6 h.
  - `npm run verify-migrations -w @tokophi/db` passes.
  - `git fetch && cat origin/main:packages/db/drizzle/meta/_journal.json | tail` shows `0132` as the head, so `0133` is free.
- **Migration** (hand-written, idempotent, copy the `0132` style):
  ```sql
  -- 0133 (SOM-9 cleanup): the KiriminAja provider row is retired. 0132 wiped its keys; nothing reads it.
  drop table if exists shipping_aggregator;
  drop type if exists aggregator_provider;
  ```
- **Same PR, code side:**
  - Remove `shippingAggregator` + `aggregatorProvider` from `packages/db/src/schema.ts`.
  - Remove the `shipping_aggregator` entry from `IRREPLACEABLE` in `packages/db/src/seed-guard.ts` and from the `child.relname in (…)` list in `seed-guard.test.ts`.
  - Remove `"shipping_aggregator"` from `GLOBAL_TABLES` in `packages/db/src/verify-rls.ts`.
  - Retire `apps/super-admin/lib/aggregator-enabled-is-not-a-gate.test.ts`: the thing it guards no longer exists.
  - Update the table count (100 → 99) and migration count (133 → 134) where `doc-counts.test.ts` anchors them (`CODE_MAP.md`, `AGENTS.md`, `STATUS.md`).
- **Verify:**
  - `verify-migrations` and `verify-rls` pass.
  - `npm run test:db` passes on a throwaway DB.
  - After deploy, `select to_regclass('shipping_aggregator')` returns NULL on production.
- **Rollback:** restore the table from the pre-deploy dump (one row, no FKs). There is no data value at risk: the keys were already wiped by `0132`.

### Step B — open pre-Mengantar orders: ❌ NOT DONE (owner 2026-12-02: keep the demo busy)

- **Demo store (76 orders): LEFT AS THEY ARE.** They are the demo's sample data (`toko.tokophi.com`, Seller demo
  dashboard). Owner rule: never delete or cancel demo data to tidy up; if the demo should look more complete,
  ADD data (e.g. `npm run seed:recent -w @tokophi/db`, which only inserts). The 3 KiriminAja sandbox bookings
  among them stay too; they show how a historic (pre-Mengantar) order looks.
- **Real merchant (1 order):** unchanged: ask the seller whether it was delivered; they mark it `selesai`
  or `batal` themselves.
- Former options (kept for the record, not to be run): cancel via Seller UI one by one, or a one-off script
  through `applyOrderStatusChange`.

## 4. Later (not now) — retire `ka_kelurahan_id`

Have `store_settings` and `orders` store the Mengantar area id directly (`sender_mengantar_area_id` already exists; `orders.ship_mengantar_area_id` already exists), switch `mengantar-bridges.ts` and the pickup form off `ka_kelurahan_id`, backfill, then drop the column. M-sized, migration + data backfill; only worth doing when the address model is touched for another reason.

## 5. Not recommended

- Renaming `kiriminaja_areas` / `kelurahan`: large refactor across addresses, orders, seeds and migrations for a name.
- Dropping `orders.ka_order_id`: it is how old orders still show their history and labels.
