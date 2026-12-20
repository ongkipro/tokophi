-- 0141 — Google Ads conversions delivered from the server (TRACK-ENGINE T1, owner 2026-12-20).
--
-- The `google` row already carries the browser destination `ads_send_to` (AW-…/label). Google's Data
-- Manager API (`POST datamanager.googleapis.com/v1/events:ingest`) needs two different numbers to
-- deliver the SAME purchase from the server: the Ads account's 10-digit customer id and the conversion
-- action's id (the `ctId` in the Ads UI). Both identify an ad account and an action — they are not
-- credentials (access is granted by adding TokoΦ's service account as a user on that Ads account), so
-- they are stored in plain text like `pixel_id`.
--
-- The delivery reuses `tracking_event_deliveries` with channel `google` and event name `AdsPurchase`,
-- so no enum change is needed (an `ALTER TYPE … ADD VALUE` cannot be used inside drizzle's one-txn
-- batch).
--
-- Additive and nullable, IF NOT EXISTS like 0140: a store that never sets them is untouched, and a
-- re-run cannot abort the pending batch.
ALTER TABLE "store_tracking_channels" ADD COLUMN IF NOT EXISTS "ads_customer_id" text;
ALTER TABLE "store_tracking_channels" ADD COLUMN IF NOT EXISTS "ads_conversion_action_id" text;
COMMENT ON COLUMN "store_tracking_channels"."ads_customer_id" IS 'Google Ads customer id (10 digits, no hyphens), google row only. With ads_conversion_action_id it switches on server delivery to Google Ads via the Data Manager API. Not a secret.';
COMMENT ON COLUMN "store_tracking_channels"."ads_conversion_action_id" IS 'Google Ads conversion action id (ctId, digits) of a Website-source action, google row only. Data Manager productDestinationId. Not a secret.';
