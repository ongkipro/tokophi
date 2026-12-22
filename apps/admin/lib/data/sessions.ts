import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@tokophi/db";
import { dateTimeShort, timeAgo } from "@tokophi/lib/format";
import { sessionHoldsSecondFactor } from "@tokophi/lib/second-factor";
import { sessionOutlivesPassword } from "@tokophi/lib/session-revocation";
import { parseDevice } from "@tokophi/lib/user-agent";
import { getSession } from "@/lib/auth";

export type SessionRow = {
  id: string;
  current: boolean;
  active: boolean;
  mobile: boolean;
  /** "Chrome · Windows" */
  device: string;
  /** "Indonesia · 203.0.113.7", or null when neither is known. */
  place: string | null;
  method: string;
  signedInAt: string;
  lastSeen: string;
};

const METHOD: Record<string, string> = { password: "Kata sandi", google: "Google", signup: "Daftar akun" };
const regions = new Intl.DisplayNames(["id"], { type: "region" });
export const HISTORY_LIMIT = 50;

/** The caller's own sign-ins, newest first. Null = signed out or impersonated: an operator never sees a merchant's devices. */
export async function getMySessions(): Promise<SessionRow[] | null> {
  const me = await getSession();
  if (!me || me.imp) return null;
  const T = schema.userSessions;
  const rows = await db
    .select({ s: T, passwordChangedAt: schema.users.passwordChangedAt, totpEnabled: schema.users.totpEnabled })
    .from(T)
    .innerJoin(schema.users, eq(schema.users.id, T.userId))
    .where(eq(T.userId, me.userId))
    // Possibly connected rows first: a long history must never push a live device off the list.
    .orderBy(desc(sql`${T.revokedAt} is null and ${T.expiresAt} > now()`), desc(T.createdAt))
    .limit(HISTORY_LIMIT);
  const now = Date.now();
  rows.sort((a, b) => b.s.createdAt.getTime() - a.s.createdAt.getTime());
  return rows.map(({ s, passwordChangedAt, totpEnabled }) => {
    const d = parseDevice(s.userAgent);
    return {
      id: s.id,
      current: s.id === me.sid,
      // The same rules as `getSession`, so the list never calls a dead session connected.
      active:
        !s.revokedAt &&
        s.expiresAt.getTime() > now &&
        sessionOutlivesPassword(Math.floor(s.issuedAt.getTime() / 1000), passwordChangedAt) &&
        sessionHoldsSecondFactor(s, totpEnabled),
      mobile: d.mobile,
      device: `${d.browser} · ${d.os}`,
      place: [s.country && regions.of(s.country), s.ip].filter(Boolean).join(" · ") || null,
      method: METHOD[s.method] ?? s.method,
      signedInAt: dateTimeShort(s.createdAt.getTime()),
      lastSeen: timeAgo((now - s.lastSeenAt.getTime()) / 60_000),
    };
  });
}
