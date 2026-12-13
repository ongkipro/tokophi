-- 0137 (MENGANTAR-PARTNER-V22, owner 2026-12-13 "upgrade api partner mengantar"): the Mengantar partner
-- webhook. Partner docs 2.1/2.2 added ONE webhook URL for every seller a partner registered, signed with a
-- Webhook Secret that Mengantar hands over once per environment (distinct from the Partner Secret).
--
-- The secret is stored like the Partner Secret (0116): AES-GCM, one blob per environment, its own scope
-- (`provider:mengantar:webhook:<env>`), written only by an owner in Super Admin. The webhook is a TRIGGER:
-- a verified delivery makes TokoΦ pull that order with the seller's own key through the existing tracking
-- writer, so polling stays the reconciliation path and nothing trusts the body's status.
--
-- `mengantar_webhook_last_at` / `_last_kind` let the operator see that Mengantar's test delivery (or a real
-- update) actually arrived and verified. Singleton row (id = 1), platform table, owner pool. Idempotent.
alter table "shipping_provider_config" add column if not exists "mengantar_sandbox_webhook_secret_enc" text;--> statement-breakpoint
alter table "shipping_provider_config" add column if not exists "mengantar_production_webhook_secret_enc" text;--> statement-breakpoint
alter table "shipping_provider_config" add column if not exists "mengantar_webhook_last_at" timestamp with time zone;--> statement-breakpoint
alter table "shipping_provider_config" add column if not exists "mengantar_webhook_last_kind" text;--> statement-breakpoint
comment on column "shipping_provider_config"."mengantar_sandbox_webhook_secret_enc" is 'Mengantar partner Webhook Secret for sandbox, AES-GCM (scope provider:mengantar:webhook:sandbox). Verifies x-signature on /api/public/mengantar/webhook. Owner-written in Super Admin (0137).';--> statement-breakpoint
comment on column "shipping_provider_config"."mengantar_production_webhook_secret_enc" is 'Mengantar partner Webhook Secret for production, AES-GCM (scope provider:mengantar:webhook:production). Owner-written in Super Admin (0137).';--> statement-breakpoint
comment on column "shipping_provider_config"."mengantar_webhook_last_at" is 'When the last VERIFIED partner webhook delivery arrived (0137). Null = never.';--> statement-breakpoint
comment on column "shipping_provider_config"."mengantar_webhook_last_kind" is 'Kind of the last verified delivery: test | update | unmatched (0137).';
