-- 0149 (ORDER-EMAIL, G-12, 2026-12-22): transactional order emails to buyers from noreply@tokophi.com.
--
-- `orders.buyer_email` is a SNAPSHOT, like the shipping address (0042). `customers.email` cannot be used: the
-- customer row is keyed on the WhatsApp number and is overwritten by the next order with that number, so a later
-- order typed by someone else would receive the status of an earlier buyer's order. NULL = no email given, or an
-- order from before 0149; neither gets an email.
--
-- `order_emails` is the outbox. UNIQUE (order_id, kind) is what makes a repeated status change send once. The row is
-- written in the SAME transaction as the fact it announces, so nothing is announced that rolled back. It holds no
-- address and no message text: both are read from the order when it is sent.
--
-- `store_settings.buyer_email_enabled` is the SELLER's switch, OFF by default: no existing store starts emailing its
-- buyers because of a deploy. Idempotent; no existing row changes meaning.
alter table "orders" add column if not exists "buyer_email" text;--> statement-breakpoint
comment on column "orders"."buyer_email" is 'Email typed on THIS order (snapshot, 0149). The only address order emails go to; never customers.email.';--> statement-breakpoint
alter table "store_settings" add column if not exists "buyer_email_enabled" boolean default false not null;--> statement-breakpoint
comment on column "store_settings"."buyer_email_enabled" is 'Seller switch for order emails to buyers (0149). OFF by default.';--> statement-breakpoint
create table if not exists "order_emails" (
  "id" uuid primary key default gen_random_uuid() not null,
  "store_id" uuid not null references "stores"("id"),
  "order_id" uuid not null references "orders"("id"),
  "kind" text not null,
  "status" text default 'antre' not null,
  "attempts" integer default 0 not null,
  "next_attempt_at" timestamp with time zone default now() not null,
  "created_at" timestamp with time zone default now() not null,
  "sent_at" timestamp with time zone,
  constraint "order_emails_order_id_kind_unique" unique ("order_id", "kind"),
  constraint "order_emails_kind_check" check ("kind" in ('diterima', 'dibayar', 'dikirim', 'batal')),
  constraint "order_emails_status_check" check ("status" in ('antre', 'terkirim', 'gagal', 'dilewati'))
);--> statement-breakpoint
create index if not exists "order_emails_store_idx" on "order_emails" ("store_id");--> statement-breakpoint
create index if not exists "order_emails_due_idx" on "order_emails" ("next_attempt_at") where "status" = 'antre';--> statement-breakpoint
alter table "order_emails" enable row level security;--> statement-breakpoint
drop policy if exists "tenant_isolation" on "order_emails";--> statement-breakpoint
create policy "tenant_isolation" on "order_emails"
  using (store_id = app_current_store_id()) with check (store_id = app_current_store_id());--> statement-breakpoint
comment on table "order_emails" is 'Outbox of order emails to buyers: one row per order and kind. terkirim = accepted by the mail provider, not proof of delivery.';
