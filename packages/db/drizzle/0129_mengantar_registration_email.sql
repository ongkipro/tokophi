-- SOM-7a (ADR 0023): dedicated email for registering a store's NEW Mengantar seller account
-- when the owner's TokoΦ login email is already registered on Mengantar (owner ruling 2026-12-01,
-- readiness §9.1: always a NEW Mengantar account, no paste-a-key path for new stores).
alter table "store_settings" add column if not exists "mengantar_email" text;
comment on column "store_settings"."mengantar_email" is
  'SOM-7a (ADR 0023): optional dedicated email for registering a new Mengantar seller account when the owner login email is already registered on Mengantar; NULL uses the owner login email.';
