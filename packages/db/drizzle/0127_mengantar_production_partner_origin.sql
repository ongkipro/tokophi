-- SHIP-MENGANTAR / O2 (owner 2026-12-01: "API production partner Mengantar sudah ada, tambahkan field di
-- Super Admin biar aku isi"). The production Partner API origin was `null` in the fixed table
-- `MENGANTAR_ORIGINS` (packages/lib/src/provider-config.ts), which blocks every production Partner call.
-- Mengantar has now issued it. It is stored here, entered by an OWNER-rank Super Admin action, instead of
-- being hard-coded, so the owner can set it the moment Mengantar confirms it, without a deploy.
--
-- Not a secret (it is a public host name), so it is plain text — but it decides where every store's seller
-- key is sent, so the writer accepts only `https://<host>.mengantar.com` with no port/path/query
-- (`normaliseMengantarOrigin`), and the resolver re-validates whatever it reads. The fixed table still wins
-- when it has a value; this column only fills a `null`. Sandbox keeps its fixed origin (no column).
--
-- Idempotent (`add column if not exists`): drizzle applies the pending batch in ONE transaction.
alter table "shipping_provider_config" add column if not exists "mengantar_production_partner_origin" text;--> statement-breakpoint
comment on column "shipping_provider_config"."mengantar_production_partner_origin" is
  'Mengantar Partner API origin for PRODUCTION, entered by an owner in Super Admin (0127). Only https://<host>.mengantar.com, no path. Used only while MENGANTAR_ORIGINS.production.partner is null; re-validated on every read. NULL = not set = production Partner calls refuse.';
