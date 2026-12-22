// Super Admin → Akun Pembeli: the support desk for TokoΦ buyer accounts (ADR 0016, G-06). The logic takes `db`
// so the real-Postgres suite runs it inside a rolled-back transaction; `lib/actions/buyer-accounts.ts` adds the
// rank gate and nothing else.
//
// Platform-level tables (no store_id, RLS on with no policy) on the OWNER connection. The operator sees who the
// account is, which stores it is linked to and HOW MANY orders it saved, never what was ordered.
//
// 🔴 The audit line names the account by ID, never by email or name: "Tutup akun" erases the person's identity
// from `buyer_accounts`, and an email copied into `platform_activity` would outlive that.
import type { db as DbClient } from "@tokophi/db";
import * as schema from "@tokophi/db/schema";
import { likeContains } from "@tokophi/lib/like";
import { isUuid } from "@tokophi/lib/uuid";
import { and, desc, eq, isNull, sql } from "drizzle-orm";

export type Db = typeof DbClient;

export type BuyerAccountStatus = "active" | "suspended" | "closed";
export const BUYER_STATUSES: readonly BuyerAccountStatus[] = ["active", "suspended", "closed"];

export type BuyerAccountRow = {
  id: string;
  /** Null once the account is closed. */
  email: string | null;
  name: string | null;
  status: BuyerAccountStatus;
  createdAt: Date;
  /** Sessions that would still sign this account in. */
  liveSessions: number;
  savedOrders: number;
  /** Actively linked stores only; an unlinked store is the buyer's business. */
  stores: { id: string; name: string }[];
};

export const BUYER_LIST_LIMIT = 200;
export const SUSPEND_REASON_MIN = 5;

/** Newest first; `q` matches email, name, a linked store's name or slug, or the start of the account id. */
export async function listBuyerAccounts(db: Db, q?: string, status?: BuyerAccountStatus | null): Promise<{ rows: BuyerAccountRow[]; total: number }> {
  const b = schema.buyerAccounts;
  const term = (q ?? "").trim().slice(0, 100);
  const idPrefix = /^[0-9a-f-]{8,36}$/i.test(term) ? sql` or ${b.id}::text like ${`${term.toLowerCase()}%`}` : sql``;
  const where = and(
    term
      ? sql`(${b.email} ilike ${likeContains(term)} or ${b.name} ilike ${likeContains(term)}${idPrefix} or exists (
          select 1 from buyer_store_links l join stores st on st.id = l.store_id
          where l.buyer_id = "buyer_accounts"."id" and l.status = 'active'
            and (st.name ilike ${likeContains(term)} or st.slug ilike ${likeContains(term)})))`
      : undefined,
    status ? eq(b.status, status) : undefined,
  );
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(b).where(where);
  const rows = await db
    .select({
      id: b.id,
      email: b.email,
      name: b.name,
      status: sql<BuyerAccountStatus>`${b.status}`,
      createdAt: b.createdAt,
      // Outer columns BY NAME inside the subqueries: an interpolated column would be captured by the inner scope.
      // 30 days = SESSION_MAX_AGE_SEC in apps/account/src/data/account.ts.
      liveSessions: sql<number>`(select count(*)::int from buyer_sessions s
        where s.buyer_id = "buyer_accounts"."id" and s.revoked_at is null and s.created_at > now() - interval '30 days')`,
      savedOrders: sql<number>`(select count(*)::int from buyer_order_claims c where c.buyer_id = "buyer_accounts"."id")`,
      stores: sql<BuyerAccountRow["stores"]>`coalesce((select json_agg(json_build_object('id', st.id, 'name', st.name) order by st.name)
        from buyer_store_links l join stores st on st.id = l.store_id
        where l.buyer_id = "buyer_accounts"."id" and l.status = 'active'), '[]'::json)`,
    })
    .from(b)
    .where(where)
    .orderBy(desc(b.createdAt), desc(b.id))
    .limit(BUYER_LIST_LIMIT);
  return { rows, total };
}

export type SuspendResult = { ok: true; suspended: boolean; revokedSessions: number } | { ok: false; error: string };

const REFUSED: Record<string, string> = {
  active: "Akun ini sudah aktif.",
  suspended: "Akun ini sudah dinonaktifkan.",
  closed: "Akun ini sudah ditutup pemiliknya dan tidak bisa diubah.",
};

/**
 * Suspend = the buyer cannot sign in (`upsertAccountBySub` / `loadSession` in apps/account refuse any status but
 * `active`) and every live session is revoked now. Restore = `active` again; sessions stay revoked. Saved orders
 * and store links are kept either way. One conditional UPDATE decides, so a stale tab or a racing closure changes
 * nothing and is told so.
 */
export async function setBuyerSuspended(db: Db, accountId: string, suspended: boolean, reason: unknown, operatorEmail: string): Promise<SuspendResult> {
  if (!isUuid(accountId)) return { ok: false, error: "Akun pembeli tidak ditemukan." };
  const why = typeof reason === "string" ? reason.replace(/\s+/g, " ").trim().slice(0, 300) : "";
  if (suspended && why.length < SUSPEND_REASON_MIN) return { ok: false, error: `Tulis alasannya, minimal ${SUSPEND_REASON_MIN} karakter.` };
  return db.transaction(async (tx) => {
    const b = schema.buyerAccounts;
    const [row] = await tx
      .update(b)
      .set({ status: suspended ? "suspended" : "active" })
      .where(and(eq(b.id, accountId), eq(b.status, suspended ? "active" : "suspended")))
      .returning({ id: b.id });
    if (!row) {
      const [now] = await tx.select({ status: b.status }).from(b).where(eq(b.id, accountId)).limit(1);
      return { ok: false, error: now ? (REFUSED[now.status] ?? "Status akun ini tidak bisa diubah.") : "Akun pembeli tidak ditemukan." } as const;
    }
    const s = schema.buyerSessions;
    const revoked = suspended
      ? await tx.update(s).set({ revokedAt: sql`now()` }).where(and(eq(s.buyerId, row.id), isNull(s.revokedAt))).returning({ id: s.id })
      : [];
    const label = `Akun pembeli ${row.id.slice(0, 8)}`;
    await tx.insert(schema.platformActivity).values({
      kind: "admin",
      text: suspended ? `${label} dinonaktifkan oleh ${operatorEmail}. Alasan: ${why}. ${revoked.length} sesi dicabut` : `${label} diaktifkan lagi oleh ${operatorEmail}`,
    });
    return { ok: true, suspended, revokedSessions: revoked.length } as const;
  });
}
