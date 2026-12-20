-- 0140 — a seller's own Google Tag Manager container (MKT-GTM, owner 2026-12-20).
--
-- Stored on the `google` row of `store_tracking_channels`, next to the GA4 id and the Google Ads
-- destination, because the Seller edits it on the same Google Kelola page — no fifth platform card.
-- PUBLIC by nature (the id ships in the storefront's page source), so it is not encrypted.
--
-- ⚠️ A container runs whatever script its GTM account publishes, on the shop's own origin, including
-- the checkout page that carries the COD form. Setting it therefore needs the owner-only capability
-- `integrations:script` (apps/admin/lib/rbac-policy.ts), not `integrations:write`.
--
-- Additive and nullable, IF NOT EXISTS like 0082: a store that never sets it is untouched, and a re-run
-- cannot abort the pending batch.
ALTER TABLE "store_tracking_channels" ADD COLUMN IF NOT EXISTS "gtm_container_id" text;
COMMENT ON COLUMN "store_tracking_channels"."gtm_container_id" IS 'Seller Google Tag Manager container id (GTM-XXXX), google row only. Public. Writing it needs the owner-only integrations:script capability: the container runs arbitrary script on the storefront.';
