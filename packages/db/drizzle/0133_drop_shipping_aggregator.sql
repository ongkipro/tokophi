-- 0133 (SOM-9 cleanup, owner 2026-12-02): drop the retired KiriminAja provider table and its enum.
-- `shipping_aggregator` held one row for the KiriminAja provider. 0132 wiped its keys and set
-- enabled=false; since SOM-9 no runtime code reads it (plan:
-- specs/docs/tasks/2026-12-02-kiriminaja-db-cleanup.md, step A). No foreign key points at it, and
-- `aggregator_provider` is used by no other column (checked on production 2026-12-02).
--
-- KEPT on purpose (core address data / order history, not provider config): `kiriminaja_areas`,
-- `kelurahan` (incl. `ka_kelurahan_id`), `orders.ka_order_id`, `orders.ka_payment_status`.
--
-- Idempotent: `if exists` on both, so a re-run or a partially applied batch never aborts.
drop table if exists shipping_aggregator;
drop type if exists aggregator_provider;
