-- 0132 (SOM-9 / ADR 0023): Mengantar becomes the sole shipping provider across TokoΦ.
-- Historic tables and columns (orders.shipping_provider NULL, orders.ka_order_id, shipment_bookings,
-- shipping_aggregator, kiriminaja_areas, kelurahan.ka_kelurahan_id) are preserved for history and
-- address reference (zero DROP TABLE / DROP COLUMN). Stored KiriminAja secrets are wiped.
alter table stores alter column shipping_provider set default 'mengantar';
update stores set shipping_provider = 'mengantar' where shipping_provider is distinct from 'mengantar';

alter table shipping_provider_config alter column active_provider set default 'mengantar';
insert into shipping_provider_config (id, active_provider)
  values (1, 'mengantar')
  on conflict (id) do update set active_provider = 'mengantar', updated_at = now();

update shipping_aggregator
   set api_key = null,
       sandbox_key_enc = null,
       production_key_enc = null,
       enabled = false
 where api_key is not null
    or sandbox_key_enc is not null
    or production_key_enc is not null
    or enabled = true;

alter table signup_codes alter column shipping_provider set default 'mengantar';

comment on column stores.shipping_provider is
  'SOM-9: sole active shipping provider is mengantar (historic KiriminAja orders remain readable via orders.shipping_provider).';
