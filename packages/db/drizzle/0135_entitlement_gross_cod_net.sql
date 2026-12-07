-- 0135 (COD-FIN-1206 follow-up, owner 2026-12-06): Hak Seller is the GROSS money the seller receives;
-- an ESTIMATED net sits beside it.
--
-- Owner ruling: "biaya COD 3,33% (include PPN) … masuk hak seller. Seller omset global jadi keseluruhan
-- masuk seller. Namun ada hitungan bersihnya di luar admin, biaya COD dan biaya ongkir."
--
-- Since SOM-8/SOM-9 a Mengantar-stamped COD order is collected by the courier into the SELLER's own
-- Mengantar wallet — goods, ongkir AND the COD fee the buyer paid. 0116 already passed the ongkir
-- through; this adds the COD fee (`order_financials.cod_fee_final_idr`, PPN included) to
-- `seller_entitlement_idr`, and three new columns state what Mengantar takes back out of that wallet:
--
--   shipping_deduction_est_idr  the courier tariff the seller's wallet pays: the accepted booking's
--                               `mg_seller_price_idr` (SOM-7b snapshot) when booked, else the ongkir
--                               the buyer paid (the quote the order was priced at).
--   cod_deduction_est_idr       Mengantar's own COD fee. Measured 2026-12-06 on /order/estimate: codFee
--                               = 3,33 % of COD_AMOUNT (3.329 / 16.649 / 33.299 on 100k / 500k / 1M), the
--                               same rate the buyer was charged — so the order's own all-in fee is used.
--   net_est_idr                 seller_entitlement_idr − both deductions − the plugin gateway fee.
--
-- ESTIMATES, named so: the real figures arrive with Mengantar's settlement, which nothing reads yet.
-- Only Mengantar-stamped orders change. Legacy / KiriminAja orders keep their old entitlement (their COD
-- fee was platform money), their deductions are 0, and their ledger reconciliation is untouched.
--
-- Columns are only APPENDED (Postgres CREATE OR REPLACE VIEW cannot reorder or retype), so every
-- existing reader keeps working; `seller_entitlement_idr` keeps its numeric type. Idempotent by nature.

CREATE OR REPLACE VIEW "order_seller_entitlements" AS
 SELECT o.id AS order_id,
    o.store_id,
    COALESCE(f.shipping_charged_idr, o.shipping_idr) AS shipping_charged_idr,
    COALESCE(f.goods_proceeds_idr, GREATEST(o.subtotal_idr - o.discount_idr, 0)) AS goods_proceeds_idr,
    COALESCE(b.seller_debit_idr, 0::numeric) AS seller_shipping_debit_idr,
    f.order_id IS NULL AS legacy,
    (CASE WHEN f.order_id IS NULL
          THEN GREATEST(o.subtotal_idr - o.discount_idr, 0)::numeric
          ELSE f.goods_proceeds_idr::numeric
             + GREATEST(COALESCE(o.tax_idr, 0) - f.included_sales_tax_idr, 0)::numeric
     END) - COALESCE(b.seller_debit_idr, 0::numeric)
      + (CASE WHEN o.shipping_provider = 'mengantar' THEN GREATEST(COALESCE(f.shipping_charged_idr, o.shipping_idr), 0) ELSE 0 END)::numeric
      + (CASE WHEN o.shipping_provider = 'mengantar' THEN COALESCE(f.cod_fee_final_idr, 0) ELSE 0 END)::numeric AS seller_entitlement_idr,
    (CASE WHEN f.order_id IS NULL THEN 0
          ELSE GREATEST(COALESCE(o.tax_idr, 0) - f.included_sales_tax_idr, 0)
     END) AS sales_tax_added_idr,
    (CASE WHEN o.shipping_provider = 'mengantar' THEN GREATEST(COALESCE(f.shipping_charged_idr, o.shipping_idr), 0) ELSE 0 END) AS shipping_pass_through_idr,
    -- ── 0135 ──
    (CASE WHEN o.shipping_provider = 'mengantar' THEN COALESCE(f.cod_fee_final_idr, 0) ELSE 0 END) AS cod_fee_pass_through_idr,
    (CASE WHEN o.shipping_provider = 'mengantar'
          THEN COALESCE(b.mg_seller_price_idr, GREATEST(COALESCE(f.shipping_charged_idr, o.shipping_idr), 0)::numeric)
          ELSE 0 END)::numeric AS shipping_deduction_est_idr,
    (CASE WHEN o.shipping_provider = 'mengantar' THEN COALESCE(f.cod_fee_final_idr, 0) ELSE 0 END) AS cod_deduction_est_idr,
    -- net = gross − shipping deduction − COD deduction − plugin gateway fee. The COD fee is in the gross
    -- and in the COD deduction alike, so it cancels: written out so the arithmetic reads like the sentence.
    ((CASE WHEN f.order_id IS NULL
          THEN GREATEST(o.subtotal_idr - o.discount_idr, 0)::numeric
          ELSE f.goods_proceeds_idr::numeric
             + GREATEST(COALESCE(o.tax_idr, 0) - f.included_sales_tax_idr, 0)::numeric
     END) - COALESCE(b.seller_debit_idr, 0::numeric)
      + (CASE WHEN o.shipping_provider = 'mengantar' THEN GREATEST(COALESCE(f.shipping_charged_idr, o.shipping_idr), 0) ELSE 0 END)::numeric
      + (CASE WHEN o.shipping_provider = 'mengantar' THEN COALESCE(f.cod_fee_final_idr, 0) ELSE 0 END)::numeric
      - (CASE WHEN o.shipping_provider = 'mengantar'
              THEN COALESCE(b.mg_seller_price_idr, GREATEST(COALESCE(f.shipping_charged_idr, o.shipping_idr), 0)::numeric)
              ELSE 0 END)::numeric
      - (CASE WHEN o.shipping_provider = 'mengantar' THEN COALESCE(f.cod_fee_final_idr, 0) ELSE 0 END)::numeric
      - COALESCE(p.admin_fee, 0)::numeric) AS net_est_idr
   FROM orders o
     LEFT JOIN order_financials f ON f.order_id = o.id
     LEFT JOIN LATERAL ( SELECT sum(shipment_bookings.seller_debit_idr) AS seller_debit_idr,
                                sum(shipment_bookings.mg_seller_price_idr) AS mg_seller_price_idr
           FROM shipment_bookings
          WHERE shipment_bookings.order_id = o.id AND (shipment_bookings.status = ANY (ARRAY['accepted'::shipment_booking_status, 'cancellation_requested'::shipment_booking_status]))) b ON true
     LEFT JOIN LATERAL ( SELECT payments.admin_fee
           FROM payments
          WHERE payments.order_id = o.id
          ORDER BY payments.paid_at DESC NULLS LAST, payments.id DESC
          LIMIT 1) p ON true;--> statement-breakpoint

comment on view "order_seller_entitlements" is
  'Seller entitlement per order = the GROSS money the seller receives. 0116: Mengantar orders add the buyer-paid shipping; 0135: and the buyer-paid COD fee (PPN incl.), both land in the seller''s Mengantar wallet. 0135 also appends shipping_deduction_est_idr / cod_deduction_est_idr / net_est_idr — ESTIMATES of what Mengantar takes back (booking mg_seller_price_idr or the quoted ongkir; the order''s own 3,33 % COD fee) until settlement data is read.';
