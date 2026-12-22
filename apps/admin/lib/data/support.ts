import "server-only";
import { schema } from "@tokophi/db";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { withCurrentTenant, type Tx } from "@/lib/tenant";

// Merchant-side support reads. RLS (migration 0035) isolates support_tickets /
// support_messages by store_id under the `tokophi_app` role — withCurrentTenant sets
// the GUC + drops the role, so the DB (not a hand-written `where`) is the boundary.
//
// 🔴 INTERNAL NOTES (0142) ARE THE PLATFORM'S AND NEVER REACH A SELLER. RLS cannot hide them — a note
// carries the ticket's own store_id — so every read below filters `internal = false` itself: the
// thread, the unread flag, the reply timestamp and the notification count. `SELLER_VISIBLE` is the
// one spelling of it; `support-internal.test.ts` proves a note is absent from all of them.
//
// `minutesAgo` is resolved HERE, on the server, and shipped as a plain number — same contract as
// orders/activity. The client must never derive it from `Date.now()` during render: the SSR pass
// and the hydration pass would land on different sides of a minute boundary and React would blow
// up the tree (the determinism rule in CLAUDE.md).
export const SELLER_VISIBLE = eq(schema.supportMessages.internal, false);

/**
 * A non-internal platform reply the Seller has not opened yet. Correlated on `support_tickets`.
 * ⚠️ The outer columns are spelled out as `support_tickets.…` on purpose: on a single-table select
 * Drizzle renders `${schema.supportTickets.id}` as a bare `"id"`, which inside this subquery binds to
 * `m.id` — the flag was silently false for every ticket (caught by `support-internal.test.ts`).
 */
const SELLER_UNREAD = sql<boolean>`exists (
  select 1 from support_messages m
   where m.ticket_id = support_tickets.id
     and m.sender = 'platform' and m.internal = false
     and m.created_at > coalesce(support_tickets.merchant_seen_at, '-infinity'::timestamptz)
)`;

export type TicketRow = {
  id: string;
  subject: string;
  status: string;
  category: string;
  unread: boolean;
  lastMessageAt: Date;
  createdAt: Date;
  minutesAgo: number;
};
export type TicketMessage = { id: string; sender: string; body: string; createdAt: Date };
export type TicketDetail = {
  id: string;
  subject: string;
  status: string;
  category: string;
  createdAt: Date;
  /** First platform reply the Seller can see (null = not answered yet) — the timeline's middle step. */
  firstReplyAt: Date | null;
  closedAt: Date | null;
  messages: TicketMessage[];
};

export async function getMyTickets(): Promise<TicketRow[]> {
  return withCurrentTenant(ticketRows);
}

export async function ticketRows(db: Tx): Promise<TicketRow[]> {
  const rows = await db
    .select({
      id: schema.supportTickets.id,
      subject: schema.supportTickets.subject,
      status: schema.supportTickets.status,
      category: schema.supportTickets.category,
      unread: SELLER_UNREAD,
      lastMessageAt: schema.supportTickets.lastMessageAt,
      createdAt: schema.supportTickets.createdAt,
    })
    .from(schema.supportTickets)
    .orderBy(desc(schema.supportTickets.lastMessageAt));

  // Real wall-clock (not the seeded TODAY anchor): tickets are created live by the merchant.
  const now = Date.now();
  return rows.map((r) => ({
    ...r,
    unread: Boolean(r.unread),
    minutesAgo: Math.max(0, Math.round((now - r.lastMessageAt.getTime()) / 60_000)),
  }));
}

export async function getTicket(id: string): Promise<TicketDetail | null> {
  return withCurrentTenant((db) => ticketDetailRows(db, id));
}

export async function ticketDetailRows(db: Tx, id: string): Promise<TicketDetail | null> {
  const [t] = await db
    .select({
      id: schema.supportTickets.id,
      subject: schema.supportTickets.subject,
      status: schema.supportTickets.status,
      category: schema.supportTickets.category,
      createdAt: schema.supportTickets.createdAt,
      closedAt: schema.supportTickets.closedAt,
    })
    .from(schema.supportTickets)
    .where(eq(schema.supportTickets.id, id))
    .limit(1);
  if (!t) return null;
  const messages = await db
    .select({
      id: schema.supportMessages.id,
      sender: schema.supportMessages.sender,
      body: schema.supportMessages.body,
      createdAt: schema.supportMessages.createdAt,
    })
    .from(schema.supportMessages)
    .where(and(eq(schema.supportMessages.ticketId, id), SELLER_VISIBLE))
    .orderBy(asc(schema.supportMessages.createdAt));
  const firstReplyAt = messages.find((m) => m.sender === "platform")?.createdAt ?? null;
  return { ...t, firstReplyAt, messages };
}

/** Tickets with a platform reply the Seller has not read — the notification bell's count. */
export async function unreadTicketCount(db: Tx): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.supportTickets)
    .where(SELLER_UNREAD);
  return Number(row?.n ?? 0);
}
