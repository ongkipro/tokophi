-- 0143 (FIN-REPORT-1220, owner 2026-12-20): snapshot the variant's modal price (HPP) on each order line.
--
-- The Seller's Laporan Transaksi reports HPP and gross margin per order. Until now the only cost was
-- `product_variants.cost_idr` — the CURRENT modal price — so editing a cost silently rewrote the margin
-- of every past order. `/api/public/order` now writes `unit_cost_idr` from the SAME `product_variants`
-- row it prices the line from, in the order transaction (no client value is ever read).
--
-- NULL is meaningful and there is NO backfill:
--   · an old line (before this migration) stays NULL — the report falls back to the current cost and
--     labels the order "estimasi";
--   · a new line whose variant had no cost stays NULL — "modal belum diisi", never Rp0.
-- A backfill from today's cost would turn an estimate into a fake snapshot, which is the lie this
-- column exists to stop.
--
-- Idempotent: drizzle applies the pending batch in ONE transaction, so an "already exists" here would
-- roll back every migration behind it.
ALTER TABLE "order_line_items" ADD COLUMN IF NOT EXISTS "unit_cost_idr" bigint;

COMMENT ON COLUMN "order_line_items"."unit_cost_idr" IS 'Variant modal price (HPP per unit, IDR) frozen at order time from product_variants.cost_idr. NULL = line predates 0143 (report falls back to current cost, labelled estimasi) or the variant had no cost. Never backfilled.';
