import "server-only";
import { schema } from "@tokophi/db";
import { and, eq, asc, desc, sql } from "drizzle-orm";
import { withCurrentTenant, type Tx } from "@/lib/tenant";
import {
  shipmentPaymentState,
  shipmentPaymentLabel,
  type ShipmentPaymentState,
} from "@/lib/shipment-payment";
import { latestPaymentFirst } from "@/lib/data/order-payment";
import { instructionState } from "@/lib/pay-retry";
import { weightForOrder } from "@/lib/shipping-weight";
import { commissionState, type CommissionState } from "@/lib/commission-state";

// The real, per-order truth the detail page needs: line items straight out of `order_line_items`
// (joined to the variant + product for the variant title / image / emoji), the money columns the
// order itself carries, the shipment, the buyer, and the payment.
// Nothing here is derived from the order id — a value that does not exist in the DB comes back as
// `null` and the page renders an honest empty state.

export type OrderLine = {
  /** Snapshot title stored on the line item (what the buyer actually bought). */
  title: string;
  /** Variant title e.g. "Mustard / M" — null when the line has no variant row. */
  variant: string | null;
  qty: number;
  /** Unit price at the time of purchase (IDR). */
  price: number;
  /** Line total as stored (IDR) — NOT recomputed, so a bad row shows as a bad row. */
  total: number;
  /** Real product image (product_media, lowest position) — null when the product has none. */
  image: string | null;
  emoji: string | null;
};

export type OrderMoney = {
  /** orders.subtotal_idr */
  subtotal: number;
  discount: number;
  shipping: number;
  tax: number;
  /** True when PPN is already inside `subtotal` (inclusive) — then it must NOT be added to the total. */
  taxInclusive: boolean;
  /** orders.total_idr */
  total: number;
  /** Σ order_line_items.total_idr — shown next to `subtotal` when they disagree. */
  lineSum: number;
  /** subtotal - discount + shipping + tax; compared against `total`. */
  computedTotal: number;
  /** True when the stored total or subtotal does not reconcile with the real rows. */
  mismatch: boolean;
};

export type OrderFinancialBreakdown = {
  source: "snapshot" | "legacy";
  goodsDiscount: number;
  shippingDiscount: number;
  goodsProceeds: number;
  shippingCharged: number;
  shippingActual: number | null;
  shippingDelta: number;
  sellerShippingDebit: number;
  platformShippingMargin: number;
  sellerEntitlement: number;
  /** 0135 estimates (Mengantar orders): courier tariff + Mengantar COD fee the seller's wallet pays. */
  shippingDeductionEst: number;
  codDeductionEst: number;
  /** sellerEntitlement − deductions − gateway fee (view `net_est_idr`). */
  netEst: number;
  salesTaxLiability: number;
  codFeeBeforeVat: number;
  codFeeVat: number;
  gatewayFeeExpected: number;
  gatewayFeeActual: number;
  buyerPayable: number;
  ledgerSum: number;
  ledgerExpected: number;
  bookingCount: number;
  reconciliationStatus: "cocok" | "selisih" | "legacy";
};

export type OrderShipment = {
  /** orders.courier — NULL unless a shipment was booked (KiriminAja). */
  courier: string | null;
  /** orders.service_type (0053) — the raw type code the shopper paid for. */
  serviceType: string | null;
  /**
   * Human service name ("SPX Standard") resolved from `platform_couriers.services` — the same
   * lateral lookup `bulk-shipping.ts` uses. NULL when the courier/service no longer resolves;
   * the label then falls back to the raw type code rather than printing nothing.
   */
  serviceName: string | null;
  /**
   * BILLABLE parcel weight in grams (`weightForOrder().billableGrams`, Σ variant weight ≥ 1 kg) —
   * the same number `createShipment` declares to the courier, so the label describes the booked
   * parcel, not a third weight.
   */
  weightGrams: number;
  /**
   * orders.awb — the COURIER's waybill. NULL until a courier actually issues one: KiriminAja's
   * request_pickup returns `awb: null` and only fills it once the pickup is accepted. It is never
   * back-filled with the booking reference, so a NULL here means "no scannable resi exists yet"
   * and the shipping label is correctly unprintable.
   */
  awb: string | null;
  /** orders.ka_order_id — the KiriminAja booking reference. Real, but NOT a waybill. */
  kaOrderId: string | null;
  /** orders.sorting_code — the courier's routing code for this AWB (0110). Required on the label for spx/idx/jnt/jtcargo. */
  sortingCode: string | null;
  /** orders.ka_pickup_number — the pickup number, which is also the courier's payment id (0088). */
  pickupNumber: string | null;
  /**
   * Who owes the COURIER for this parcel, and whether it is settled — the ONE separation between
   * the COD flow (the buyer pays the courier; nothing for us to settle) and the VA flow (we owe the
   * shipping cost, and **an unpaid booking never gets a waybill**, so the parcel silently does not
   * ship). Derived by `lib/shipment-payment.ts` from the order's own COD flag, never from the
   * vendor's fields alone. NULL courier booking ⇒ this is still computed and reads `unknown`.
   */
  payment: ShipmentPaymentState;
  /** The same state as merchant-facing Indonesian, formatted server-side. */
  paymentLabel: string;
  /** A Mengantar booking the store's own wallet has not paid yet — "Bayar ongkir" is offered. */
  mengantarPayable: boolean;
  city: string | null;
  province: string | null;
  /**
   * The courier has flagged this parcel (`orders.problem_at`, migration 0062) — set by the tracking
   * poller on a `problem` outcome and CLEARED again the moment the parcel moves. NULL = no known
   * obstacle, which is also what an unmapped tracking status leaves it as: we only flag what the
   * courier actually told us.
   *
   * It is deliberately NOT a status. The order stays `dikirim` — the parcel really is out — so the
   * page renders this alongside the status badge, never instead of it.
   */
  problemAt: Date | null;
  problemAtLabel: string | null;
  /** The courier's reason in merchant-facing Indonesian, as written by the poller. */
  problemNote: string | null;
};

export type OrderBuyer = {
  name: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  province: string | null;
};

/**
 * WHERE THIS PARCEL GOES — the order's own address snapshot (`orders.ship_*`, migration 0042):
 * recipient, phone, street and kodepos frozen at checkout. This is what the label prints and what
 * `createShipment` books with.
 *
 * Only when an order predates the snapshot (no `ship_address`) does this fall back to the
 * CUSTOMER's saved address (`customer_addresses`) — which belongs to the person, not the
 * transaction, and moves when they move. `cityMatchesOrder` then says whether that fallback is even
 * plausible as this parcel's destination; the page warns when it is not. Null when neither exists —
 * the page then shows the order's city and says the street is not recorded. Never invented.
 */
export type OrderAddress = {
  recipient: string | null;
  phone: string | null;
  street: string | null;
  city: string | null;
  province: string | null;
  postcode: string | null;
  cityMatchesOrder: boolean;
};

export type OrderPaymentRecord = {
  /** payments.method (transfer|qris|ovo|gopay|dana|va|cod) */
  method: string;
  methodLabel: string;
  status: "menunggu" | "berhasil" | "gagal";
  paidAtLabel: string | null;
  amount: number;
  adminFee: number;
  /** payments.total when the gateway set it, else amount. */
  total: number;
  virtualAccount: string | null;
  channelCode: string | null;
  /** `menunggu` in the row but past its window (lib/pay-retry.ts) — not payable, re-billable. */
  expired: boolean;
  expiresAtLabel: string | null;
  /** SOM-4: payment provider key (`manual` | `cod` | `autolaris` | …) and provider transaction id. */
  provider: string | null;
  trxId: string | null;
  /** SOM-1a/1b (0128): snapshot of seller's bank account shown at checkout for method='transfer'. */
  transferDestination: { bank: string; account: string; holder: string } | null;
};

/** One bill in the order's history (PAY-RETRY). */
export type OrderPaymentAttempt = {
  reffId: string | null;
  channelCode: string | null;
  status: "menunggu" | "berhasil" | "gagal";
  expired: boolean;
  createdAtLabel: string;
  total: number;
};

/**
 * The BUYER's money on a cancelled/returned prepaid order (Task 8.31, `refunds`). Written by
 * `applyOrderStatusChange` in the cancellation's own transaction; settled by Super Admin. `null` =
 * no obligation exists (COD, unpaid, or a live order). The newest row wins if a payment ever had a
 * settled one and a later open one.
 */
export type OrderRefundRecord = {
  status: "menunggu" | "diproses" | "selesai" | "gagal";
  amount: number;
  /** transfer reference on selesai · refusal reason on gagal · null otherwise */
  note: string | null;
  paidAtLabel: string | null;
};

/**
 * The seller's pickup identity (`store_settings.sender_*`) — what the LABEL prints in its
 * "Pengirim" box. NULL when the seller has not saved a pickup address; the label then shows the
 * store name alone, exactly as before.
 */
export type OrderSender = {
  phone: string | null;
  address: string | null;
  kecamatanName: string | null;
  postcode: string | null;
};

/** The affiliate commission frozen on this order (0116, F-A6) — at most one row per order. */
export type OrderAffiliateRecord = {
  code: string;
  name: string;
  /** How the order was attributed: the `?ref=` link or the code typed at checkout. */
  source: string;
  /** F-A19: the UTM of the click that earned the commission; null when the link had none. */
  utmSource: string | null;
  utmCampaign: string | null;
  baseIdr: number;
  commissionIdr: number;
  rateNote: string | null;
  state: CommissionState;
  eligibleAtLabel: string | null;
  paidAtLabel: string | null;
  paidNote: string | null;
};

export type OrderDetail = {
  /** Authoritative paid flag (`orders.financial_status === "dibayar"`). */
  paid: boolean;
  lines: OrderLine[];
  money: OrderMoney;
  shipment: OrderShipment;
  buyer: OrderBuyer | null;
  /** Order emails to the buyer (0149), oldest first. `terkirim` = accepted by the mail provider. */
  emails: { kind: string; status: string }[];
  address: OrderAddress | null;
  payment: OrderPaymentRecord | null;
  /** Every bill this order was given, oldest first — empty unless there is more than one (PAY-RETRY). */
  paymentAttempts: OrderPaymentAttempt[];
  refund: OrderRefundRecord | null;
  affiliate: OrderAffiliateRecord | null;
  sender: OrderSender | null;
  financial: OrderFinancialBreakdown;
};

const METHOD_LABEL: Record<string, string> = {
  transfer: "Transfer Bank",
  qris: "QRIS",
  ovo: "OVO",
  gopay: "GoPay",
  dana: "DANA",
  va: "Virtual Account",
  cod: "COD (Bayar di Tempat)",
};

const FMT = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Asia/Jakarta",
});

export async function getOrderDetail(
  number: string,
): Promise<OrderDetail | null> {
  return withCurrentTenant((db, storeId) => orderDetailRows(db, storeId, number));
}

/**
 * The query behind the cookie wrapper above, on a caller-supplied tenant transaction (MCP-1).
 * ⚠️ The ORDER lookup by number has no store filter and never had one (same as `origin/main`): RLS
 * alone scopes it, so this MUST run inside `withTenant(storeId)` for that same `storeId`. `storeId`
 * feeds only the explicit filters the sub-reads already had (affiliate, payouts, store settings).
 * `rows-seam.test.ts` pins the first fact (B's order is returned even when A's storeId is passed, and
 * A's order is invisible from B's tenant); the sub-read filters are not covered there.
 */
export async function orderDetailRows(db: Tx, storeId: string, number: string): Promise<OrderDetail | null> {
  // Human service name for the label — same lateral lookup `bulk-shipping.ts` makes; NULL when
  // the courier/service no longer resolves (a platform-disabled courier must not hide the order).
  const serviceName = sql<string | null>`(
    select s->>'name' from platform_couriers pc
    cross join lateral jsonb_array_elements(pc.services) s
    -- QUALIFIED ON PURPOSE. Drizzle emits an interpolated column UNQUALIFIED, and
    -- platform_couriers has its OWN courier column, so the condition became pc.courier =
    -- pc.courier: true for every row, returning the first courier's service name instead of this
    -- order's. service_type was safe only because platform_couriers has no such column -- luck,
    -- not design. Do not put a backtick in a comment inside a template literal; it closes it.
    where pc.courier = "orders"."courier" and s->>'type' = "orders"."service_type"
    limit 1
  )`;
  const [o] = await db
    .select({
      id: schema.orders.id,
      customerId: schema.orders.customerId,
      serviceType: schema.orders.serviceType,
      serviceName,
      subtotal: schema.orders.subtotalIdr,
      discount: schema.orders.discountIdr,
      shipping: schema.orders.shippingIdr,
      tax: schema.orders.taxIdr,
      total: schema.orders.totalIdr,
      status: schema.orders.status,
      financialStatus: schema.orders.financialStatus,
      placedAt: schema.orders.placedAt,
      buyerEmail: schema.orders.buyerEmail,
      city: schema.orders.city,
      province: schema.orders.province,
      courier: schema.orders.courier,
      awb: schema.orders.awb,
      sortingCode: schema.orders.sortingCode,
      kaOrderId: schema.orders.kaOrderId,
      kaPickupNumber: schema.orders.kaPickupNumber,
      kaPaymentStatus: schema.orders.kaPaymentStatus,
      kaPaymentUrl: schema.orders.kaPaymentUrl,
      // SHIP-MENGANTAR: the second provider's booking identity + wallet-paid flag.
      shippingProvider: schema.orders.shippingProvider,
      mgOrderId: schema.orders.mgOrderId,
      mgOrderCode: schema.orders.mgOrderCode,
      mgIsPaid: schema.orders.mgIsPaid,
      problemAt: schema.orders.problemAt,
      problemNote: schema.orders.problemNote,
      // Address SNAPSHOT (migration 0042) — the address this parcel was BOUGHT with.
      shipRecipient: schema.orders.shipRecipient,
      shipPhone: schema.orders.shipPhone,
      shipAddress: schema.orders.shipAddress,
      shipPostcode: schema.orders.shipPostcode,
    })
    .from(schema.orders)
    .where(eq(schema.orders.number, number))
    .limit(1);
  if (!o) return null;

  // Lowest-position image for the line's product (correlated so a product with no media → NULL).
  const image = sql<string | null>`(
    select m.url from ${schema.productMedia} m
    -- QUALIFIED ON PURPOSE -- same trap. product_media has its own id column, so the emitted
    -- m.product_id = "id" bound to m.id and matched nothing. MEASURED on real Postgres: a product
    -- that genuinely has media returned null, so EVERY line item on the order detail rendered
    -- with no image at all.
    where m.product_id = "products"."id"
    order by m.position asc limit 1
  )`;

  const lineRows = await db
    .select({
      title: schema.orderLineItems.title,
      variant: schema.productVariants.title,
      qty: schema.orderLineItems.qty,
      price: schema.orderLineItems.priceIdr,
      total: schema.orderLineItems.totalIdr,
      emoji: schema.products.emoji,
      image,
    })
    .from(schema.orderLineItems)
    .leftJoin(
      schema.productVariants,
      eq(schema.productVariants.id, schema.orderLineItems.variantId),
    )
    .leftJoin(
      schema.products,
      eq(schema.products.id, schema.productVariants.productId),
    )
    .where(eq(schema.orderLineItems.orderId, o.id))
    .orderBy(asc(schema.orderLineItems.id));

  const lines: OrderLine[] = lineRows.map((r) => ({
    title: r.title,
    variant: r.variant ?? null,
    qty: r.qty,
    price: r.price,
    total: r.total,
    image: r.image ?? null,
    emoji: r.emoji ?? null,
  }));

  const lineSum = lines.reduce((s, l) => s + l.total, 0);
  // Inclusive PPN is already INSIDE the subtotal (it does not add to the total); exclusive PPN adds
  // on top. There is no stored mode flag, so infer it from the numbers: if the total is explained
  // WITHOUT adding tax, the tax was inclusive. Otherwise the reconciliation double-counted it and
  // every inclusive order showed a false "tidak cocok" warning.
  const base = o.subtotal - o.discount + o.shipping;
  const taxInclusive = o.tax > 0 && base === o.total;
  const computedTotal = taxInclusive ? base : base + o.tax;
  const money: OrderMoney = {
    subtotal: o.subtotal,
    discount: o.discount,
    shipping: o.shipping,
    tax: o.tax,
    taxInclusive,
    total: o.total,
    lineSum,
    computedTotal,
    mismatch: lineSum !== o.subtotal || computedTotal !== o.total,
  };

  let buyer: OrderBuyer | null = null;
  // ── The parcel's address is the ORDER's, not the customer's ──────────────────────────────────
  // This used to read `customer_addresses` exclusively, and the comment above said "there is no
  // per-order address snapshot". There is: migration 0042 added ship_recipient/ship_phone/
  // ship_address/ship_postcode/ship_district_id, and 686 of 701 orders carry one. Reading the
  // CUSTOMER's row instead means a buyer who moved house silently moves every past parcel with
  // them — and this address is what gets PRINTED ON THE LABEL (order-detail.tsx → buildLabelHtml).
  // The snapshot is the address the shopper checked out with and the one createShipment books.
  let address: OrderAddress | null = o.shipAddress?.trim()
    ? {
        recipient: o.shipRecipient ?? null,
        phone: o.shipPhone ?? null,
        street: o.shipAddress,
        city: o.city ?? null,
        province: o.province ?? null,
        postcode: o.shipPostcode ?? null,
        // It IS the order's own address — it cannot disagree with the order's city.
        cityMatchesOrder: true,
      }
    : null;

  const emails = await db
    .select({ kind: schema.orderEmails.kind, status: schema.orderEmails.status })
    .from(schema.orderEmails)
    .where(and(eq(schema.orderEmails.orderId, o.id), eq(schema.orderEmails.storeId, storeId)))
    .orderBy(asc(schema.orderEmails.createdAt));

  if (o.customerId) {
    const [c] = await db
      .select({
        name: schema.customers.name,
        email: schema.customers.email,
        phone: schema.customers.phone,
        city: schema.customers.city,
        province: schema.customers.province,
      })
      .from(schema.customers)
      .where(eq(schema.customers.id, o.customerId))
      .limit(1);
    if (c) {
      buyer = {
        name: c.name,
        // The address typed on THIS order (0149); the customer row may have been overwritten since.
        email: o.buyerEmail ?? c.email ?? null,
        phone: c.phone ?? null,
        city: c.city ?? null,
        province: c.province ?? null,
      };
    }
    const [a] = await db
      .select({
        address: schema.customerAddresses.address,
        city: schema.customerAddresses.city,
        province: schema.customerAddresses.province,
        postcode: schema.customerAddresses.postcode,
        recipient: schema.customerAddresses.recipient,
        phone: schema.customerAddresses.phone,
      })
      .from(schema.customerAddresses)
      .where(eq(schema.customerAddresses.customerId, o.customerId))
      .orderBy(asc(schema.customerAddresses.id))
      .limit(1);
    // FALLBACK ONLY — a pre-0042 order with no snapshot. Then, and only then, the customer's
    // saved address is the best guess available, and `cityMatchesOrder` tells the page how much
    // to trust it (the page shows an amber warning when it points at a different city).
    if (a && !address) {
      address = {
        recipient: a.recipient ?? null,
        phone: a.phone ?? null,
        street: a.address ?? null,
        city: a.city ?? null,
        province: a.province ?? null,
        postcode: a.postcode ?? null,
        // The order carries its own destination city; when the saved address points somewhere
        // else, this address is NOT this parcel's destination and the page must say so.
        cityMatchesOrder:
          !!a.city &&
          !!o.city &&
          a.city.trim().toLowerCase() === o.city.trim().toLowerCase(),
      };
    }
  }

  // Every attempt, "the order's payment" first (PAY-RETRY: an order can carry several bills now).
  const payRows = await db
    .select()
    .from(schema.payments)
    .where(eq(schema.payments.orderId, o.id))
    // ⚠️ THE SAME ordering the LIST uses (`lib/data/orders.ts`), because it is now literally the
    // same expression: `latestPaymentFirst()` in `lib/data/order-payment.ts`. Most recently PAID
    // first, unpaid last, id as the tie-break — one order, one answer.
    //
    // This line used to read `desc(schema.payments.paidAt), desc(schema.payments.id)` and a comment
    // above it claimed it matched the list. It did not: drizzle's `desc()` emits a BARE `desc`, and
    // bare DESC in Postgres is NULLS FIRST, so this page ranked UNPAID payments first while the list
    // ranked them last. Measured: list `cod`, detail `va`, same order.
    .orderBy(latestPaymentFirst());
  const p = payRows[0];
  // PAY-RETRY: `menunggu` is the ROW; whether the bill can still be paid is `instructionState`, the
  // same reading the shopper's retry, the Seller's re-bill and the cron use. Server-side `now` — a
  // data-layer read, not a render path.
  const now = new Date();
  const expired = (r: typeof p) =>
    r.method !== "cod" && r.status === "menunggu" && instructionState(r, o.placedAt, now) === "expired";

  const payment: OrderPaymentRecord | null = p
    ? {
        method: p.method,
        methodLabel: METHOD_LABEL[p.method] ?? p.method,
        status: p.status,
        paidAtLabel: p.paidAt ? FMT.format(p.paidAt) : null,
        amount: p.amountIdr,
        adminFee: p.adminFee ?? 0,
        total: p.total && p.total > 0 ? p.total : p.amountIdr,
        virtualAccount: p.virtualAccount ?? null,
        channelCode: p.channelCode ?? null,
        expired: expired(p),
        expiresAtLabel: p.expiresAt ? FMT.format(p.expiresAt) : null,
        provider: p.provider ?? null,
        trxId: p.trxId ?? null,
        transferDestination: p.transferDestination ?? null,
      }
    : null;
  // Read-only history, shown only when there is more than one bill (a retry happened).
  const paymentAttempts: OrderPaymentAttempt[] =
    payRows.length > 1
      ? [...payRows]
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .map((r) => ({
            reffId: r.reffId ?? null,
            channelCode: r.channelCode ?? null,
            status: r.status,
            expired: expired(r),
            createdAtLabel: FMT.format(r.createdAt),
            total: r.total && r.total > 0 ? r.total : r.amountIdr,
          }))
      : [];

  // Task 8.31 — under RLS (`refunds` has a tenant policy), so a merchant sees only their own.
  const [rf] = await db
    .select({ status: schema.refunds.status, amount: schema.refunds.amountIdr, note: schema.refunds.note, paidAt: schema.refunds.paidAt })
    .from(schema.refunds)
    .where(eq(schema.refunds.orderId, o.id))
    .orderBy(desc(schema.refunds.requestedAt))
    .limit(1);
  const refund: OrderRefundRecord | null = rf
    ? { status: rf.status, amount: rf.amount, note: rf.note ?? null, paidAtLabel: rf.paidAt ? FMT.format(rf.paidAt) : null }
    : null;

  // Affiliate commission — explicit store_id on both tables (the WHERE is the rule, RLS is the net).
  const ac = schema.affiliateCommissions;
  const [aff] = await db
    .select({
      code: schema.affiliates.code,
      name: schema.affiliates.name,
      source: ac.source,
      utmSource: ac.utmSource,
      utmCampaign: ac.utmCampaign,
      baseIdr: ac.baseIdr,
      commissionIdr: ac.commissionIdr,
      rateNote: ac.rateNote,
      status: ac.status,
      eligibleAt: ac.eligibleAt,
      paidAt: ac.paidAt,
      paidNote: ac.paidNote,
      isReady: sql<boolean>`${ac.status} = 'pending' and ${ac.eligibleAt} is not null and ${ac.eligibleAt} <= now()`,
    })
    .from(ac)
    .innerJoin(schema.affiliates, and(eq(schema.affiliates.id, ac.affiliateId), eq(schema.affiliates.storeId, storeId)))
    .where(and(eq(ac.orderId, o.id), eq(ac.storeId, storeId)))
    .limit(1);
  const affiliate: OrderAffiliateRecord | null = aff
    ? {
        code: aff.code,
        name: aff.name,
        source: aff.source,
        utmSource: aff.utmSource,
        utmCampaign: aff.utmCampaign,
        baseIdr: Number(aff.baseIdr),
        commissionIdr: Number(aff.commissionIdr),
        rateNote: aff.rateNote,
        state: commissionState({ status: aff.status, isReady: aff.isReady, hasEligibleAt: !!aff.eligibleAt }),
        eligibleAtLabel: aff.eligibleAt ? FMT.format(aff.eligibleAt) : null,
        paidAtLabel: aff.paidAt ? FMT.format(aff.paidAt) : null,
        paidNote: aff.paidNote ?? null,
      }
    : null;

  const [financial] = await db
    .select()
    .from(schema.orderFinancials)
    .where(eq(schema.orderFinancials.orderId, o.id))
    .limit(1);
  const bookings = await db
    .select()
    .from(schema.shipmentBookings)
    .where(eq(schema.shipmentBookings.orderId, o.id))
    .orderBy(desc(schema.shipmentBookings.createdAt));
  const acceptedBooking =
    bookings.find(
      (booking) =>
        booking.status === "accepted" ||
        booking.status === "cancellation_requested",
    ) ?? null;
  // "Hak Seller" = THE view (0102/0104/0116), the same figure Keuangan, Penghasilan and the Pesanan CSV
  // read. It used to be computed here as goods − debit, falling back to o.total on legacy orders, so
  // 169 of 219 demo orders showed a different Hak Seller here than on Keuangan (audit 2026-12-06).
  const [entitlement] = (await db.execute(sql`
    select seller_entitlement_idr::bigint as v, goods_proceeds_idr::bigint as goods,
           shipping_deduction_est_idr::bigint as ship, cod_deduction_est_idr::bigint as cod, net_est_idr::bigint as net
      from order_seller_entitlements where order_id = ${o.id}
  `)) as unknown as { v: string | number; goods: string | number; ship: string | number; cod: string | number; net: string | number }[];
  const [ledger] = (await db.execute(sql`
    select coalesce(sum(amount_idr), 0)::bigint as total, count(*)::int as rows
      from ledger_entries
     where store_id = ${storeId} and order_id = ${o.id}
  `)) as unknown as { total: string | number; rows: number }[];
  // Legacy (no snapshot) goods = subtotal − discount, from the view — not o.total, which carried ongkir.
  const goodsProceeds = Number(financial?.goodsProceedsIdr ?? entitlement?.goods ?? o.total);
  const shippingCharged = Number(financial?.shippingChargedIdr ?? o.shipping);
  const shippingActual = acceptedBooking
    ? Number(acceptedBooking.shippingActualIdr)
    : null;
  const sellerDebit = Number(acceptedBooking?.sellerDebitIdr ?? 0);
  const gatewayExpected = Number(financial?.expectedGatewayFeeIdr ?? 0);
  const gatewayActual = Number(p?.adminFee ?? 0);
  const buyerPayable = Number(
    p?.total && p.total > 0
      ? p.total
      : (financial?.orderPayableIdr ?? o.total),
  );
  const sellerEntitlement = Number(entitlement?.v ?? goodsProceeds - sellerDebit);
  const isManualTransfer = p?.method === "transfer" || p?.provider === "manual";
  // SOM-1b: manual bank transfers go straight to the seller's bank account — 0 platform ledger rows.
  let ledgerExpected = isManualTransfer ? 0 : sellerEntitlement;
  if (!isManualTransfer && (o.status === "batal" || o.status === "retur"))
    ledgerExpected = -sellerDebit;
  const ledgerSum = Number(ledger?.total ?? 0);
  const mismatch =
    !!financial &&
    (Number(financial.orderPayableIdr) !== o.total ||
      (!!p &&
        Number(p.total ?? 0) !==
          Number(financial.orderPayableIdr) + gatewayActual) ||
      (!!p && gatewayExpected !== gatewayActual) ||
      (!!acceptedBooking &&
        Number(acceptedBooking.shippingDeltaIdr) !==
          shippingActual! - shippingCharged) ||
      // SOM-6a: only an order that HAS ledger rows (pre-freeze history) is held to the ledger.
      (o.financialStatus === "dibayar" && Number(ledger?.rows ?? 0) > 0 && ledgerSum !== ledgerExpected));
  const financialBreakdown: OrderFinancialBreakdown = {
    source: financial ? "snapshot" : "legacy",
    goodsDiscount: Number(financial?.goodsDiscountIdr ?? o.discount),
    shippingDiscount: Number(financial?.shippingDiscountIdr ?? 0),
    goodsProceeds,
    shippingCharged,
    shippingActual,
    shippingDelta: Number(acceptedBooking?.shippingDeltaIdr ?? 0),
    sellerShippingDebit: sellerDebit,
    platformShippingMargin: Number(acceptedBooking?.platformMarginIdr ?? 0),
    sellerEntitlement,
    shippingDeductionEst: Number(entitlement?.ship ?? 0),
    codDeductionEst: Number(entitlement?.cod ?? 0),
    netEst: Number(entitlement?.net ?? sellerEntitlement),
    salesTaxLiability: o.tax,
    codFeeBeforeVat: Number(financial?.codFeeBeforeVatIdr ?? 0),
    codFeeVat: Number(financial?.codFeeVatIdr ?? 0),
    gatewayFeeExpected: gatewayExpected,
    gatewayFeeActual: gatewayActual,
    buyerPayable,
    ledgerSum,
    ledgerExpected,
    bookingCount: bookings.length,
    reconciliationStatus: financial
      ? mismatch
        ? "selisih"
        : "cocok"
      : "legacy",
  };

  // Billable weight — the number the booking declares to the courier (label's "Isi" header).
  const pkg = await weightForOrder(db, o.id);

  // The seller's pickup identity, for the label's "Pengirim" box. `store_settings` is RLS-scoped,
  // but it is keyed by store_id — filter explicitly rather than trusting RLS blindly.
  const [ss] = await db
    .select({
      phone: schema.storeSettings.senderPhone,
      address: schema.storeSettings.senderAddress,
      kecamatanName: schema.storeSettings.senderKecamatanName,
      postcode: schema.storeSettings.senderPostcode,
    })
    .from(schema.storeSettings)
    .where(eq(schema.storeSettings.storeId, storeId))
    .limit(1);
  const sender: OrderSender | null = ss
    ? {
        phone: ss.phone?.trim() || null,
        address: ss.address?.trim() || null,
        kecamatanName: ss.kecamatanName?.trim() || null,
        postcode: ss.postcode?.trim() || null,
      }
    : null;

  // Separate the two COURIER money flows ONCE, here, so no render path has to reason about it.
  // Must sit AFTER `payment`: the COD flag comes from `payments.method` — the same expression
  // lib/cod.ts and the Pesanan tabs partition on — never from the vendor's own payment fields,
  // which the docs do not define for a COD package.
  const shipmentPayment: ShipmentPaymentState = shipmentPaymentState({
    isCod: payment?.method === "cod",
    // A Mengantar booking is paid from the STORE'S OWN Mengantar wallet: `mg_is_paid=false` is the same
    // "booked, no waybill until settled" state as KiriminAja's `unpaid`; `null` after a booking = a
    // "Bayar ongkir" whose outcome is still being confirmed (in flight, not payable again).
    kaPaymentStatus:
      o.shippingProvider === "mengantar" ? (!o.mgOrderId ? null : o.mgIsPaid === null ? "pending" : o.mgIsPaid ? "paid" : "unpaid") : o.kaPaymentStatus,
    kaPaymentUrl: o.shippingProvider === "mengantar" ? null : o.kaPaymentUrl,
  });

  return {
    paid: o.financialStatus === "dibayar",
    lines,
    money,
    shipment: {
      courier: o.courier ?? null,
      serviceType: o.serviceType ?? null,
      serviceName: o.serviceName ?? null,
      weightGrams: pkg.billableGrams,
      awb: o.awb ?? null,
      sortingCode: o.sortingCode ?? null,
      // The booking reference the screen shows and keys "booked" on — either provider's.
      kaOrderId: o.kaOrderId ?? o.mgOrderCode ?? o.mgOrderId ?? null,
      pickupNumber: o.kaPickupNumber ?? null,
      // The COD flag comes from `payments.method` — the same expression lib/cod.ts and the
      // Pesanan tabs partition on — never from the vendor's payment fields.
      payment: shipmentPayment,
      paymentLabel: shipmentPaymentLabel(shipmentPayment),
      // The seller can pay it themselves from their Mengantar wallet ("Bayar ongkir").
      mengantarPayable: o.shippingProvider === "mengantar" && !!o.mgOrderId && o.mgIsPaid === false,
      city: o.city ?? null,
      province: o.province ?? null,
      problemAt: o.problemAt ?? null,
      // "macet sejak <tanggal>" — the age is the seller's actual question, so the label is
      // formatted here (server, id-ID, Asia/Jakarta) rather than in a render path.
      problemAtLabel: o.problemAt ? FMT.format(o.problemAt) : null,
      problemNote: o.problemNote ?? null,
    },
    buyer,
    emails,
    address,
    payment,
    paymentAttempts,
    refund,
    affiliate,
    sender,
    financial: financialBreakdown,
  };
}
