import "server-only";
import { z } from "zod";
import { ticketDetailRows, ticketRows } from "@/lib/data/support";
import type { McpTool } from "../tool";
import { UNTRUSTED_NOTE, untrusted } from "../redact";

/**
 * Phase-1 support tools (plan §5.1, `support:read`): the store's own Bantuan tickets with TokoΦ. Only messages the
 * Seller can see — `ticketDetailRows` applies `SELLER_VISIBLE` (`internal = false`), so an operator's internal
 * note never reaches a model. Message bodies are free text (and may quote a buyer), so they leave as `untrusted`.
 */
const LIST_MAX = 25;

const listInput = z
  .object({
    status: z.enum(["open", "answered", "closed"]).optional(),
    limit: z.number().int().min(1).max(LIST_MAX).optional().describe(`Max ${LIST_MAX}`),
  })
  .strict();

export const listSupportTickets: McpTool = {
  name: "tokophi_list_support_tickets",
  title: "Tiket bantuan",
  description:
    "This store's support tickets with TokoΦ, most recent activity first: subject, status (open = waiting for " +
    "TokoΦ, answered, closed), category and whether a reply is unread. " +
    UNTRUSTED_NOTE,
  capability: "support:read",
  inputSchema: listInput,
  async run(args, tx) {
    const a = args as z.infer<typeof listInput>;
    const rows = (await ticketRows(tx)).filter((t) => !a.status || t.status === a.status);
    return {
      total: rows.length,
      tickets: rows.slice(0, a.limit ?? 10).map((t) => ({
        id: t.id,
        subject: untrusted("ticket_subject", t.subject),
        status: t.status,
        category: t.category,
        unread_reply: t.unread,
        last_activity_minutes_ago: t.minutesAgo,
      })),
    };
  },
};

const getInput = z.object({ id: z.uuid() }).strict();

export const getSupportTicket: McpTool = {
  name: "tokophi_get_support_ticket",
  title: "Detail tiket bantuan",
  description:
    "One support ticket by id (from tokophi_list_support_tickets) with its visible conversation, oldest first " +
    "(the latest 30 messages; `total_messages` and `truncated` say when earlier ones were left out); sender is " +
    "'merchant' (this store) or 'platform' (TokoΦ). " +
    UNTRUSTED_NOTE,
  capability: "support:read",
  inputSchema: getInput,
  async run(args, tx) {
    const { id } = args as z.infer<typeof getInput>;
    const t = await ticketDetailRows(tx, id);
    if (!t) return { found: false, id };
    return {
      found: true,
      id: t.id,
      subject: untrusted("ticket_subject", t.subject),
      status: t.status,
      category: t.category,
      created_at: t.createdAt.toISOString(),
      closed_at: t.closedAt?.toISOString() ?? null,
      // The last 30 messages: a long thread must not push the result past the 32 KB ceiling. Said, not silent.
      total_messages: t.messages.length,
      truncated: t.messages.length > 30,
      messages: t.messages.slice(-30).map((m) => ({
        sender: m.sender,
        at: m.createdAt.toISOString(),
        body: untrusted("ticket_message", m.body),
      })),
    };
  },
};

export const SUPPORT_TOOLS: readonly McpTool[] = [listSupportTickets, getSupportTicket];
