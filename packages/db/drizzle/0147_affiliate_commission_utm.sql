-- 0147 (AFFILIATE-UTM, F-A19, 2026-12-22): a commission remembers which promotion brought the order.
--
-- An affiliate's link now carries UTM (`utm_source` = where it was shared, `utm_campaign` = their label). The
-- storefront keeps the pair together with the `?ref=` it arrived with, and the order transaction freezes it here,
-- next to the commission it explains. NULL = the link had no UTM, or the code was typed without a link; every row
-- written before this migration is NULL and stays NULL. Shown to the affiliate and the Seller, never read by
-- attribution or by the amount. Idempotent; no row is changed.
alter table "affiliate_commissions" add column if not exists "utm_source" text;--> statement-breakpoint
alter table "affiliate_commissions" add column if not exists "utm_campaign" text;--> statement-breakpoint
comment on column "affiliate_commissions"."utm_source" is 'utm_source of the click whose ?ref= earned this commission (max 64 chars, untrusted text). Display only (F-A19, 0147).';--> statement-breakpoint
comment on column "affiliate_commissions"."utm_campaign" is 'utm_campaign of the same click (max 64 chars, untrusted text). Display only (F-A19, 0147).';
