import "server-only";
import { schema } from "@tokophi/db";
import { and, eq, sql } from "drizzle-orm";
import { can } from "@/lib/rbac-policy";
import { z } from "zod";
import { dashboardOrderCountRows, orderListRows } from "@/lib/data/orders";
import { orderDetailRows } from "@/lib/data/order-detail";
import { ORDER_TABS, PAYMENT_METHODS } from "@/components/admin/pesanan/order-list-types";
import type { McpTool } from "../tool";
import { UNTRUSTED_NOTE, firstName, maskMail, maskPhone, untrusted } from "../redact";

/**
 * Phase-1 order tools (plan §5.1). Every output is an EXPLICIT projection: a field added to the Seller's view types
 * later does not reach a model until someone lists it here. Money is whole rupiah (`*_idr`).
 */

const TAB_VALUES = ORDER_TABS.map((t) => t.value) as [string, ...string[]];
const LIST_MAX = 25;

/** `INV-4819`, `#inv-4819` → `INV-4819`. Anything else is refused by the schema, never queried. */
const ORDER_NUMBER = z
  .string()
  .max(64)
  .trim()
  .transform((s) => s.replace(/^#/, "").toUpperCase())
  .pipe(z.string().regex(/^[A-Z0-9][A-Z0-9-]{0,39}$/, "Nomor pesanan tidak valid"));

export const listOrders: McpTool = {
  name: "tokophi_list_orders",
  title: "Daftar pesanan",
  description:
    "List this store's orders, newest first, with the same tabs as the Seller's Pesanan screen " +
    "(semua, belum_bayar, perlu_dikirim, dikirim, selesai, pengembalian). Returns per-tab counts for the same filters. " +
    "Buyer shown by first name and city only. " +
    UNTRUSTED_NOTE,
  capability: "orders:read",
  inputSchema: z
    .object({
      tab: z.enum(TAB_VALUES).optional().describe("Default semua"),
      search_by: z.enum(["no", "pembeli", "produk", "resi"]).optional().describe("What `q` matches; default no"),
      q: z.string().max(100).trim().optional(), // max BEFORE trim (zod checks run in order)
      courier: z.string().max(40).trim().optional(),
      payment_method: z.enum(PAYMENT_METHODS as [string, ...string[]]).optional(),
      page: z.number().int().min(1).max(1000).optional(),
      limit: z.number().int().min(1).max(LIST_MAX).optional().describe(`Rows per page, max ${LIST_MAX}`),
    })
    .strict(),
  async run(args, tx) {
    const a = args as {
      tab?: string;
      search_by?: "no" | "pembeli" | "produk" | "resi";
      q?: string;
      courier?: string;
      payment_method?: string;
      page?: number;
      limit?: number;
    };
    const r = await orderListRows(tx, {
      tab: a.tab as never,
      field: a.search_by,
      q: a.q,
      courier: a.courier,
      method: a.payment_method,
      page: a.page,
      pageSize: a.limit ?? 10,
    });
    return {
      tab: a.tab ?? "semua",
      page: r.page,
      page_count: r.pageCount,
      total: r.total,
      counts: r.counts,
      orders: r.rows.map((o) => ({
        number: o.number,
        status: o.status,
        paid: o.paid,
        payment_method: o.paymentMethod,
        total_idr: o.total,
        seller_entitlement_idr: o.sellerEntitlement,
        courier: o.courier,
        awb: o.awb,
        has_courier_problem: o.problem === true,
        placed_minutes_ago: o.minutesAgo,
        city: o.city || null,
        buyer: untrusted("buyer_first_name", firstName(o.buyer)),
        items: o.lines.map((l) => ({ title: l.title, variant: l.variant, qty: l.qty })),
        line_count: o.lineCount,
        total_qty: o.totalQty,
      })),
    };
  },
};

export const getOrder: McpTool = {
  name: "tokophi_get_order",
  title: "Detail pesanan",
  description:
    "One order by its number (e.g. INV-4819): items, money breakdown (Hak Seller = seller_entitlement_idr), " +
    "payment state, shipment and buyer. Buyer phone and email are masked; the street address is included only " +
    "when this connection holds customers:read. " +
    UNTRUSTED_NOTE,
  capability: "orders:read",
  inputSchema: z.object({ number: ORDER_NUMBER.describe("Order number, e.g. INV-4819") }).strict(),
  async run(args, tx, principal) {
    const { number } = args as { number: string };
    // The header the detail view does not carry. RLS scopes it to the token's store (this runs in withTenant).
    const [head] = await tx
      .select({
        number: schema.orders.number,
        status: schema.orders.status,
        placedAt: schema.orders.placedAt,
        returnReason: schema.orders.returnReason,
        now: sql<Date>`now()`,
      })
      .from(schema.orders)
      // The store filter on top of RLS: the WHERE is the rule, RLS is the net.
      .where(and(eq(schema.orders.storeId, principal.storeId), eq(schema.orders.number, number)))
      .limit(1);
    if (!head) return { found: false, number };
    const d = await orderDetailRows(tx, principal.storeId, number);
    if (!d) return { found: false, number };
    // Role AND grant, the same pair `mcpGate` checks: a demoted user's old grant does not keep the street.
    const street = can(principal.role, "customers:read") && principal.scopes.includes("customers:read");
    return {
      found: true,
      number: head.number,
      status: head.status,
      paid: d.paid,
      placed_minutes_ago: Math.max(0, Math.round((new Date(head.now).getTime() - head.placedAt.getTime()) / 60_000)),
      items: d.lines.map((l) => ({ title: l.title, variant: l.variant, qty: l.qty, price_idr: l.price, total_idr: l.total })),
      money: {
        subtotal_idr: d.money.subtotal,
        discount_idr: d.money.discount,
        shipping_idr: d.money.shipping,
        cod_fee_idr: d.money.codFee,
        tax_idr: d.money.tax,
        tax_inclusive: d.money.taxInclusive,
        total_idr: d.money.total,
        seller_entitlement_idr: d.financial.sellerEntitlement,
      },
      payment: d.payment
        ? {
            method: d.payment.method,
            method_label: d.payment.methodLabel,
            status: d.payment.status,
            expired: d.payment.expired,
            paid_at: d.payment.paidAtLabel,
            total_idr: d.payment.total,
          }
        : null,
      refund: d.refund ? { status: d.refund.status, amount_idr: d.refund.amount } : null,
      shipment: {
        courier: d.shipment.courier,
        service: d.shipment.serviceName ?? d.shipment.serviceType,
        awb: d.shipment.awb,
        weight_grams: d.shipment.weightGrams,
        payment_state: d.shipment.paymentLabel,
        courier_problem: untrusted("courier_problem_note", d.shipment.problemNote),
      },
      buyer: d.buyer
        ? {
            name: untrusted("buyer_first_name", firstName(d.buyer.name)),
            phone: maskPhone(d.buyer.phone),
            email: maskMail(d.buyer.email),
            city: d.buyer.city,
            province: d.buyer.province,
          }
        : null,
      ship_to: d.address
        ? {
            recipient: untrusted("recipient_first_name", firstName(d.address.recipient)),
            phone: maskPhone(d.address.phone),
            street: street ? untrusted("ship_street", d.address.street) : null,
            city: d.address.city,
            province: d.address.province,
            postcode: d.address.postcode,
          }
        : null,
      affiliate: d.affiliate ? { code: d.affiliate.code, commission_idr: d.affiliate.commissionIdr, state: d.affiliate.state } : null,
      return_reason: untrusted("return_reason", head.returnReason),
    };
  },
};

export const orderCounts: McpTool = {
  name: "tokophi_order_counts",
  title: "Ringkasan antrian pesanan",
  description:
    "Counts the Seller acts on now: perlu_dikirim (paid or COD, not yet shipped) with its Hak Seller value, " +
    "belum_bayar, and transfers awaiting the seller's confirmation.",
  capability: "orders:read",
  inputSchema: z.object({}).strict(),
  async run(_args, tx) {
    const c = await dashboardOrderCountRows(tx);
    return {
      perlu_dikirim: c.perluDikirim,
      perlu_dikirim_value_idr: c.perluDikirimValue,
      belum_bayar: c.belumBayar,
      menunggu_konfirmasi_transfer: c.menungguTransfer ?? 0,
    };
  },
};

export const ORDER_TOOLS: readonly McpTool[] = [listOrders, getOrder, orderCounts];
