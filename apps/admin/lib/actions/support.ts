"use server";
import { schema } from "@tokophi/db";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { MESSAGE_MAX, SUBJECT_MAX, defaultPriority, isTicketCategory } from "@tokophi/lib/support";
import { requireCapability } from "@/lib/rbac";
import { getSession } from "@/lib/auth";
import { withTenant } from "@/lib/tenant";

// Merchant-side support writes. Gated by RBAC (`support:write`) and executed under the
// `tokophi_app` role via withTenant, so the RLS policies added in migration 0035 enforce
// the tenant boundary at the DB — not a hand-written `where store_id = …`.
// Reads live in lib/data/support.ts (withCurrentTenant).
//
// `allowSuspended`: a suspended (read-only) store must still be able to open a ticket —
// that is usually how it asks us to fix the very billing problem that suspended it.
const SUPPORT = { allowSuspended: true } as const;

export async function createTicket(subject: string, body: string, category: string): Promise<{ ok: boolean; id?: string; error?: string }> {
  const { storeId, userId } = await requireCapability("support:write", SUPPORT);
  const s = subject.trim(), b = body.trim();
  if (!s || !b) return { ok: false, error: "Subjek & pesan wajib diisi." };
  if (!isTicketCategory(category)) return { ok: false, error: "Pilih kategori masalahnya." };
  if (s.length > SUBJECT_MAX) return { ok: false, error: `Subjek maksimal ${SUBJECT_MAX} karakter.` };
  if (b.length > MESSAGE_MAX) return { ok: false, error: `Pesan maksimal ${MESSAGE_MAX} karakter.` };
  const now = new Date();
  const id = await withTenant(storeId, async (db) => {
    const [t] = await db
      .insert(schema.supportTickets)
      // The Seller has read their own first message: `merchantSeenAt` starts now.
      .values({ storeId, subject: s, status: "open", category, priority: defaultPriority(category), openedBy: userId, merchantSeenAt: now })
      .returning({ id: schema.supportTickets.id });
    await db.insert(schema.supportMessages).values({ ticketId: t.id, storeId, sender: "merchant", body: b, authorUserId: userId });
    return t.id;
  });
  revalidatePath("/bantuan");
  return { ok: true, id };
}

export async function replyTicket(ticketId: string, body: string): Promise<{ ok: boolean; error?: string }> {
  const { storeId, userId } = await requireCapability("support:write", SUPPORT);
  const b = body.trim();
  if (!b) return { ok: false, error: "Pesan kosong." };
  if (b.length > MESSAGE_MAX) return { ok: false, error: `Pesan maksimal ${MESSAGE_MAX} karakter.` };
  const ok = await withTenant(storeId, async (db) => {
    // RLS scopes this select to the session's store → a foreign ticket id yields no row.
    const [t] = await db.select({ id: schema.supportTickets.id }).from(schema.supportTickets).where(eq(schema.supportTickets.id, ticketId)).limit(1);
    if (!t) return false;
    const now = new Date();
    await db.insert(schema.supportMessages).values({ ticketId, storeId, sender: "merchant", body: b, authorUserId: userId });
    // A Seller writing on a closed ticket reopens it: the conversation is live again.
    await db
      .update(schema.supportTickets)
      .set({ status: "open", closedAt: null, lastMessageAt: now, merchantSeenAt: now })
      .where(eq(schema.supportTickets.id, ticketId));
    return true;
  });
  if (!ok) return { ok: false, error: "Tiket tidak ditemukan." };
  revalidatePath("/bantuan"); revalidatePath(`/bantuan/${ticketId}`);
  return { ok: true };
}

// `replyTicket` directly above has always proved the ticket exists and returned "Tiket tidak
// ditemukan."; this one wrote blind and always said `ok`. RLS scopes the UPDATE to the session's
// store, so a foreign or deleted id matches zero rows with no error — and the screen toasted
// "Tiket ditutup." over it. `.returning()` rather than a separate SELECT: one statement, and it
// reports what was actually written.
export async function closeTicket(ticketId: string): Promise<{ ok: boolean; error?: string }> {
  const { storeId } = await requireCapability("support:write", SUPPORT);
  const rows = await withTenant(storeId, (db) =>
    db
      .update(schema.supportTickets)
      .set({ status: "closed", closedAt: new Date() })
      .where(eq(schema.supportTickets.id, ticketId))
      .returning({ id: schema.supportTickets.id }),
  );
  if (!rows.length) return { ok: false, error: "Tiket tidak ditemukan." };
  revalidatePath("/bantuan"); revalidatePath(`/bantuan/${ticketId}`);
  return { ok: true };
}

/** The Seller opened the thread: their side is read up to now. It changes nothing but the unread flag.
 *  ⚠️ An operator looking in under impersonation is NOT the Seller reading it — stamping would hide a
 *  reply the merchant never saw (and log an audit line per page view). It returns before the gate. */
export async function markTicketSeen(ticketId: string): Promise<{ ok: boolean }> {
  const session = await getSession();
  if (!session || session.imp) return { ok: false };
  const { storeId } = await requireCapability("support:write", SUPPORT);
  const rows = await withTenant(storeId, (db) =>
    db.update(schema.supportTickets).set({ merchantSeenAt: new Date() }).where(eq(schema.supportTickets.id, ticketId)).returning({ id: schema.supportTickets.id }),
  );
  if (rows.length) revalidatePath("/bantuan");
  return { ok: rows.length > 0 };
}
