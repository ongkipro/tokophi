-- 0142 — Support center phase 1 (SUPPORT-CENTER, owner 2026-12-20: "Inbox lengkap").
--
-- support_tickets / support_messages already link a Seller's Bantuan to the Super Admin inbox. This
-- adds the triage the inbox needs: a category the Seller picks, a priority and an assignee the
-- PLATFORM sets, a seen stamp per side (unread = the other side wrote after it), and internal notes.
--
-- 🔴 `support_messages.internal = true` is a platform-only note. Every Seller read filters it out
-- (apps/admin/lib/data/support.ts, notifications) — RLS cannot, because the note carries the same
-- store_id as the ticket.
--
-- category / priority are text + CHECK, not new enums: no `ALTER TYPE … ADD VALUE` later inside
-- drizzle's one-transaction batch. Every statement is idempotent (IF NOT EXISTS / duplicate_object).
ALTER TABLE "support_tickets" ADD COLUMN IF NOT EXISTS "category" text NOT NULL DEFAULT 'lainnya';
ALTER TABLE "support_tickets" ADD COLUMN IF NOT EXISTS "priority" text NOT NULL DEFAULT 'normal';
ALTER TABLE "support_tickets" ADD COLUMN IF NOT EXISTS "assignee_id" uuid REFERENCES "platform_admins"("id") ON DELETE SET NULL;
ALTER TABLE "support_tickets" ADD COLUMN IF NOT EXISTS "opened_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "support_tickets" ADD COLUMN IF NOT EXISTS "merchant_seen_at" timestamptz;
ALTER TABLE "support_tickets" ADD COLUMN IF NOT EXISTS "platform_seen_at" timestamptz;
ALTER TABLE "support_tickets" ADD COLUMN IF NOT EXISTS "closed_at" timestamptz;
DO $$ BEGIN
  ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_category_check"
    CHECK ("category" IN ('pesanan','pembayaran','pengiriman','produk','akun','langganan','teknis','lainnya'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_priority_check"
    CHECK ("priority" IN ('rendah','normal','tinggi','mendesak'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS "support_tickets_status_last_idx" ON "support_tickets" ("status", "last_message_at" DESC);
-- FK indexes (fk-indexes.test): the assignee one also serves the inbox's "Saya" / per-operator filter;
-- the other three keep an operator or user delete (ON DELETE SET NULL) from scanning the whole table.
CREATE INDEX IF NOT EXISTS "support_tickets_assignee_idx" ON "support_tickets" ("assignee_id");
CREATE INDEX IF NOT EXISTS "support_tickets_opened_by_idx" ON "support_tickets" ("opened_by");

ALTER TABLE "support_messages" ADD COLUMN IF NOT EXISTS "internal" boolean NOT NULL DEFAULT false;
ALTER TABLE "support_messages" ADD COLUMN IF NOT EXISTS "author_admin_id" uuid REFERENCES "platform_admins"("id") ON DELETE SET NULL;
ALTER TABLE "support_messages" ADD COLUMN IF NOT EXISTS "author_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "support_messages_author_admin_idx" ON "support_messages" ("author_admin_id");
CREATE INDEX IF NOT EXISTS "support_messages_author_user_idx" ON "support_messages" ("author_user_id");

-- Existing threads were read by whoever answered them; without this every old ticket would light up
-- as unread on both sides the day this ships.
UPDATE "support_tickets" SET "merchant_seen_at" = "last_message_at" WHERE "merchant_seen_at" IS NULL;
UPDATE "support_tickets" SET "platform_seen_at" = "last_message_at" WHERE "platform_seen_at" IS NULL;
UPDATE "support_tickets" SET "closed_at" = "last_message_at" WHERE "status" = 'closed' AND "closed_at" IS NULL;

COMMENT ON COLUMN "support_tickets"."category" IS 'Picked by the Seller: pesanan|pembayaran|pengiriman|produk|akun|langganan|teknis|lainnya.';
COMMENT ON COLUMN "support_tickets"."priority" IS 'Platform triage: rendah|normal|tinggi|mendesak. Default follows the category; only Super Admin changes it.';
COMMENT ON COLUMN "support_tickets"."assignee_id" IS 'The platform operator handling the ticket; NULL = belum ditugaskan.';
COMMENT ON COLUMN "support_tickets"."merchant_seen_at" IS 'Last time the Seller opened the thread. Unread for the Seller = a non-internal platform message after it.';
COMMENT ON COLUMN "support_tickets"."platform_seen_at" IS 'Last time an operator opened the thread. Unread for the platform = a merchant message after it.';
COMMENT ON COLUMN "support_messages"."internal" IS 'Platform-only note. NEVER shown or counted on the Seller side; RLS cannot hide it (same store_id).';
