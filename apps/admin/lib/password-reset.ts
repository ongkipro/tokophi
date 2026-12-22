import "server-only";
// "Lupa kata sandi?" for Seller accounts (SELLER-PW-RESET, 0145) — the Seller half of the affiliate flow (0136).
//
// A link is an opaque 256-bit token; only its sha256 is stored, under its own domain separator, so an
// affiliate token can never be presented here or the other way round.
//
// ⚠️ OWNER CONNECTION, DELIBERATELY: like `findLoginRow`, this runs before any tenant exists.
//
// What a reset does NOT do: it never signs anyone in and never touches 2FA. Whoever holds the mailbox still
// needs the second factor on an account that has one.
import { createHash, randomBytes } from "node:crypto";
import { schema, type db as Database } from "@tokophi/db";
import { renderMail, type MailMessage } from "@tokophi/lib/mail";
import { hashPassword } from "@tokophi/lib/password";
import { and, eq, gt, isNotNull, isNull, or, sql } from "drizzle-orm";
import { parseIssuer } from "@/lib/mcp/config";

export type Db = typeof Database;

export const RESET_TTL_MIN = 30;
export const PASSWORD_MIN = 8;
export const LINK_DEAD = "Link ini sudah tidak berlaku. Minta link baru.";

const R = schema.userPasswordResets;
const U = schema.users;

/** This app's public origin from configuration, never from the Host header (which a caller can influence). */
export const resetOrigin = (env: Record<string, string | undefined> = process.env): string | null => parseIssuer(env.ADMIN_URL);

export function hashResetToken(token: unknown): string | null {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return createHash("sha256").update(`seller-reset:${token}`).digest("hex");
}

export type Minted = { email: string; name: string | null } & ({ kind: "link"; token: string } | { kind: "google" });

/**
 * Mint a link for this address, or null when no account has it. The caller must not reveal which happened.
 * An account without a password signs in with Google; it gets an email saying so, not a second way in.
 */
export async function mintReset(db: Db, emailRaw: string): Promise<Minted | null> {
  return db.transaction(async (tx) => {
    // The row lock serialises two requests for one account, so at most one link is live.
    const [u] = await tx
      .select({ id: U.id, email: U.email, name: U.name, hash: U.passwordHash })
      .from(U)
      .where(eq(U.email, emailRaw.toLowerCase().trim()))
      .limit(1)
      .for("update");
    if (!u) return null;
    if (!u.hash) return { kind: "google", email: u.email, name: u.name };
    await tx.update(R).set({ usedAt: sql`now()` }).where(and(eq(R.userId, u.id), isNull(R.usedAt)));
    const token = randomBytes(32).toString("base64url");
    await tx.insert(R).values({ userId: u.id, tokenHash: hashResetToken(token)!, expiresAt: sql`now() + make_interval(mins => ${RESET_TTL_MIN})` });
    return { kind: "link", token, email: u.email, name: u.name };
  });
}

const live = (hash: string) => and(eq(R.tokenHash, hash), isNull(R.usedAt), gt(R.expiresAt, sql`now()`));

/** May this link still be used? Lets the page say "tidak berlaku" before anybody types a password. */
export async function resetTokenLive(db: Db, token: unknown): Promise<boolean> {
  const hash = hashResetToken(token);
  if (!hash) return false;
  const [row] = await db
    .select({ id: R.id })
    .from(R)
    .innerJoin(U, eq(U.id, R.userId))
    .where(and(live(hash), or(isNull(U.passwordChangedAt), gt(R.createdAt, U.passwordChangedAt))))
    .limit(1);
  return Boolean(row);
}

export type ResetResult = { ok: true; userId: string; email: string } | { ok: false; field: "next" | "link"; error: string };

class Rollback extends Error {}

/**
 * Spend a link: one conditional UPDATE claims it, then the password is written, in one transaction. Writing
 * `password_hash` fires `users_stamp_password_changed_at` (0087), which ends every session and AI connection
 * older than this moment. A password changed AFTER the link was issued kills the link.
 */
export async function spendReset(db: Db, token: unknown, next: unknown): Promise<ResetResult> {
  const hash = hashResetToken(token);
  if (!hash) return { ok: false, field: "link", error: LINK_DEAD };
  if (typeof next !== "string" || next.length < PASSWORD_MIN) {
    return { ok: false, field: "next", error: `Kata sandi baru minimal ${PASSWORD_MIN} karakter.` };
  }
  if (next.length > 200) return { ok: false, field: "next", error: "Kata sandi terlalu panjang." };
  try {
    return await db.transaction(async (tx) => {
      // Lock the user FIRST, the order `mintReset` uses; the other way round the two can deadlock.
      const [owner] = await tx.select({ id: U.id }).from(U).where(sql`${U.id} = (select user_id from user_password_resets where token_hash = ${hash})`).for("update");
      const [claimed] = owner ? await tx.update(R).set({ usedAt: sql`now()` }).where(live(hash)).returning({ userId: R.userId }) : [];
      if (!claimed) throw new Rollback();
      const [u] = await tx
        .update(U)
        .set({ passwordHash: hashPassword(next) })
        .where(and(eq(U.id, claimed.userId), isNotNull(U.passwordHash), or(isNull(U.passwordChangedAt), sql`${U.passwordChangedAt} < (select created_at from user_password_resets where token_hash = ${hash})`)))
        .returning({ id: U.id, email: U.email });
      if (!u) throw new Rollback();
      return { ok: true, userId: u.id, email: u.email } as const;
    });
  } catch (e) {
    if (e instanceof Rollback) return { ok: false, field: "link", error: LINK_DEAD };
    throw e;
  }
}

/** The email for a request. Pure, tested directly. The token rides in the FRAGMENT, which no browser sends to a server, so no access log can hold it. */
export function resetMail(m: Minted, origin: string): MailMessage {
  const hello = `Halo ${m.name?.trim() || "Seller"},`;
  const ignore = "Jika Anda tidak meminta ini, abaikan email ini. Akun Anda tidak berubah.";
  if (m.kind === "google") {
    return {
      to: m.email,
      subject: "Cara masuk ke akun Seller TokoΦ Anda",
      ...renderMail({
        paragraphs: [hello, "Kami menerima permintaan reset kata sandi untuk akun ini. Akun Anda masuk lewat Google dan tidak memakai kata sandi TokoΦ. Pilih Masuk dengan Google di halaman masuk.", ignore],
        action: { label: "Buka halaman masuk", url: `${origin}/login` },
      }),
    };
  }
  return {
    to: m.email,
    subject: "Atur ulang kata sandi Seller TokoΦ",
    ...renderMail({
      paragraphs: [
        hello,
        "Kami menerima permintaan untuk mengatur ulang kata sandi akun Seller Anda.",
        `Link di bawah berlaku ${RESET_TTL_MIN} menit dan hanya bisa dipakai sekali. Setelah kata sandi diganti, semua perangkat yang sedang masuk akan dikeluarkan.`,
        ignore,
      ],
      action: { label: "Atur kata sandi baru", url: `${origin}/atur-sandi#t=${m.token}` },
    }),
  };
}
