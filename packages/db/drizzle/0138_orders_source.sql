-- 0138 (ORDER-MANUAL, owner 2026-12-19): who entered the order.
--
-- A Seller can now record an order by hand (a WhatsApp chat, a shop counter). Owner ruling: such an
-- order is NOT a website conversion, so nothing may send it to an ad platform. Skipping the enqueue in
-- the request that created it is not enough: the tracking cron backfills any recent COD or paid order
-- that has no delivery row, and "Tandai lunas" releases a purchase too. The fact therefore has to live
-- ON THE ROW, where every later path can read it; `purchaseFacts()` refuses a `seller` order, and that
-- one sink covers the request, the cron and the release.
--
-- `orders.channel` cannot carry this: a storefront visit that arrived with a bare `_fbc` is `other` too.
--
-- Every existing row is a storefront order, which is what the default says. Idempotent.
alter table "orders" add column if not exists "source" text not null default 'storefront';--> statement-breakpoint
do $$ begin
  alter table "orders" add constraint "orders_source_check" check ("source" in ('storefront', 'seller'));
exception when duplicate_object then null; end $$;--> statement-breakpoint
comment on column "orders"."source" is 'Who entered the order: storefront (a shopper at checkout) or seller (recorded by hand in the Seller panel, 0138). A seller order is never sent to an ad platform.';
