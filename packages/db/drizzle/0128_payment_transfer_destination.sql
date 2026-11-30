-- ADR 0023 / SOM-1a (2026-12-01): manual bank transfer to the seller's own account becomes the default
-- prepaid method. Each transfer payment snapshots the bank destination ({bank, account, holder}) shown
-- at order creation so later edits to `store_settings` never rewrite what a historic order promised.
-- Also backfills the `store_payment_methods` row (`method = 'transfer'`) for existing stores, enabled
-- by default only where the store's bank account is already complete.
--
-- Idempotent: drizzle applies the pending batch in ONE transaction.
alter table "payments" add column if not exists "transfer_destination" jsonb;--> statement-breakpoint
comment on column "payments"."transfer_destination" is
  'Snapshot of the seller bank account ({bank, account, holder}) shown at order creation for method=transfer, provider=manual (0128, ADR 0023 SOM-1a). Immutable per payment; NULL on COD and gateway rows.';--> statement-breakpoint
insert into "store_payment_methods" ("store_id", "method", "enabled")
select
  s."id",
  'transfer',
  (
    coalesce(btrim(ss."bank_name"), '') <> ''
    and coalesce(btrim(ss."bank_account"), '') <> ''
    and coalesce(btrim(ss."bank_holder"), '') <> ''
  )
from "stores" s
left join "store_settings" ss on ss."store_id" = s."id"
on conflict ("store_id", "method") do nothing;
