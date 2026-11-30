-- SOM-7b (ADR 0023 §3 "Platform share"): Super Admin basis-point configuration for Mengantar
-- partner share rules (with effective date + audit) and per-booking share snapshot columns on
-- `shipment_bookings`. Commercial percentages are never seeded here — default 0 until configured
-- in Super Admin, and labelled "estimasi" until Mengantar confirms in writing.
create table if not exists "platform_mengantar_shares" (
  "id" uuid primary key default gen_random_uuid() not null,
  "courier" text not null,
  "partner_base_bps" integer default 0 not null check ("partner_base_bps" >= 0 and "partner_base_bps" <= 10000),
  "partner_extra_bps" integer default 0 not null check ("partner_extra_bps" >= 0 and "partner_extra_bps" <= 10000),
  "platform_take_bps" integer default 0 not null check ("platform_take_bps" >= 0 and "platform_take_bps" <= 10000),
  "effective_from" timestamp with time zone default now() not null,
  "source" text default 'estimasi' not null,
  "updated_by" uuid references "platform_admins"("id") on delete set null,
  "created_at" timestamp with time zone default now() not null
);

comment on table "platform_mengantar_shares" is
  'SOM-7b (ADR 0023): Super Admin basis-point rules for Mengantar partner shipping tariff split, with effective date and source (estimasi until confirmed in writing). Platform owner pool only (RLS enabled, no tenant policy).';

create index if not exists "platform_mengantar_shares_courier_eff_idx"
  on "platform_mengantar_shares" ("courier", "effective_from" desc);
create index if not exists "platform_mengantar_shares_updated_by_idx"
  on "platform_mengantar_shares" ("updated_by");

alter table "platform_mengantar_shares" enable row level security;

alter table "shipment_bookings" add column if not exists "mg_normal_price_idr" bigint;
alter table "shipment_bookings" add column if not exists "mg_seller_price_idr" bigint;
alter table "shipment_bookings" add column if not exists "mg_charge_idr" bigint;
alter table "shipment_bookings" add column if not exists "mg_platform_share_idr" bigint;
alter table "shipment_bookings" add column if not exists "mg_share_estimated" boolean default true not null;

comment on column "shipment_bookings"."mg_normal_price_idr" is
  'SOM-7b: Mengantar public normal shipping tariff (MgRate.price) at booking time (IDR).';
comment on column "shipment_bookings"."mg_seller_price_idr" is
  'SOM-7b: computed seller shipping price after sequential seller base + extra discount, rounded up (IDR).';
comment on column "shipment_bookings"."mg_charge_idr" is
  'SOM-7b: Mengantar actual net shipping charge (MgRate.cost, shipping tariff only net of COD fee) at booking time (IDR).';
comment on column "shipment_bookings"."mg_platform_share_idr" is
  'SOM-7b: derived platform share = mg_seller_price_idr - mg_charge_idr; may be negative (never clamped).';
comment on column "shipment_bookings"."mg_share_estimated" is
  'SOM-7b: true while partner share terms are unconfirmed (estimasi); false once confirmed in writing.';
