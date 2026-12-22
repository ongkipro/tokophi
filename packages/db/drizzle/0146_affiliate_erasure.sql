-- 0146 (AFFILIATE-V11, F-A17, 2026-12-22): a Seller can erase a rejected or deactivated affiliate's personal data.
--
-- `affiliates.phone` was NOT NULL, so "erased" had no honest value: a placeholder string would be shown,
-- exported, searched and turned into a WhatsApp link as if it were a number. NULL now means exactly one thing,
-- "personal data erased"; every create path still requires a phone. The per-store UNIQUE (store_id, phone)
-- keeps working, and any number of erased rows may coexist (NULLs are distinct). Code, status and every
-- commission row stay: they are the merchant's financial record. Idempotent; no row is changed here.
alter table "affiliates" alter column "phone" drop not null;--> statement-breakpoint
comment on column "affiliates"."phone" is 'Canonical 62… number, unique per store. NULL only after the Seller erased this affiliate''s personal data (F-A17, 0146).';
