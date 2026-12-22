-- 0148 (AFFILIATE-DASH, F-A20, 2026-12-22): an affiliate's saved promotion links, and how often links are opened.
--
-- `affiliate_links` is a label the affiliate gives to one place they promote. A commission belongs to a link when
-- its frozen UTM (0147) equals (source, campaign), so results need no extra column on the order and a link saved
-- today also explains orders that already carried the same UTM. Archiving hides it and results stay; only the
-- F-A17 erasure deletes links and their counters.
--
-- `affiliate_clicks` is a DAILY COUNTER, not a log: one row per affiliate, link and WIB day. It holds nothing about
-- the visitor (no IP, no session, no device). `link_id` NULL = opened through a link that is not saved. A stranger
-- can only ever add to a counter of an existing active affiliate, never create a new kind of row.
-- Idempotent; no existing row is changed.
create table if not exists "affiliate_links" (
  "id" uuid primary key default gen_random_uuid() not null,
  "store_id" uuid not null references "stores"("id"),
  "affiliate_id" uuid not null,
  "name" text not null,
  "source" text not null,
  "campaign" text not null,
  "path" text default '/' not null,
  "created_at" timestamp with time zone default now() not null,
  "archived_at" timestamp with time zone,
  constraint "affiliate_links_affiliate_id_source_campaign_unique" unique ("affiliate_id", "source", "campaign"),
  constraint "affiliate_links_affiliate_store_fk" foreign key ("affiliate_id", "store_id")
    references "affiliates" ("id", "store_id")
);--> statement-breakpoint
create index if not exists "affiliate_links_store_idx" on "affiliate_links" ("store_id");--> statement-breakpoint
create table if not exists "affiliate_clicks" (
  "id" uuid primary key default gen_random_uuid() not null,
  "store_id" uuid not null references "stores"("id"),
  "affiliate_id" uuid not null,
  "link_id" uuid references "affiliate_links"("id"),
  "day" date not null,
  "clicks" integer default 0 not null,
  constraint "affiliate_clicks_affiliate_id_link_id_day_unique" unique nulls not distinct ("affiliate_id", "link_id", "day"),
  constraint "affiliate_clicks_affiliate_store_fk" foreign key ("affiliate_id", "store_id")
    references "affiliates" ("id", "store_id")
);--> statement-breakpoint
create index if not exists "affiliate_clicks_store_day_idx" on "affiliate_clicks" ("store_id", "day");--> statement-breakpoint
create index if not exists "affiliate_clicks_link_idx" on "affiliate_clicks" ("link_id");--> statement-breakpoint
alter table "affiliate_links" enable row level security;--> statement-breakpoint
drop policy if exists "tenant_isolation" on "affiliate_links";--> statement-breakpoint
create policy "tenant_isolation" on "affiliate_links"
  using (store_id = app_current_store_id()) with check (store_id = app_current_store_id());--> statement-breakpoint
alter table "affiliate_clicks" enable row level security;--> statement-breakpoint
drop policy if exists "tenant_isolation" on "affiliate_clicks";--> statement-breakpoint
create policy "tenant_isolation" on "affiliate_clicks"
  using (store_id = app_current_store_id()) with check (store_id = app_current_store_id());--> statement-breakpoint
comment on table "affiliate_links" is 'Promotion links an affiliate saved in the portal (F-A20). (source, campaign) = the UTM of the link; matched to affiliate_commissions.utm_* and to affiliate_clicks. Archived by the affiliate; deleted only by the F-A17 erasure.';--> statement-breakpoint
comment on table "affiliate_clicks" is 'Daily count of affiliate link opens per affiliate and saved link (WIB day). No visitor data. link_id NULL = a link that is not saved. An estimate: bots are filtered by user agent only.';
