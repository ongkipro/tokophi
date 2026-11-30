-- 0131 (SOM-8 / ADR 0023): per-store Mengantar COD courier allow-list.
-- New stores default to SPX ('spx') enabled; sellers toggle additional couriers ON/OFF in Pengaturan -> Pengiriman.
-- Effective COD eligibility still requires platform_cod (kill-switch + max_amount_idr + allowed_provinces),
-- store_settings.cod_enabled, AND Mengantar's live quote reporting COD support (!unsupported_cod && coverage_cod !== false).
alter table store_settings
  add column if not exists cod_couriers text[] not null default array['spx']::text[];

comment on column store_settings.cod_couriers is
  'SOM-8: canonical courier codes (e.g. spx, jne, jnt, sicepat) enabled by this seller for COD on Mengantar.';
