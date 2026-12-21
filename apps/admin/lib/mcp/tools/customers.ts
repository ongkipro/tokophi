import "server-only";
import { z } from "zod";
import { CUSTOMER_LIST_CAP, customerDetailRows, customerListRows, customerOrderRows } from "@/lib/data/customers";
import type { McpTool } from "../tool";
import { UNTRUSTED_NOTE, maskMail, maskPhone, untrusted } from "../redact";

/**
 * Phase-1 customer tools (plan §5.1, `customers:read`). A customer's name is what the BUYER typed at checkout, so it
 * leaves as `untrusted`; phone and email masked; no address; the seller's private notes and tags stay out. A
 * customer is matched to orders by `orders.customer_id` only — never by phone or email.
 */
const LIST_MAX = 25;

const view = (c: Awaited<ReturnType<typeof customerListRows>>[number]) => ({
  id: c.id,
  name: untrusted("customer_name", c.name),
  city: c.city || null,
  segment: c.segment,
  orders: c.orders,
  spent_idr: c.spent,
  // Tamu (no account) is the normal case: buying never requires an account.
  registered: c.registered,
  last_order_minutes_ago: c.lastOrderMinutesAgo,
  phone: maskPhone(c.phone),
  email: maskMail(c.email),
});

export const listCustomers: McpTool = {
  name: "tokophi_list_customers",
  title: "Daftar pelanggan",
  description:
    "List this store's customers, highest spend first: name, city, segment (baru/reguler/loyal/vip), order count " +
    "and total spent (cancelled orders excluded). Phone and email are masked; no address. " +
    UNTRUSTED_NOTE,
  capability: "customers:read",
  inputSchema: z
    .object({
      segment: z.enum(["baru", "reguler", "loyal", "vip"]).optional(),
      q: z.string().trim().max(100).optional().describe("Matches the customer name, case-insensitive"),
      page: z.number().int().min(1).max(1000).optional(),
      limit: z.number().int().min(1).max(LIST_MAX).optional().describe(`Rows per page, max ${LIST_MAX}`),
    })
    .strict(),
  async run(args, tx) {
    const a = args as { segment?: string; q?: string; page?: number; limit?: number };
    // lazy: the Pelanggan screen filters the same capped list in memory (CUSTOMER_LIST_CAP, far above today's
    // largest store). Past that, move segment/q/paging into customerListRows' SQL.
    const all = await customerListRows(tx, { limit: CUSTOMER_LIST_CAP });
    const q = a.q?.toLocaleLowerCase("id-ID");
    const rows = all.filter(
      (c) => (!a.segment || c.segment === a.segment) && (!q || c.name.toLocaleLowerCase("id-ID").includes(q)),
    );
    const limit = a.limit ?? 10;
    const page = a.page ?? 1;
    return {
      total: rows.length,
      page,
      page_count: Math.max(1, Math.ceil(rows.length / limit)),
      customers: rows.slice((page - 1) * limit, page * limit).map(view),
    };
  },
};

export const getCustomer: McpTool = {
  name: "tokophi_get_customer",
  title: "Detail pelanggan",
  description:
    "One customer by id (from tokophi_list_customers) with their 10 most recent orders in this store. " +
    "Phone and email are masked; no address. " +
    UNTRUSTED_NOTE,
  capability: "customers:read",
  inputSchema: z.object({ id: z.uuid() }).strict(),
  async run(args, tx) {
    const { id } = args as { id: string };
    const c = await customerDetailRows(tx, id);
    if (!c) return { found: false, id };
    const orders = await customerOrderRows(tx, id);
    return {
      found: true,
      ...view(c),
      recent_orders: orders.slice(0, 10).map((o) => ({
        number: o.id.replace(/^#/, ""),
        status: o.status,
        total_idr: o.total,
        items: o.items,
        placed_minutes_ago: o.minutesAgo,
      })),
    };
  },
};

export const CUSTOMER_TOOLS: readonly McpTool[] = [listCustomers, getCustomer];
