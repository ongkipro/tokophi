"use server";
import { db, schema } from "@tokophi/db";
import { createSubscriptionInvoice } from "@tokophi/db/subscription-invoice";
import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { platformGate } from "./platform-auth";
import { markPayoutPaidInTxn, type PayoutConflict } from "./payout-transition";
import { processRefundInTxn, markRefundPaidInTxn, rejectRefundInTxn, type RefundConflict } from "./refund-transition";
import { GRANT_TTL_SECONDS, grantExpiresAt, grantTokenHash, mintGrantToken } from "@tokophi/lib/impersonation";
import { tempPassword, hashPassword } from "@tokophi/lib/password";
import { kaTestConnection, kaServices } from "@tokophi/lib/kiriminaja";
import { isInstantService } from "@tokophi/lib/couriers";
import { alTestConnection, alProbeChannels, compareChannelFees, type FeeComparisonRow } from "@tokophi/lib/autolaris";
import { BILLING, addMonths, computeBilling, type BillingStatus } from "@tokophi/lib/billing";

import { NAME_MAX, STORE_NAME_MIN, isReservedSlug, slugify } from "@tokophi/lib/store-slug";
import { uniqueViolationConstraint } from "@tokophi/lib/pg-errors";
import { buildCompInvoice } from "./comp-invoice";
import { isProviderEnv, type ProviderEnv } from "@tokophi/lib/provider-config";
import {
  loadProviderRows,
  markAutolarisTested,
  markKiriminajaTested,
  writeAutolarisKey,
  writeKiriminajaActiveEnv,
  writeKiriminajaKey,
  writeKiriminajaOrderPrefix,
  writeActiveShippingProvider,
  writeMengantarPartner,
  writeMengantarProductionOrigin,
} from "@tokophi/db/provider-config";
import { partnerListSellers } from "@tokophi/lib/mengantar-partner";
import { isUuid } from "@tokophi/lib/uuid";
import { enqueueMengantarConnect, kickMengantarConnect, mengantarAccountStatus, NOT_ON_MENGANTAR_MSG, rotateStoreMengantarKey, storeShippingProvider } from "@tokophi/db/mengantar-account";
import {
  createSignupCodeWith,
  setSignupCodeActiveWith,
  setStoreShippingProviderWith,
  SHIPPING_PROVIDER_MIN_RANK,
  type SignupCodeDeps,
  type StoreProviderDeps,
} from "./store-shipping-provider";
import { saveMengantarPartnerWith, saveMengantarProductionOriginWith, switchShippingProviderWith, type MengantarDeps } from "./mengantar-credentials";
import { planChannelSync } from "./payment-channel-sync";
import { reconcileUnknownBookingWith, type ReconcileInput } from "./mengantar-ops";
import { saveCredentials, saveOrderPrefix, switchKiriminajaEnv, testStoredKey, type CredentialDeps, type ProviderId } from "./provider-credentials";
// Audit helpers — every operator line NAMES the operator (UI-REVIEW-1116 O-02). `who` is REQUIRED, so
// a new call site that forgets it is a type error, not an anonymous line: 25 of 34 writes used to say
// "oleh platform" (or nothing) while the login page promises a trail. `withOperator` appends
// " · oleh <email>" unless the sentence already names that operator, so the 9 lines that were already
// written well ("… oleh ${admin.email} …") read exactly as before. Pinned by `audit-operator.test.ts`.
type Operator = { email: string };
function withOperator(who: Operator, text: string): string {
  return text.includes(who.email) ? text : `${text} · oleh ${who.email}`;
}
// Record an operator action against a specific store (shown on the store detail)…
async function logStore(who: Operator, storeId: string, text: string): Promise<void> {
  await db.insert(schema.platformActivity).values({ kind: "admin", text: withOperator(who, text), storeId });
}
// …and for platform-wide operator actions that belong to no single store (e.g. payout policy).
async function logPlatform(who: Operator, text: string): Promise<void> {
  await db.insert(schema.platformActivity).values({ kind: "admin", text: withOperator(who, text) });
}
// The injected-deps modules (`provider-credentials`, `mengantar-credentials`, `store-shipping-provider`,
// `mengantar-ops`) take the operator's email as an ARGUMENT and write it into every sentence
// themselves — their tests pin that wording. They get these text-only writers; `audit-operator.test.ts`
// checks each of their `deps.log(` sentences names the operator.
const logPlatformNamed = (text: string) => db.insert(schema.platformActivity).values({ kind: "admin", text }).then(() => undefined);
const logStoreNamed = (storeId: string, text: string) =>
  db.insert(schema.platformActivity).values({ kind: "admin", text, storeId }).then(() => undefined);
// Every super-admin mutation is gated by `requirePlatformAdmin()` (the security boundary):
// impersonation + store lifecycle + provisioning + settings all require a platform-admin session.
//
// `tempPassword` / `hashPassword` live in `@tokophi/lib/password` — pure, testable, and the ONLY way
// a password is minted here. There is deliberately no password constant in this file. The mint is
// SHARED with `apps/admin` on purpose: it used to be copied, and the two copies had already drifted
// to different strengths (24 bits here, 32 there), with the weaker one on the store-owner path.

// `slugify` is `@tokophi/lib/store-slug` now. The private copy here did NOT normalise NFKD while
// the self-serve twin in `apps/admin/lib/provision.ts` did, so the two doors onto this product
// disagreed about a shop's permanent public address: measured, "Café Senja" → `caf-senja` here and
// `cafe-senja` there. Same reason the password mint was converged — a copy is how the weaker half
// survives a fix.

// Impersonate a store's owner: mint a ONE-TIME exchange and hand back the admin URL for the client
// to open. The admin's `/impersonate` spends the handle and sets the session cookie on ITS domain
// (cross-subdomain cookies are not shared, so we cannot set one from here).
//
// Impersonation is the single most invasive thing an operator can do: it opens a merchant's shop as
// them. It requires OWNER, and it is AUDITED — it previously required only "logged in" and left NO
// trace at all, so nobody could answer "who went into my store?".
//
// 🔴 WHAT CHANGED IN TASK 4.11 / SEC-10, AND WHY THE OLD SHAPE COULD NOT BE PATCHED. This used to
// mint a session-shaped JWT and put it in the query string. Signed, audience-pinned, two minutes to
// live — and REUSABLE for all 120 of those seconds by anyone holding the string, because a JWT is
// verified, never spent. A URL is the worst carrier there is for a bearer credential: browser
// history, the next request's `Referer`, a reverse-proxy access log, a screen share, a pasted ticket.
// The handle below is 256 opaque bits that mean nothing on their own; the FACTS live in a row only
// these two server processes can read, and the row is spent by one atomic UPDATE at the other end.
//
// ⚠️ THE ROW IS A PERMISSION TO EXCHANGE, NOT A CACHED FACT. Membership, the merchant's role, this
// operator's existence and this operator's rank are ALL re-read at consume time — the same rule the
// control plane already applies to its own cookie ("rank comes from `platform_admins`, on every
// request"), extended across the two-minute gap between minting a link and clicking it.
export async function impersonateStore(storeId: string): Promise<{ ok: boolean; adminUrl?: string; error?: string }> {
  const gate = await platformGate("owner");
  if (!gate.ok) return gate;
  const admin = gate.admin;
  const [owner] = await db
    .select({
      userId: schema.users.id,
      email: schema.users.email,
      name: schema.users.name,
      storeId: schema.storeUsers.storeId,
      role: schema.storeUsers.role,
      slug: schema.stores.slug,
    })
    .from(schema.storeUsers)
    .innerJoin(schema.users, eq(schema.users.id, schema.storeUsers.userId))
    .innerJoin(schema.stores, eq(schema.stores.id, schema.storeUsers.storeId))
    .where(and(eq(schema.storeUsers.storeId, storeId), eq(schema.storeUsers.role, "owner")))
    .limit(1);

  if (!owner) return { ok: false, error: "Toko tidak punya pemilik (owner) untuk dibukakan panelnya." };

  // The plaintext handle exists HERE and in the URL below, and nowhere else — the row stores only
  // its sha256. Nothing logs it, and nothing can look it up afterwards.
  const token = mintGrantToken();
  await db.insert(schema.impersonationGrants).values({
    tokenHash: grantTokenHash(token),
    storeId: owner.storeId,
    userId: owner.userId,
    operatorId: admin.adminId,
    operatorEmail: admin.email,
    // The rank AT MINT TIME. The consume path refuses when the live row no longer matches, so a
    // demotion inside the exchange window kills the handle — without copying the rank ladder
    // (`platform-rank.ts`) into `apps/admin`, where a second copy is how the weaker half survives.
    operatorRole: admin.role,
    expiresAt: grantExpiresAt(),
  });
  // read at runtime (module-scope reads get baked at build time when the env is unset)
  const adminBase = process.env.ADMIN_URL ?? "http://localhost:3000";
  // ONE parameter. The slug used to ride along in the URL and no longer does: the grant row already
  // knows which store this is, and a destination taken from the query string is a redirect a caller
  // gets to choose.
  const url = `${adminBase}/impersonate?grant=${encodeURIComponent(token)}`;
  // Report what you WROTE: this created a link, it did not open anyone's panel. The other half of
  // the sentence — that somebody actually walked in — is logged by the consume path, or never.
  await logStore(gate.admin, storeId, `Tautan impersonate dibuat oleh ${admin.email} (sekali pakai, berlaku ${GRANT_TTL_SECONDS} detik)`);
  return { ok: true, adminUrl: url };
}

// ============================================================================
// Operator suspension — the platform locking a merchant's panel, deliberately
// ============================================================================
//
// 🔴 THE BUTTON DID NOTHING FOR MONTHS, AND SAID IT HAD WORKED. `setStoreStatus` wrote
// `stores.status` and an audit row reading "Toko ditangguhkan oleh platform". But whether a merchant
// is locked out is decided by `computeBilling()` (`@tokophi/lib/billing`), which read `comped`,
// `currentPeriodEnd` and `trialEndsAt` and **never `stores.status`** — so the suspended merchant
// kept a fully writable panel (measured: "Tambah Produk" present, a real save persisted), and the
// nightly billing cron rewrote the column back within 24 hours. Three separate lies: the toast, the
// audit entry, and the badge.
//
// The fix is a SEPARATE FACT, not a better write to the same column: `stores.suspended_at`, which
// `computeBilling` reads. Billing keeps running underneath. That is the point — the two must coexist:
//   · a store suspended for ABUSE that then pays its invoice must stay suspended;
//   · a store suspended for NON-PAYMENT must reactivate the moment it pays, without an operator;
//   · a VIP (comped) store must still be lockable — VIP bypasses billing, it is not an abuse shield.
//
// ⚠️ AND THE AUDIT ENTRY REPORTS AN OUTCOME, NOT AN INTENT. Both actions below re-read the row they
// just wrote (`.returning()`), recompute the effective state from it, and log THAT. The rule is
// already in AGENTS.md from `markLabelsPrinted`: report what you WROTE, never what you were asked to
// write. A store id that matches nothing updates zero rows, and now says so instead of logging a
// suspension that never happened.

// The billing columns `computeBilling` needs — one list, so a `returning()` cannot drift from the
// selects in the read layer.
const BILLING_COLS = {
  trialEndsAt: schema.stores.trialEndsAt,
  currentPeriodEnd: schema.stores.currentPeriodEnd,
  firstInvoicePaid: schema.stores.firstInvoicePaid,
  comped: schema.stores.comped,
  suspendedAt: schema.stores.suspendedAt,
  suspendedReason: schema.stores.suspendedReason,
} as const;

const EFFECTIVE_LABEL: Record<BillingStatus, string> = {
  active: "aktif",
  trial: "uji coba",
  past_due: "menunggak",
  suspended: "ditangguhkan",
};

// Re-read a store's billing columns and write `stores.status` from what is ACTUALLY there.
//
// `stores.status` is a denormalized cache (the nightly cron's job 1). Every action here used to set
// it optimistically — `status: "active"` beside a comp, a VIP toggle or a trial extension — which is
// how it came to disagree with the truth: "Gratiskan 1 bulan" on an operator-suspended store would
// stamp `active` on a panel that is still locked. Deriving it from the row we just wrote costs one
// SELECT and removes the whole class.
async function syncStoredStatus(storeId: string, tx: typeof db = db) {
  const [row] = await tx.select(BILLING_COLS).from(schema.stores).where(eq(schema.stores.id, storeId)).limit(1);
  if (!row) return null;
  const state = computeBilling(row);
  await tx.update(schema.stores).set({ status: state.status }).where(eq(schema.stores.id, storeId));
  return state;
}

// Write the operator's suspension, then read back what the store ACTUALLY is now — in one
// transaction, so the column and the truth cannot disagree even for a moment, and so the audit line
// below is written from the re-read rather than from what we intended.
async function writeSuspension(storeId: string, suspendedAt: Date | null, reason: string | null) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(schema.stores)
      .set({ suspendedAt, suspendedReason: suspendedAt ? reason : null })
      .where(eq(schema.stores.id, storeId))
      .returning({ ...BILLING_COLS, name: schema.stores.name });
    if (!row) return null; // no such store — nothing was written, so nothing gets logged
    const state = computeBilling(row);
    await tx.update(schema.stores).set({ status: state.status }).where(eq(schema.stores.id, storeId));
    return { row, state };
  });
}

function revalidateStore(storeId: string) {
  revalidatePath("/toko");
  revalidatePath(`/toko/${storeId}`);
  revalidatePath("/");
}

export type SuspensionResult = { ok: boolean; error?: string; message?: string; effective?: BillingStatus };

// Lock a merchant's panel. Reads-stay-up: the storefront keeps selling, only the Seller panel's
// writes are refused (`requireCapability` → SuspendedError).
export async function suspendStore(storeId: string, reason: string): Promise<SuspensionResult> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  const admin = gate.admin;
  const why = reason?.trim();
  // A suspension with no stated reason is one nobody can review, appeal or lift with confidence —
  // and the merchant is shown this string, so "because" is not good enough.
  if (!why || why.length < 5) return { ok: false, error: "Tulis alasan penangguhan (minimal 5 karakter) — alasannya ditampilkan ke pemilik toko." };

  const res = await writeSuspension(storeId, new Date(), why);
  if (!res) return { ok: false, error: "Toko tidak ditemukan — tidak ada yang diubah." };

  await logStore(gate.admin, storeId, `Toko DITANGGUHKAN oleh ${admin.email} — alasan: ${why}. Hasil: panel Seller terkunci (tulis ditolak), status efektif "${EFFECTIVE_LABEL[res.state.status]}"; storefront tetap jalan.`);
  revalidateStore(storeId);
  return { ok: true, effective: res.state.status, message: `“${res.row.name}” ditangguhkan — panel Seller terkunci (baca-saja).` };
}

// Lift the operator's suspension. It restores the BILLING-DERIVED state and nothing more — it does
// not grant free time. So a store that was also overdue stays locked, for the other reason, and the
// operator is told so instead of being shown a success message over a panel that is still read-only.
// (Granting time is what "Gratiskan 1 bulan" is for; making the operator decide billing here would
// hide a month of revenue behind a button labelled "Aktifkan".)
export async function liftSuspension(storeId: string): Promise<SuspensionResult> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  const admin = gate.admin;
  const res = await writeSuspension(storeId, null, null);
  if (!res) return { ok: false, error: "Toko tidak ditemukan — tidak ada yang diubah." };
  // A human unlocking a store IS a review, so an operator who reaches for "Aktifkan" on a store that
  // was still in the signup queue must not leave it unstamped: `approved_at` would stay NULL, and the
  // next suspension — for cause — would then tell that merchant they are merely "menunggu
  // persetujuan". `coalesce` so a genuine approval date is never overwritten by a later lift.
  await db
    .update(schema.stores)
    .set({ approvedAt: sql`coalesce(${schema.stores.approvedAt}, now())` })
    .where(eq(schema.stores.id, storeId));

  const st = res.state.status;
  const stillLocked = res.state.readOnly;
  await logStore(gate.admin, 
    storeId,
    stillLocked
      ? `Penangguhan platform DICABUT oleh ${admin.email}. Hasil: toko MASIH terkunci — status efektif "${EFFECTIVE_LABEL[st]}" (langganan belum lunas), bukan aktif.`
      : `Penangguhan platform DICABUT oleh ${admin.email}. Hasil: panel Seller kembali bisa menulis, status efektif "${EFFECTIVE_LABEL[st]}".`,
  );
  revalidateStore(storeId);
  return {
    ok: true,
    effective: st,
    message: stillLocked
      ? `Penangguhan dicabut, tapi “${res.row.name}” masih baca-saja: langganan ${EFFECTIVE_LABEL[st]}. Beri "Gratiskan 1 bulan" atau tunggu pembayaran.`
      : `“${res.row.name}” aktif kembali — panel Seller bisa menulis lagi.`,
  };
}

/**
 * Approve a store that came in through self-serve signup — the review queue's only exit (0090).
 *
 * Separate from `liftSuspension` on purpose, though both clear `suspended_at`. Three reasons:
 *  1. **It stamps `approved_at`**, which is what keeps an approved store OUT of the queue forever
 *     after. A later suspension for cause keeps the stamp, so the queue never re-fills with shops a
 *     human has already looked at.
 *  2. **The audit line is a different sentence.** "Penangguhan DICABUT" describes undoing a penalty;
 *     nobody penalised this store. `platform_activity` is what the operator reads back later to
 *     answer "who let this shop in?", and the two acts must not be indistinguishable there.
 *  3. **It refuses a store that is not in the queue.** Pointing this at a store suspended for abuse
 *     would silently launder that suspension into an approval.
 *
 * `admin` rank, not `owner`: reviewing a signup is day-to-day operator work, the same tier as
 * suspending and lifting. It is not an account handover.
 */
export async function approveStore(storeId: string): Promise<SuspensionResult> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  const admin = gate.admin;

  const [before] = await db
    .select({ approvedAt: schema.stores.approvedAt, suspendedAt: schema.stores.suspendedAt, name: schema.stores.name })
    .from(schema.stores)
    .where(eq(schema.stores.id, storeId))
    .limit(1);
  if (!before) return { ok: false, error: "Toko tidak ditemukan — tidak ada yang diubah." };
  if (before.approvedAt) {
    return { ok: false, error: `“${before.name}” sudah pernah disetujui. Untuk membuka penangguhan, pakai “Aktifkan”.` };
  }

  const res = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(schema.stores)
      .set({ approvedAt: new Date(), suspendedAt: null, suspendedReason: null })
      .where(eq(schema.stores.id, storeId))
      .returning({ ...BILLING_COLS, approvedAt: schema.stores.approvedAt, name: schema.stores.name });
    if (!row) return null;
    // Report what we WROTE, not what we asked for — same rule as `writeSuspension` above.
    const state = computeBilling(row);
    await tx.update(schema.stores).set({ status: state.status }).where(eq(schema.stores.id, storeId));
    return { row, state };
  });
  if (!res) return { ok: false, error: "Toko tidak ditemukan — tidak ada yang diubah." };

  await logStore(gate.admin, storeId, `Pendaftaran DISETUJUI oleh ${admin.email}. Status efektif "${EFFECTIVE_LABEL[res.state.status]}".`);
  revalidateStore(storeId);
  // Mengantar Partner Business API: a signup that a Mengantar code put on Mengantar queued its account and
  // held it for this approval — release it now (background; a provider outage never fails the approval).
  // A KiriminAja store (no code, or a KiriminAja code) is a no-op: the sink refuses it (ADR 0019).
  await kickMengantarConnect(storeId, { source: "operator" });
  return { ok: true, effective: res.state.status, message: `“${res.row.name}” disetujui — panel Seller-nya bisa menulis sekarang.` };
}

// ---- provisioning: onboard a new merchant store (account + owner + store + membership + stats) ----
// No `plan`: there is ONE plan (TokoΦ). The legacy `plan` column keeps its DB default.
//
// 🔴 THE OWNER PASSWORD IS RANDOM AND REVEALED ONCE — it used to be the literal `tokophi123`.
// Every merchant onboarded from here got a `users` row hashed from a string published in this repo,
// so their email address alone was a working OWNER login at app.tokophi.com. The caller
// (`toko-client.tsx`) MUST surface `password`: nothing else can read it back, so an ignored return
// value is a merchant who cannot log in and nobody able to say why.
//
// Timestamps are the REAL CLOCK. `created_at`/`accepted_at` were stamped with the seed's frozen
// ANCHOR (2026-07-02) while `trialEndsAt` came from `Date.now()`, so a store was born ~30 days old
// with a 3-day trial in one INSERT. Same rule as `health.ts` and the discount editor: the seed may be
// anchored, the app never is. The columns default to `now()`, so they are simply not set here (this
// is what `apps/admin/lib/provision.ts`, the self-serve twin of this function, already did).
export type NewStoreInput = { name: string; ownerName: string; email: string; city: string };
export async function createStore(input: NewStoreInput): Promise<{ ok: boolean; storeId?: string; password?: string; error?: string }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  const name = input.name?.trim();
  const email = input.email?.trim().toLowerCase();
  const ownerName = input.ownerName?.trim() || name;
  const city = input.city?.trim() || null;
  if (!name || !email) return { ok: false, error: "Nama toko & email pemilik wajib diisi." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: "Format email tidak valid." };
  if (name.length < STORE_NAME_MIN) return { ok: false, error: `Nama toko minimal ${STORE_NAME_MIN} karakter.` };
  if (name.length > NAME_MAX) return { ok: false, error: `Nama toko maksimal ${NAME_MAX} karakter.` };
  if (ownerName.length > NAME_MAX) return { ok: false, error: `Nama pemilik maksimal ${NAME_MAX} karakter.` };
  const slug = slugify(name);
  if (!slug) return { ok: false, error: "Nama toko tidak valid." };
  // The storefront refuses to RESOLVE these as a store (`app`, `rich`, `www`, …), so writing one
  // here mints a shop that 404s on its own subdomain. The self-serve path skips to `<slug>-2`; an
  // operator typing a name by hand gets told, because they can simply pick another one.
  if (isReservedSlug(slug)) return { ok: false, error: `Nama toko itu dipakai platform (slug "${slug}"). Pilih nama lain.` };

  const [dupEmail] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)).limit(1);
  if (dupEmail) return { ok: false, error: "Email sudah dipakai pengguna lain." };
  const [dupSlug] = await db.select({ id: schema.stores.id }).from(schema.stores).where(eq(schema.stores.slug, slug)).limit(1);
  if (dupSlug) return { ok: false, error: `Nama toko bentrok (slug "${slug}" sudah ada).` };

  const pw = tempPassword();
  // The two `dup*` checks above are unlocked reads followed by a write, so a second operator (or the
  // self-serve path) can take either value in between. `users.email` and `stores.slug` are both
  // UNIQUE, so the data is never wrong — but the throw surfaced as a Next error digest on a form that
  // otherwise answers in sentences. The constraint is the lock; this reports it.
  let storeId: string;
  try {
    storeId = await insertStore();
  } catch (e) {
    const constraint = uniqueViolationConstraint(e);
    if (constraint === "users_email_unique") return { ok: false, error: "Email sudah dipakai pengguna lain." };
    if (constraint !== null) return { ok: false, error: `Nama toko bentrok (slug "${slug}" sudah ada).` };
    throw e;
  }
  await logStore(gate.admin, storeId, `Toko dibuat: ${name} (${slug}), pemilik ${email}`);
  // ADR 0019: a store is born on KiriminAja (owner 2026-11-13, "default pakai KiriminAja") and gets NO
  // Mengantar account here. Putting it on Mengantar is a separate, owner-rank, audited act on the store
  // page ("Penyedia pengiriman"), which queues the account for the owner's consent.
  revalidatePath("/toko");
  revalidatePath("/");
  return { ok: true, storeId, password: pw };

  async function insertStore(): Promise<string> {
    return db.transaction(async (tx) => {
      const [acc] = await tx.insert(schema.accounts).values({ name }).returning();
      const [u] = await tx.insert(schema.users).values({ email, name: ownerName, passwordHash: hashPassword(pw) }).returning();
      // new store → free trial from the real clock (same length as the self-serve signup)
      const trialEndsAt = new Date(Date.now() + BILLING.TRIAL_DAYS * 86_400_000);
      // `catalogIdScheme: "number"` — ADR 0013: a store created now has no catalog anywhere yet, so it
      // starts on the stable id and never pays the one-way re-key. Must match lib/provision.ts.
      // `approvedAt` set here on purpose: an operator typing a merchant in by hand HAS vetted them,
      // so this path stays instant and never enters the signup review queue (0090). The queue is for
      // `apps/admin/lib/provision.ts`, the self-serve door, where nobody has proved anything.
      const [st] = await tx.insert(schema.stores).values({ accountId: acc.id, name, slug, city, status: "trial", trialEndsAt, firstInvoicePaid: false, catalogIdScheme: "number", approvedAt: new Date() }).returning();
      // ⚠️ `acceptedAt` IS CORRECT HERE, and it is the one place it is. This row is the shop's own
      // owner, created together with the shop — there was no invitation to accept, and the account
      // exists because this statement made it. `addStoreUser` (an operator adding SOMEBODY ELSE)
      // must not stamp it: there, the person has not been anywhere near the product yet.
      await tx.insert(schema.storeUsers).values({ storeId: st.id, userId: u.id, role: "owner", acceptedAt: new Date() });
      await tx.insert(schema.locations).values({ storeId: st.id, name: "Gudang Utama", isDefault: true });
      await tx.insert(schema.storeSettings).values({ storeId: st.id });
      await tx
        .insert(schema.storePaymentMethods)
        .values({ storeId: st.id, method: "transfer", enabled: false })
        .onConflictDoNothing();
      await tx.insert(schema.storeStats).values({ storeId: st.id, gmvIdr: 0, ordersCount: 0, productsCount: 0 });
      return st.id;
    });
  }
}

// ---- billing: mark an invoice paid / failed / pending ----
//
// 🔵 THIS IS BOOKKEEPING ONLY. IT DOES NOT MOVE THE STORE'S SUBSCRIPTION, AND THAT IS THE DECISION,
// NOT AN OVERSIGHT (owner ruling, 2026-08-20).
//
// The comment that used to sit here said the opposite — "an operator flipping an invoice to
// `dibayar` by hand EXTENDS a store's paid period without a payment" — and it was simply false.
// There are exactly THREE writers of `stores.current_period_end` in the whole repo
// (`api/public/pay/callback`, `compStore`, `extendTrial`) and this is none of them. So the belief
// was in the code, in the audit trail and on the operator's screen, while the merchant's panel
// stayed read-only. The operator would then press "Gratiskan 1 bulan" to unlock them, which records
// a COMP — a giveaway — for a month the merchant had actually paid for.
//
// The asymmetry is deliberate and follows from the same ruling: walking a paid invoice back to
// `gagal` does NOT claw back a period the callback already granted. Entitlement moves on PAYMENT
// EVENTS, never on a ledger correction — so the screen and the audit line must both say so, rather
// than leaving the next reader to infer that money changed hands and a subscription moved with it.
// Granting time is what "Gratiskan 1 bulan" is for; taking it is what a suspension is for.
export async function setInvoiceStatus(number: string, status: "dibayar" | "menunggu" | "gagal"): Promise<{ ok: boolean; error?: string }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  // Report what the UPDATE matched, not what was asked for — same rule as `markLabelsPrinted`. This
  // wrote blind and always answered `ok`, so a number that matches nothing rendered as a successful
  // correction AND wrote an audit line for it.
  const [inv] = await db
    .update(schema.invoices)
    .set({ status })
    .where(eq(schema.invoices.number, number))
    .returning({ storeId: schema.invoices.storeId });
  if (!inv) return { ok: false, error: "Faktur tidak ditemukan." };
  // An unlogged money-adjacent mutation is indistinguishable from an attack, so it must leave a
  // trace — and the trace has to be as honest as the screen: it names this as a bookkeeping change
  // so nobody later reads it as evidence that the store's subscription moved.
  const line = `Status faktur ${number} diubah → ${status} (manual, platform — pembukuan saja, masa aktif toko tidak berubah)`;
  if (inv.storeId) await logStore(gate.admin, inv.storeId, line);
  else await logPlatform(gate.admin, line);
  revalidatePath("/paket");
  revalidatePath("/");
  return { ok: true };
}

// ---- platform settings: persist gateway / courier toggles (were fake-saved before) ----
/**
 * Sync `platform_payment_channels` from `GET /api/h2h/list_payment`, and REPORT how the provider's
 * per-channel fee configuration compares with our own schedule.
 *
 * 🔴 This used to call `alProbeChannels()` when that function looped a hardcoded 16-channel roster
 * and fired ONE REAL `POST /api/h2h/create_payment` per code — sixteen live provider calls per
 * click, each CREATING AN ACTUAL BILL on the platform's AutoLaris account, every one abandoned,
 * to discover something a single GET returns. It also got the answer wrong: measured 2026-09-09,
 * `list_payment` reports OVO as available on this account while the rc-probe had left
 * `platform_payment_channels.OVO` at `active = false`. The probe now creates nothing.
 *
 * ⚠️ ON FAILURE IT WRITES NOTHING. The authoritative set is "what the response listed", so a
 * network blip processed as an empty list would deactivate every channel — i.e. take checkout's
 * payment options offline — and since Sync never switches a channel back ON (payment-channel-sync.ts),
 * the operator would have to restore every one by hand. Bail instead.
 *
 * ⚠️ IT NEVER CHANGES A FEE. `@tokophi/lib/payment-fees` is an owner ruling (FINANCE.md) and drives
 * what SHOPPERS are charged; the provider's `admin`/`tipe_admin` is what AutoLaris nets from the
 * platform. Divergence is surfaced for a human and adjusted by nobody but the owner.
 */
export async function syncPaymentChannels(): Promise<{ ok: boolean; error?: string; comparison?: FeeComparisonRow[]; probedAt?: number }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  const probe = await alProbeChannels();
  if (!probe.ok) return { ok: false, error: probe.error ?? "AutoLaris tidak menjawab." };
  const existing = await db
    .select({
      channel: schema.platformPaymentChannels.channel,
      label: schema.platformPaymentChannels.label,
      enabled: schema.platformPaymentChannels.enabled,
      active: schema.platformPaymentChannels.active,
    })
    .from(schema.platformPaymentChannels);
  // `planChannelSync` decides; this only applies it. Sync records what the PROVIDER can take and never
  // switches a channel ON at checkout — that is the operator's toggle (payment-channel-sync.ts).
  const plan = planChannelSync(existing, probe.channels);
  for (const w of plan.writes) {
    if (w.op === "update") {
      await db.update(schema.platformPaymentChannels).set(w.set).where(eq(schema.platformPaymentChannels.channel, w.channel));
    } else {
      await db
        .insert(schema.platformPaymentChannels)
        .values({ channel: w.channel, label: w.label, kind: w.kind, active: w.active, enabled: w.enabled });
    }
  }
  if (plan.changes.length) await logPlatform(gate.admin, `Sinkron kanal pembayaran oleh ${gate.admin.email}: ${plan.changes.join(", ")}`);
  revalidatePath("/pengaturan");
  return { ok: true, comparison: compareChannelFees(probe.channels), probedAt: Date.now() };
}

// Persist the enable/disable toggles (what's offered at checkout).
export async function savePaymentChannels(updates: { key: string; on: boolean }[]): Promise<{ ok: boolean; error?: string }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  // ⚠️ THIS IS THE ONE PLATFORM-CONFIG WRITE THAT LEFT NO AUDIT LINE (page-map sweep SA-4). It flips
  // `platform_payment_channels.enabled` — the half checkout ENFORCES — while `saveGateways`,
  // `saveCouriers` and `saveCodAllowed` each `logPlatform`, and `saveCouriers`'s own comment records
  // a day of forensics caused by exactly this silence. Log what was WRITTEN (`.returning()`), by
  // label, so "who switched QRIS off?" has an answer on `/log-sistem`.
  const changed: string[] = [];
  for (const u of updates) {
    const rows = await db
      .update(schema.platformPaymentChannels)
      .set({ enabled: u.on })
      .where(eq(schema.platformPaymentChannels.channel, u.key))
      .returning({ label: schema.platformPaymentChannels.label });
    for (const r of rows) changed.push(`${r.label} ${u.on ? "ON" : "OFF"}`);
  }
  if (changed.length) await logPlatform(gate.admin, `Kanal pembayaran diubah oleh ${gate.admin.email}: ${changed.join(", ")}`);
  revalidatePath("/pengaturan");
  return { ok: true };
}

// ⚠️ ONLY THE `cod` BRANCH OF THIS IS ENFORCED. `platform_cod.enabled` is read by `lib/cod.ts`,
// `cod-policy.ts` and the storefront catalog; `platform_payment_gateways.enabled` is read by NOTHING
// on any payment path — checkout gates on `autolarisConfigured()` (env key) ∧
// `platform_payment_channels.enabled`. The column is kept rather than dropped (destructive
// migration) but it is a record, not a switch (owner ruling, 2026-08-20). Its one reader was an
// "Aktif" badge on the settings screen, now removed: a status light wired to nothing is worse than
// no light, because it can read green over a PSP that cannot take a rupiah.
export async function saveGateways(updates: { key: string; on: boolean }[]): Promise<{ ok: boolean; error?: string }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  for (const u of updates) {
    if (u.key === "cod") await db.update(schema.platformCod).set({ enabled: u.on });
    // The provider union was hand-copied and had gone stale: it listed midtrans/xendit/duitku and
    // omitted `autolaris`, the ONLY provider this screen actually renders — so the cast was silencing
    // the type checker over the one value that reaches it. Derived from the enum now.
    else await db.update(schema.platformPaymentGateways).set({ enabled: u.on }).where(eq(schema.platformPaymentGateways.provider, u.key as (typeof schema.gatewayProvider.enumValues)[number]));
  }
  if (updates.length) await logPlatform(gate.admin, `Gateway pembayaran diubah: ${updates.map((u) => `${u.key}=${u.on ? "aktif" : "nonaktif"}`).join(", ")}`);
  revalidatePath("/pengaturan");
  return { ok: true };
}

export async function saveCouriers(updates: { key: string; on: boolean }[]): Promise<{ ok: boolean; error?: string }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  for (const u of updates) await db.update(schema.platformCouriers).set({ enabled: u.on }).where(eq(schema.platformCouriers.courier, u.key));
  // The ONE writer that flips a courier on/off platform-wide — and until 2026-08-12 the only action
  // on this card that never logged. That silence made "is prod's idx/jtcargo/ninja state an operator
  // decision or seed residue?" structurally unanswerable from platform_activity; a day of forensics
  // (xmin bracketing + seed-epoch archaeology) answered what one log line would have. Same shape as
  // saveGateways'/saveCodAllowed's entries.
  if (updates.length) await logPlatform(gate.admin, `Kurir diubah: ${updates.map((u) => `${u.key}=${u.on ? "aktif" : "nonaktif"}`).join(", ")}`);
  revalidatePath("/pengaturan");
  return { ok: true };
}

/**
 * Which SERVICES may carry COD. This is the platform's call, not the merchant's.
 *
 * COD is not SPX-only in the data — KiriminAja reports cod=true on 9 of 9 `regular` services. The
 * asymmetry that actually costs money is RETURNS: a refused COD parcel ships back free on SPX and
 * is billed to the merchant on the others. So the narrowing is a per-service boolean the platform
 * can flip, rather than `if (courier === "spx")` welded into the code — the day another courier
 * offers free returns, this becomes a tick box instead of a deploy.
 *
 * A service KiriminAja does not support COD on can never be switched on: `cod` is the ceiling.
 */
export async function saveCodAllowed(updates: { courier: string; type: string; allowed: boolean }[]): Promise<{ ok: boolean; error?: string }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  const byCourier = new Map<string, Map<string, boolean>>();
  for (const u of updates) {
    const m = byCourier.get(u.courier) ?? new Map<string, boolean>();
    m.set(u.type, u.allowed);
    byCourier.set(u.courier, m);
  }

  const rows = await db.select().from(schema.platformCouriers);
  for (const row of rows) {
    const wanted = byCourier.get(row.courier);
    if (!wanted) continue;
    const services = (Array.isArray(row.services) ? row.services : []) as {
      type: string; name: string; group: string; cod: boolean; codAllowed?: boolean;
    }[];
    const next = services.map((s) =>
      typeof s === "object" && wanted.has(s.type)
        ? { ...s, codAllowed: s.cod && wanted.get(s.type)! } // KiriminAja's flag is the ceiling
        : s,
    );
    await db.update(schema.platformCouriers).set({ services: next }).where(eq(schema.platformCouriers.courier, row.courier));
  }
  // COD risk policy: which services may carry cash on delivery is the lever that decides who eats a
  // refused-parcel return. A change here is a platform risk decision and must be auditable.
  if (updates.length) await logPlatform(gate.admin, `Izin COD per-layanan diubah: ${updates.map((u) => `${u.courier}/${u.type}=${u.allowed ? "boleh" : "tidak"}`).join(", ")}`);
  revalidatePath("/pengaturan");
  return { ok: true };
}

// ---- KiriminAja aggregator: live connectivity test (platform key) ----
export async function testKiriminajaConnection(): Promise<{ ok: boolean; env?: string; provinces?: number; message: string }> {
  // These three report through `message`, not `error` — their callers print one string either way.
  // A refusal that arrives with no `message` renders as an empty red toast, which is the N48 bug
  // again one layer down, so it is translated into the shape THIS caller reads.
  const gate = await platformGate();
  if (!gate.ok) return { ok: false, message: gate.error };
  return kaTestConnection();
}

/**
 * Pull the REAL courier roster from KiriminAja into platform_couriers.
 *
 * The roster used to be a hand-written list (packages/lib/couriers.ts) and had drifted: it named
 * TIKI and Pos Indonesia, which KiriminAja does not return, and gave SPX the services
 * "Standard"/"Hemat" when the live service_types are "1" and "3". Merchants could switch on
 * services that do not exist, and the storefront filter would silently never match them.
 *
 * Now the API is the source of truth. Each service keeps KiriminAja's own `cod` flag plus a
 * platform `codAllowed` decision on top.
 *
 * ⚠️ `codAllowed` for a NEWLY DISCOVERED service defaults to **false**, not to KiriminAja's `cod`
 * flag. It used to default to the flag — which meant that clicking "Sync" (a *catalogue refresh*)
 * silently OPENED COD on every service KiriminAja happens to support. Proven on 2026-07-14: a sync
 * pulled in Jagopack and Sicepat CARGO and both came back COD-enabled, against a platform policy
 * that is deliberately SPX-only, with nobody having decided anything.
 *
 * COD is a MONEY decision, not a capability: KiriminAja reports cod=true on 13 of 20 services, but
 * when a COD buyer refuses the parcel SPX ships it back free while every other courier bills the
 * merchant for the return leg. A permission that costs money must be granted deliberately — so a new
 * service arrives switched OFF and the super-admin ticks the box. `cod` remains the ceiling (a
 * service KiriminAja will not COD can never be ticked).
 *
 * Re-syncing preserves the existing enabled/codAllowed decisions; only the service catalogue is
 * refreshed. A courier that disappears from KiriminAja is disabled, never deleted (stores may
 * still hold orders that reference it).
 */
export async function syncCouriersFromKiriminaja(): Promise<{ ok: boolean; couriers: number; services: number; message: string }> {
  const gate = await platformGate();
  if (!gate.ok) return { ok: false, couriers: 0, services: 0, message: gate.error };

  const r = await kaServices();
  if (!r.ok || !r.services.length) {
    return { ok: false, couriers: 0, services: 0, message: r.error ?? "KiriminAja tidak mengembalikan layanan." };
  }

  const existing = await db.select().from(schema.platformCouriers);
  const prev = new Map(existing.map((e) => [e.courier, e]));

  // group the flat service list by courier
  const byCourier = new Map<string, { type: string; name: string; group: string; cod: boolean; codAllowed: boolean }[]>();
  for (const s of r.services) {
    // INSTANT COURIERS NEVER ENTER THE ROSTER (isInstantService — @tokophi/lib/couriers).
    // Instant delivery is out of scope for launch; the product ships via expedition couriers only.
    // KiriminAja's express endpoint does not return gosend/grab today, so this is a GUARD at the
    // source: if it ever did, the row would never be written and no store could offer it.
    if (isInstantService({ courier: s.courier, group: s.group })) continue;
    const old = (prev.get(s.courier)?.services as { type: string; codAllowed?: boolean }[] | null) ?? [];
    const keptDecision = old.find((o) => typeof o === "object" && o.type === s.serviceType)?.codAllowed;
    const list = byCourier.get(s.courier) ?? [];
    list.push({
      type: s.serviceType,
      name: s.name,
      group: s.group,
      cod: s.cod,
      // Keep the super-admin's previous decision. A service we have never seen before starts CLOSED
      // for COD — a catalogue refresh must not hand out a money-risk permission (see above).
      codAllowed: s.cod && (keptDecision ?? false),
    });
    byCourier.set(s.courier, list);
  }

  for (const [courier, services] of byCourier) {
    const was = prev.get(courier);
    if (was) {
      await db
        .update(schema.platformCouriers)
        .set({ services, enabled: was.enabled })
        .where(eq(schema.platformCouriers.courier, courier));
    } else {
      await db.insert(schema.platformCouriers).values({ courier, services, enabled: true });
    }
  }

  // couriers KiriminAja no longer offers: disable, don't delete (old orders still reference them)
  for (const e of existing) {
    if (!byCourier.has(e.courier) && e.enabled) {
      await db.update(schema.platformCouriers).set({ enabled: false }).where(eq(schema.platformCouriers.courier, e.courier));
    }
  }

  revalidatePath("/pengaturan");
  const stale = existing.filter((e) => !byCourier.has(e.courier)).map((e) => e.courier);
  // O-02: this sync can switch a courier OFF for every store on the platform — that is an operator
  // decision and gets an audit line naming who ran it and what changed.
  const added = [...byCourier.keys()].filter((c) => !prev.has(c));
  await logPlatform(
    gate.admin,
    `Sinkron kurir dari KiriminAja: ${byCourier.size} kurir · ${r.services.length} layanan` +
      (added.length ? ` · baru: ${added.join(", ")}` : "") +
      (stale.length ? ` · DINONAKTIFKAN (tidak lagi ditawarkan): ${stale.join(", ")}` : ""),
  );
  return {
    ok: true,
    couriers: byCourier.size,
    services: r.services.length,
    message:
      `${byCourier.size} kurir · ${r.services.length} layanan disinkronkan dari KiriminAja.` +
      (stale.length ? ` Dinonaktifkan (tidak lagi ditawarkan): ${stale.join(", ")}.` : ""),
  };
}

// ---- AutoLaris payment gateway: live connectivity test ----
export async function testAutolarisConnection(): Promise<{ ok: boolean; message: string }> {
  const gate = await platformGate();
  if (!gate.ok) return { ok: false, message: gate.error };
  return alTestConnection();
}

// ---- Task 8.33: provider credentials + environment, managed here instead of by redeploy ----
//
// The rules (store only after a passed test; switch env only after the TARGET key passed a test)
// live in `provider-credentials.ts` with every side effect injected, so they are tested against a
// stubbed provider. This file supplies the real ones. The plaintext key crosses exactly two
// boundaries — the cipher and the provider's test call — and is never logged, returned or stored
// bare; the audit line carries the operator's e-mail and `maskKey()`'s four-character tail.
const credentialDeps: CredentialDeps = {
  rows: loadProviderRows,
  env: () => ({
    KIRIMINAJA_ENV: process.env.KIRIMINAJA_ENV,
    KIRIMINAJA_API_KEY: process.env.KIRIMINAJA_API_KEY,
    KIRIMINAJA_ORDER_PREFIX: process.env.KIRIMINAJA_ORDER_PREFIX,
    AUTOLARIS_API_KEY: process.env.AUTOLARIS_API_KEY,
    AUTOLARIS_BASE: process.env.AUTOLARIS_BASE,
  }),
  testKiriminaja: kaTestConnection,
  testAutolaris: alTestConnection,
  writeKiriminajaKey,
  markKiriminajaTested,
  writeKiriminajaActiveEnv,
  writeKiriminajaOrderPrefix,
  writeAutolarisKey,
  markAutolarisTested,
  log: logPlatformNamed,
};

const isProviderId = (v: unknown): v is ProviderId => v === "kiriminaja" || v === "autolaris";

/** OWNER only: a stored key outranks the container env on every replica, so this is a platform-wide credential change. */
export async function saveProviderCredentials(provider: string, env: string, key: string): Promise<{ ok: boolean; message: string }> {
  const gate = await platformGate("owner");
  if (!gate.ok) return { ok: false, message: gate.error };
  if (!isProviderId(provider) || !isProviderEnv(env)) return { ok: false, message: "Provider atau lingkungan tidak dikenal." };
  const r = await saveCredentials(credentialDeps, gate.admin.email, provider, env, key);
  if (r.ok) revalidatePath("/pengaturan");
  return r;
}

/** OWNER only: flips which KiriminAja host bookings go to. Tests the TARGET env's key first and refuses on failure. */
export async function setProviderEnv(provider: string, env: string): Promise<{ ok: boolean; message: string }> {
  const gate = await platformGate("owner");
  if (!gate.ok) return { ok: false, message: gate.error };
  if (provider !== "kiriminaja") return { ok: false, message: "Hanya KiriminAja yang punya lingkungan sandbox/production." };
  if (!isProviderEnv(env)) return { ok: false, message: "Lingkungan tidak dikenal." };
  const r = await switchKiriminajaEnv(credentialDeps, gate.admin.email, env);
  if (r.ok) revalidatePath("/pengaturan");
  return r;
}

/** `admin` rank, like the two test buttons above: re-tests the key a slot resolves to and re-stamps `tested_at`. */
/** 0115 — owner only, like the key: the prefix decides which account a booking is filed under. */
export async function saveProviderOrderPrefix(env: string, prefix: string): Promise<{ ok: boolean; message: string }> {
  const gate = await platformGate("owner");
  if (!gate.ok) return { ok: false, message: gate.error };
  if (!isProviderEnv(env)) return { ok: false, message: "Lingkungan tidak dikenal." };
  const r = await saveOrderPrefix(credentialDeps, gate.admin.email, env, prefix);
  if (r.ok) revalidatePath("/pengaturan");
  return r;
}

export async function testProviderKey(provider: string, env: string): Promise<{ ok: boolean; message: string }> {
  const gate = await platformGate();
  if (!gate.ok) return { ok: false, message: gate.error };
  if (!isProviderId(provider) || !isProviderEnv(env)) return { ok: false, message: "Provider atau lingkungan tidak dikenal." };
  const r = await testStoredKey(credentialDeps, provider, env as ProviderEnv);
  if (r.ok) revalidatePath("/pengaturan");
  return r;
}

// ---- Mengantar Partner Business API (0116): partner credential + the shipping-provider switch ----
//
// The rules (partner credential stored only after a read-only probe when the env has a Partner origin;
// switch TO Mengantar only with a credential + origin for the active env; a written reason; the audit
// line reports the re-read outcome) live in `mengantar-credentials.ts` with every side effect injected.
const mengantarDeps: MengantarDeps = {
  rows: loadProviderRows,
  env: () => ({ MENGANTAR_ENV: process.env.MENGANTAR_ENV, MENGANTAR_PARTNER_ID: process.env.MENGANTAR_PARTNER_ID, MENGANTAR_PARTNER_SECRET: process.env.MENGANTAR_PARTNER_SECRET, SHIPPING_PROVIDER: process.env.SHIPPING_PROVIDER }),
  testPartner: async (cfg) => {
    try {
      const r = await partnerListSellers({ size: 1 }, { cfg });
      return r.ok ? { ok: true } : { ok: false, error: `${r.code}: ${r.message}` };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "Partner API tidak bisa dihubungi." };
    }
  },
  writePartner: writeMengantarPartner,
  writeProductionOrigin: writeMengantarProductionOrigin,
  writeActiveProvider: writeActiveShippingProvider,
  log: logPlatformNamed,
};

/** OWNER only: the Mengantar PARTNER credential for one env (owner O1: swappable; row outranks env on every replica). */
export async function saveMengantarPartner(env: string, partnerId: string, secret: string): Promise<{ ok: boolean; message: string }> {
  const gate = await platformGate("owner");
  if (!gate.ok) return { ok: false, message: gate.error };
  const r = await saveMengantarPartnerWith(mengantarDeps, gate.admin.email, env, partnerId, secret);
  if (r.ok) revalidatePath("/pengaturan");
  return r;
}

/** OWNER only (0127): the production Partner API origin. Validated, probed with the stored credential when there is one, audited. */
export async function saveMengantarProductionOrigin(origin: string): Promise<{ ok: boolean; message: string }> {
  const gate = await platformGate("owner");
  if (!gate.ok) return { ok: false, message: gate.error };
  const r = await saveMengantarProductionOriginWith(mengantarDeps, gate.admin.email, origin);
  if (r.ok) revalidatePath("/pengaturan");
  return r;
}

/** OWNER only: which provider quotes and books NEW checkouts of connected stores. Reason required; readiness enforced; outcome audited. */
export async function setShippingProvider(provider: string, reason: string): Promise<{ ok: boolean; message: string }> {
  const gate = await platformGate("owner");
  if (!gate.ok) return { ok: false, message: gate.error };
  const r = await switchShippingProviderWith(mengantarDeps, gate.admin.email, provider, reason);
  if (r.ok) revalidatePath("/pengaturan");
  return r;
}

// ---- Mengantar per-store accounts (oversight + recovery) ----

/** admin: retry a store's Mengantar registration now (queued / failed / email-taken). Never touches a connected account. */
export async function retryStoreMengantar(storeId: string): Promise<{ ok: boolean; message: string }> {
  const gate = await platformGate();
  if (!gate.ok) return { ok: false, message: gate.error };
  if (!isUuid(storeId)) return { ok: false, message: "Toko tidak dikenal." };
  // ADR 0019: only a store set to Mengantar gets an account — move it on its page first.
  if ((await storeShippingProvider(storeId)) !== "mengantar") return { ok: false, message: `${NOT_ON_MENGANTAR_MSG} Ubah penyedia pengiriman toko di halaman tokonya dulu.` };
  const before = await mengantarAccountStatus(storeId);
  if (before.state === "connected") return { ok: false, message: "Akun Mengantar toko ini sudah terhubung." };
  if (before.state === "none") await enqueueMengantarConnect(storeId, { source: "operator" });
  else await kickMengantarConnect(storeId, { source: "operator" });
  await logStore(gate.admin, storeId, `Pendaftaran akun Mengantar toko dijalankan ulang oleh ${gate.admin.email} (status sebelumnya: ${before.state}).`);
  revalidatePath("/pengiriman");
  return { ok: true, message: "Pendaftaran dijalankan ulang di latar belakang. Muat ulang untuk melihat hasilnya." };
}

/** OWNER: rotate a store's Mengantar seller key (regenerate once, old key dies). Audited. */
export async function rotateStoreMengantar(storeId: string): Promise<{ ok: boolean; message: string }> {
  const gate = await platformGate("owner");
  if (!gate.ok) return { ok: false, message: gate.error };
  if (!isUuid(storeId)) return { ok: false, message: "Toko tidak dikenal." };
  const r = await rotateStoreMengantarKey(storeId);
  await logStore(gate.admin, storeId, `Kunci akun Mengantar toko diperbarui oleh ${gate.admin.email}: ${r.state} — ${r.message}`);
  revalidatePath("/pengiriman");
  return { ok: r.state === "connected", message: r.message };
}

// ---- ADR 0019: per-store shipping provider + signup codes ----
// ONE rank for all three (`SHIPPING_PROVIDER_MIN_RANK`, owner today) — lowering it is one line in
// store-shipping-provider.ts, which also moves the `/kode-daftar` route floor.

const storeProviderDeps: StoreProviderDeps = {
  read: async (storeId) => {
    const [r] = await db.select({ name: schema.stores.name, provider: schema.stores.shippingProvider }).from(schema.stores).where(eq(schema.stores.id, storeId)).limit(1);
    return r ?? null;
  },
  write: async (storeId, provider) => {
    const [r] = await db.update(schema.stores).set({ shippingProvider: provider }).where(eq(schema.stores.id, storeId)).returning({ provider: schema.stores.shippingProvider });
    return r?.provider ?? null;
  },
  accountState: async (storeId) => (await mengantarAccountStatus(storeId)).state,
  queueAccount: (storeId) => enqueueMengantarConnect(storeId, { source: "operator" }),
  log: logStoreNamed,
};

/** Super Admin: put ONE store on KiriminAja or Mengantar. Reason required; outcome re-read; audited on the store. */
export async function setStoreShippingProvider(storeId: string, provider: string, reason: string): Promise<{ ok: boolean; message: string }> {
  const gate = await platformGate(SHIPPING_PROVIDER_MIN_RANK);
  if (!gate.ok) return { ok: false, message: gate.error };
  if (!isUuid(storeId)) return { ok: false, message: "Toko tidak dikenal." };
  const r = await setStoreShippingProviderWith(storeProviderDeps, gate.admin.email, storeId, provider, reason);
  revalidatePath(`/toko/${storeId}`);
  revalidatePath("/pengiriman");
  return r;
}

const signupCodeDeps: SignupCodeDeps = {
  insert: async (row) => {
    const done = await db
      .insert(schema.signupCodes)
      .values({ code: row.code, shippingProvider: row.provider, discountFirstInvoiceIdr: row.discountIdr, note: row.note, createdBy: row.createdBy })
      .onConflictDoNothing()
      .returning({ discountIdr: schema.signupCodes.discountFirstInvoiceIdr });
    return done.length ? { discountIdr: Number(done[0].discountIdr) } : "duplicate";
  },
  setActive: async (code, active) => {
    const [r] = await db.update(schema.signupCodes).set({ active, updatedAt: new Date() }).where(eq(schema.signupCodes.code, code)).returning({ active: schema.signupCodes.active });
    return r ? r.active : null;
  },
  log: logPlatformNamed,
};

/** Super Admin: create a signup code that puts a new store on `provider` and may carry a first-invoice discount (ADR 0020). */
export async function createSignupCode(code: string, provider: string, note: string, discountIdr: string | number): Promise<{ ok: boolean; message: string }> {
  const gate = await platformGate(SHIPPING_PROVIDER_MIN_RANK);
  if (!gate.ok) return { ok: false, message: gate.error };
  const r = await createSignupCodeWith(signupCodeDeps, { id: isUuid(gate.admin.adminId) ? gate.admin.adminId : null, email: gate.admin.email }, code, provider, note, discountIdr);
  if (r.ok) revalidatePath("/kode-daftar");
  return r;
}

/** Super Admin: deactivate (or re-activate) a signup code. Codes are never deleted. */
export async function setSignupCodeActive(code: string, active: boolean): Promise<{ ok: boolean; message: string }> {
  const gate = await platformGate(SHIPPING_PROVIDER_MIN_RANK);
  if (!gate.ok) return { ok: false, message: gate.error };
  const r = await setSignupCodeActiveWith(signupCodeDeps, gate.admin.email, code, active === true);
  revalidatePath("/kode-daftar");
  return r;
}

// ---- Mengantar operator reconciliation ----

/** OWNER: release an `unknown` Mengantar booking — adopt it from the store's account, or fail it. Reason required. */
export async function reconcileMengantarBooking(bookingId: string, input: ReconcileInput): Promise<{ ok: boolean; message: string }> {
  const gate = await platformGate("owner");
  if (!gate.ok) return { ok: false, message: gate.error };
  const r = await reconcileUnknownBookingWith({ log: logStoreNamed }, gate.admin.email, bookingId, input);
  revalidatePath("/pengiriman");
  return r;
}

// ---- platform team: invite another operator (real platform_admins row) ----
/**
 * 🔴 This was a PRIVILEGE-ESCALATION PATH, and it quietly undid the role hierarchy added earlier
 * today. It required only `admin`, and it took `role` from the caller **unvalidated** —
 * `role: input.role || "admin"`. So any `admin` could invite themselves (or a colleague) as
 * `owner`, and `owner` is what gates impersonation and merchant password resets.
 *
 * A role check is worth nothing if the thing that HANDS OUT roles is not itself checked. Minting an
 * operator is an owner-level act, the role must be one we recognise, and it is now audited — it was
 * previously unlogged, so a self-promotion would have left no trace whatsoever.
 */
export async function invitePlatformAdmin(input: { name: string; email: string; role: string }): Promise<{ ok: boolean; error?: string; password?: string }> {
  const gate = await platformGate("owner");
  if (!gate.ok) return gate;
  const admin = gate.admin;

  const email = input.email?.trim().toLowerCase();
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: "Email tidak valid." };

  // Whitelist, not a fallback. `input.role || "admin"` accepted literally anything.
  const role = String(input.role ?? "").trim();
  if (!["support", "admin", "owner"].includes(role)) {
    return { ok: false, error: "Peran tidak dikenal. Pilih support, admin, atau owner." };
  }

  const [dup] = await db.select({ id: schema.platformAdmins.id }).from(schema.platformAdmins).where(eq(schema.platformAdmins.email, email)).limit(1);
  if (dup) return { ok: false, error: "Email sudah terdaftar sebagai operator." };

  // ⚠️ A RANDOM password, revealed ONCE — never a constant. (The `DEV_PASSWORD = "tokophi123"` this
  // once used is gone from the file entirely; `createStore` was still on it until 2026-08-01.)
  //
  // Every operator minted here used to get the fixed `tokophi123`, never revealed and never forced to
  // change, so an email address plus a well-known default was a working login to the CONTROL PLANE —
  // the surface that reaches every tenant. The store-user add flow already does it this way; this one
  // did not. Same helper, same one-time hand-over.
  const pw = tempPassword();
  await db.insert(schema.platformAdmins).values({ email, name: input.name?.trim() || null, role, passwordHash: hashPassword(pw) });
  await logPlatform(gate.admin, `Operator ${email} ditambahkan sebagai ${role} oleh ${admin.email}`);
  revalidatePath("/pengaturan");
  return { ok: true, password: pw };
}

/**
 * Reset ANOTHER operator's control-plane password — N47, the way back in.
 *
 * 🔴 AN OPERATOR WHO FORGOT THEIR PASSWORD HAD NO WAY BACK IN. `changePlatformPassword` is
 * self-service and re-proves the CURRENT password, so it is exactly the door someone locked out
 * cannot open; `invitePlatformAdmin` only INSERTs, so it refuses a known email. That left one
 * documented recovery — an owner hand-editing `platform_admins` with `psql` on the production
 * container — and if the locked-out account was the last `owner`, the control plane had nobody who
 * could impersonate a merchant or reset a merchant's password until someone reached the database.
 *
 * There is no email out of this system (`sendPaymentReminder` writes a log line and says so on
 * screen), so a reset LINK would be a door that opens onto nothing. Same hand-over as every other
 * credential here instead: a random password, shown once, handed over out of band.
 *
 * ⚠️ NOT the caller's own row. Writing `password_hash` fires migration 0088's trigger, which stamps
 * `password_changed_at` and revokes every session that password opened — including the tab that
 * pressed the button. `changePlatformPassword` survives that by minting a replacement cookie, and it
 * has earned the right to: the person there proved they know the current password. Here nobody
 * proved anything, so a self-reset would log the operator out with a toast that says "berhasil".
 * The self-service dialog is one click away in the shell; point at it.
 */
export async function resetPlatformAdminPassword(adminId: string): Promise<{ ok: boolean; password?: string; email?: string; error?: string }> {
  const gate = await platformGate("owner");
  if (!gate.ok) return gate;
  if (adminId === gate.admin.adminId) {
    return { ok: false, error: "Untuk akun Anda sendiri, pakai “Ubah kata sandi” — reset di sini akan mengeluarkan Anda." };
  }
  const [target] = await db
    .select({ email: schema.platformAdmins.email, role: schema.platformAdmins.role })
    .from(schema.platformAdmins)
    .where(eq(schema.platformAdmins.id, adminId))
    .limit(1);
  if (!target) return { ok: false, error: "Operator tidak ditemukan." };

  const pw = tempPassword();
  await db.update(schema.platformAdmins).set({ passwordHash: hashPassword(pw) }).where(eq(schema.platformAdmins.id, adminId));
  // Handing over a control-plane credential reaches every tenant. Audited like the invite above —
  // and the revocation is stated, because it is what the target will experience.
  await logPlatform(gate.admin, `Password operator ${target.email} (${target.role}) direset oleh ${gate.admin.email} — semua sesi lamanya dicabut`);
  revalidatePath("/pengaturan");
  return { ok: true, password: pw, email: target.email };
}

// ---- manual billing: create a VA invoice for a store + payment reminder ----
export async function createManualInvoice(storeId: string, cycle: "monthly" | "annual" = "monthly"): Promise<{ ok: boolean; number?: string; virtualAccount?: string; reused?: boolean; error?: string }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  // reuse an existing unpaid subscription invoice — never duplicate
  // ONE creator for the cron, the merchant's own flow and this button (Task 8.24). It reuses a
  // pending invoice, submits with a real channel code and the owner's e-mail, stores amount + tax.
  const r = await createSubscriptionInvoice({ storeId, cycle, channelCode: "VABCA", actor: "platform" });
  if (!r.ok) return { ok: false, error: r.error };
  if (r.reused) return { ok: true, number: r.detail.number, virtualAccount: r.detail.virtualAccount ?? undefined, reused: true };
  await logStore(gate.admin, storeId, `Tagihan manual Rp${r.detail.amountIdr.toLocaleString("id-ID")} (${r.detail.cycle === "annual" ? "tahunan" : "bulanan"}) dibuat`);
  revalidatePath(`/toko/${storeId}`); revalidatePath("/paket");
  return { ok: true, number: r.detail.number, virtualAccount: r.detail.virtualAccount ?? undefined };
}

export async function sendPaymentReminder(storeId: string): Promise<{ ok: boolean; error?: string }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  const [pending] = await db
    .select({ number: schema.invoices.number })
    .from(schema.invoices)
    .where(and(eq(schema.invoices.storeId, storeId), eq(schema.invoices.status, "menunggu")))
    .limit(1);
  // No automated comms yet (email/WA integrated later) — this only records a follow-up marker in the
  // store audit. Say "dicatat", not "dikirim": nothing is actually sent, and claiming otherwise is the
  // same trap as showing WA "terkirim" when we can only observe "dibuka".
  await logStore(gate.admin, storeId, pending ? `Pengingat pembayaran dicatat (tagihan ${pending.number})` : "Pengingat pembayaran dicatat");
  revalidatePath(`/toko/${storeId}`);
  return { ok: true };
}

// ---- support tickets (platform side) ----
// `support` on purpose, not the default `admin`: `/tiket` is the support rank's own floor
// (`route-roles.ts`: "pekerjaan inti peran support"), and a screen whose only two actions refuse the
// one rank it exists for is a dead screen — reply and close both answered "perlu peran admin".
export async function replyTicketAdmin(ticketId: string, body: string): Promise<{ ok: boolean; error?: string }> {
  const gate = await platformGate("support");
  if (!gate.ok) return gate;
  const b = body?.trim();
  if (!b) return { ok: false, error: "Pesan kosong." };
  // support_messages.store_id is denormalized (migration 0035) so RLS can key on it —
  // the platform runs on the owner connection (RLS bypassed) but must still fill it.
  const [t] = await db.select({ storeId: schema.supportTickets.storeId }).from(schema.supportTickets).where(eq(schema.supportTickets.id, ticketId)).limit(1);
  if (!t) return { ok: false, error: "Tiket tidak ditemukan." };
  await db.insert(schema.supportMessages).values({ ticketId, storeId: t.storeId, sender: "platform", body: b });
  await db.update(schema.supportTickets).set({ status: "answered", lastMessageAt: new Date() }).where(eq(schema.supportTickets.id, ticketId));
  // O-02: who answered a merchant, on the merchant's own history. The body is NOT copied into the
  // audit line (it is in `support_messages`); the line says that a reply happened and by whom.
  await logStore(gate.admin, t.storeId, `Tiket bantuan dibalas (${b.length} karakter)`);
  revalidatePath("/tiket"); revalidatePath(`/tiket/${ticketId}`);
  return { ok: true };
}
export async function setTicketStatus(ticketId: string, status: "open" | "answered" | "closed"): Promise<{ ok: boolean; error?: string }> {
  const gate = await platformGate("support");
  if (!gate.ok) return gate;
  // Report what the UPDATE matched. A ticket id that no longer exists wrote nothing and still
  // answered `ok`, which the screen renders as "Tiket ditutup." The caller already reads `refused()`;
  // it was only ever handed a success.
  const rows = await db
    .update(schema.supportTickets)
    .set({ status })
    .where(eq(schema.supportTickets.id, ticketId))
    .returning({ id: schema.supportTickets.id, storeId: schema.supportTickets.storeId, subject: schema.supportTickets.subject });
  if (!rows.length) return { ok: false, error: "Tiket tidak ditemukan." };
  const TICKET_STATUS: Record<typeof status, string> = { open: "dibuka lagi", answered: "ditandai terjawab", closed: "ditutup" };
  await logStore(gate.admin, rows[0].storeId, `Tiket “${rows[0].subject}” ${TICKET_STATUS[status]}`);
  revalidatePath("/tiket"); revalidatePath(`/tiket/${ticketId}`);
  return { ok: true };
}

// ============================================================================
// Per-store control (super-admin runs a merchant's account)
// ============================================================================

// Gratiskan N bulan (comp): extend the paid period at no charge (goodwill / compensation).
export async function compStore(storeId: string, months = 1): Promise<{ ok: boolean; until?: string; error?: string }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  const [s] = await db.select({ currentPeriodEnd: schema.stores.currentPeriodEnd, accountId: schema.stores.accountId }).from(schema.stores).where(eq(schema.stores.id, storeId)).limit(1);
  if (!s) return { ok: false };
  const now = new Date();
  const base = s.currentPeriodEnd && s.currentPeriodEnd > now ? s.currentPeriodEnd : now;
  const until = addMonths(base, months);
  // ⚠️ `firstInvoicePaid` IS DELIBERATELY NOT TOUCHED. It used to be set `true` here, which BURNED the
  // Rp50rb first-month promo as a side effect of a goodwill gesture: comp a store still on its trial
  // and its first real invoice becomes Rp305.250 instead of Rp55.500 — Rp249.750 too much, charged to
  // the merchant we were trying to compensate. `computeBilling` reads `active` from
  // `currentPeriodEnd` alone (billing.ts), so the comp works without it. (ADR 0020: the promo is gone, but
  // the flag still guards the annual bonus month and an owed signup-code discount — still untouched.)
  //
  // THE PERIOD MOVE AND ITS RECORD LAND TOGETHER (Task 8.26 / 0113). A comp used to leave nothing a
  // KPI could read, so MRR counted every comped store as paying. The Rp0 `kind='comp'` invoice is
  // what lets `getSubscriptionStats` tell this period apart from a paid one — written in the same
  // transaction so the store can never be extended without the row that says why.
  await db.transaction(async (tx) => {
    await tx.update(schema.stores).set({ currentPeriodEnd: until }).where(eq(schema.stores.id, storeId));
    await tx.insert(schema.invoices).values(buildCompInvoice({ storeId, accountId: s.accountId, months, at: now }));
  });
  // `status` is DERIVED, never asserted — a comp does not unlock a store an operator suspended.
  const state = await syncStoredStatus(storeId);
  await logStore(gate.admin, 
    storeId,
    state?.operatorSuspended
      ? `Gratis ${months} bulan diberikan (langganan s/d ${until.toLocaleDateString("id-ID")}). Hasil: toko TETAP ditangguhkan oleh platform — cabut penangguhan untuk membukanya.`
      : `Gratis ${months} bulan diberikan (aktif s/d ${until.toLocaleDateString("id-ID")})`,
  );
  revalidatePath(`/toko/${storeId}`); revalidatePath("/toko"); revalidatePath("/");
  return { ok: true, until: until.toISOString() };
}

// Extend / reset the free trial by N days from now.
export async function extendTrial(storeId: string, days = 7): Promise<{ ok: boolean; error?: string }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  // ⚠️ A PAYING STORE IS NOT PUT BACK ON TRIAL. This used to write `currentPeriodEnd: null,
  // firstInvoicePaid: false` unconditionally, so "extend trial" on a store that had already paid
  // Rp305.250 threw away whatever was left of the month they bought AND re-armed both the Rp50rb promo
  // and the annual bonus month. Use "Gratiskan N bulan" for a paying store — that is what it is for.
  const [s] = await db
    .select({ currentPeriodEnd: schema.stores.currentPeriodEnd, firstInvoicePaid: schema.stores.firstInvoicePaid })
    .from(schema.stores)
    .where(eq(schema.stores.id, storeId))
    .limit(1);
  if (!s) return { ok: false, error: "Toko tidak ditemukan." };
  const hasPaidPeriod = !!s.currentPeriodEnd && s.currentPeriodEnd > new Date();
  if (hasPaidPeriod || s.firstInvoicePaid) {
    return { ok: false, error: "Toko ini sudah berlangganan — pakai \"Gratiskan 1 bulan\" agar periode berbayarnya tidak hangus." };
  }
  const until = new Date(Date.now() + days * 86_400_000);
  await db.update(schema.stores).set({ trialEndsAt: until, currentPeriodEnd: null, firstInvoicePaid: false }).where(eq(schema.stores.id, storeId));
  const state = await syncStoredStatus(storeId);
  await logStore(gate.admin, 
    storeId,
    state?.operatorSuspended
      ? `Trial diperpanjang ${days} hari (s/d ${until.toLocaleDateString("id-ID")}). Hasil: toko TETAP ditangguhkan oleh platform.`
      : `Trial diperpanjang ${days} hari (s/d ${until.toLocaleDateString("id-ID")})`,
  );
  revalidatePath(`/toko/${storeId}`); revalidatePath("/toko"); revalidatePath("/");
  return { ok: true };
}

// VIP bypass: comped=true → no monthly charge (the "hapus langganan" one-door control).
export async function setStoreComped(storeId: string, comped: boolean, reason?: string): Promise<{ ok: boolean; error?: string }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  const patch: Record<string, unknown> = { comped, compedReason: comped ? (reason?.trim() || "Dibebaskan platform") : null, compedAt: comped ? new Date() : null };
  // An unknown store id used to fall through: 0 rows updated, then `logStore` hit the
  // `platform_activity.store_id` FK and threw `23503` out of the action as a Next digest (page-map
  // sweep SA-2). Same shape as `suspendStore`/`liftSuspension`: report what was WRITTEN.
  const updated = await db.update(schema.stores).set(patch).where(eq(schema.stores.id, storeId)).returning({ id: schema.stores.id });
  if (!updated.length) return { ok: false, error: "Toko tidak ditemukan." };
  // VIP is always active — for BILLING. It is not an abuse shield: an operator suspension outranks
  // it (see `computeBilling`), so the stored status is derived rather than asserted `active` here.
  const state = await syncStoredStatus(storeId);
  const suffix = state?.operatorSuspended ? " Hasil: toko TETAP ditangguhkan oleh platform (VIP hanya membebaskan biaya, bukan penangguhan)." : "";
  await logStore(gate.admin, storeId, (comped ? `Langganan dibebaskan (VIP) — ${reason?.trim() || "tanpa biaya bulanan"}` : "Status VIP dicabut — kembali ke langganan berbayar") + suffix);
  revalidatePath(`/toko/${storeId}`); revalidatePath("/toko"); revalidatePath("/");
  return { ok: true };
}

// Reset the OWNER's password → returns a one-time temp password to hand over (scrypt-hashed at rest).
// Resetting a merchant's password hands over their account. Owner only.
export async function resetOwnerPassword(storeId: string): Promise<{ ok: boolean; password?: string; email?: string; error?: string }> {
  const gate = await platformGate("owner");
  if (!gate.ok) return gate;
  const [row] = await db
    .select({ userId: schema.storeUsers.userId, email: schema.users.email })
    .from(schema.storeUsers)
    .innerJoin(schema.users, eq(schema.users.id, schema.storeUsers.userId))
    .where(and(eq(schema.storeUsers.storeId, storeId), eq(schema.storeUsers.role, "owner")))
    .limit(1);
  if (!row) return { ok: false };
  const pw = tempPassword();
  await db.update(schema.users).set({ passwordHash: hashPassword(pw) }).where(eq(schema.users.id, row.userId));
  await logStore(gate.admin, storeId, `Password owner (${row.email}) direset`);
  return { ok: true, password: pw, email: row.email };
}

// Reset a store user's password — scoped to THAT store, and owner-rank if the target is an owner.
//
// ⚠️ THIS WAS A FULL MERCHANT-ACCOUNT TAKEOVER, and it made the owner gate above decorative.
// It ran at the DEFAULT `admin` rank and looked the target up by `userId` ALONE — no join to
// `store_users`, no `storeId` filter — so a rank-2 operator could reset the password of ANY user row
// on the platform, including any store's OWNER, and `resetOwnerPassword`'s `requirePlatformAdmin("owner")`
// was simply routed around. The store-detail UI even renders the reset button on the owner's row
// (only DELETE is hidden for `role === "owner"`). `storeId` was used for nothing but the log line, so
// the audit trail could be pointed at a store the victim does not belong to.
//
// Two gates now, both necessary:
//   1. membership — the target must be a member of THIS store, read back through `store_users`.
//   2. rank — resetting an OWNER needs `owner`, exactly like `resetOwnerPassword`. Handing over a
//      merchant's account is the same act whichever button reaches it.
export async function resetStoreUserPassword(storeId: string, userId: string): Promise<{ ok: boolean; password?: string; email?: string; error?: string }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  const [target] = await db
    .select({ email: schema.users.email, role: schema.storeUsers.role })
    .from(schema.storeUsers)
    .innerJoin(schema.users, eq(schema.users.id, schema.storeUsers.userId))
    .where(and(eq(schema.storeUsers.storeId, storeId), eq(schema.storeUsers.userId, userId)))
    .limit(1);
  if (!target) return { ok: false, error: "User tidak ditemukan di toko ini." };
  if (target.role === "owner") {
    const ownerGate = await platformGate("owner");
    if (!ownerGate.ok) return ownerGate;
  }
  const pw = tempPassword();
  await db.update(schema.users).set({ passwordHash: hashPassword(pw) }).where(eq(schema.users.id, userId));
  await logStore(gate.admin, storeId, `Password ${target.email} (${target.role}) direset`);
  return { ok: true, password: pw, email: target.email };
}

// Every value `store_users.role` may hold, and the ones an operator may ADD a user as (never the
// owner — a store has one, made at provisioning). Checked at RUNTIME by the actions below: a Server
// Action receives whatever the request carries, whatever its TypeScript signature says.
// `rank-floors.test.ts` pins both lists and where they are checked.
const STORE_ROLES: readonly string[] = ["owner", "admin", "staff", "gudang", "advertiser", "cs"];
const ADDABLE_STORE_ROLES: readonly string[] = STORE_ROLES.filter((r) => r !== "owner");

export async function setStoreUserRole(storeId: string, storeUserId: string, role: "owner" | "admin" | "staff" | "gudang" | "advertiser" | "cs"): Promise<{ ok: boolean; error?: string }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  // The type is erased at runtime: a Server Action receives whatever the request carries.
  if (!STORE_ROLES.includes(role)) return { ok: false, error: "Peran tidak dikenal." };
  // 🔴 Making someone the OWNER — or taking the owner's role away — hands the merchant's account
  // over, and that is OWNER-rank whichever button reaches it (the same rule `resetStoreUserPassword`
  // applies above). This action gated at `admin` only, so an admin-rank operator could add a user
  // (password revealed to the operator) and promote it to owner of any store.
  const [current] = await db
    .select({ role: schema.storeUsers.role })
    .from(schema.storeUsers)
    .where(and(eq(schema.storeUsers.id, storeUserId), eq(schema.storeUsers.storeId, storeId)))
    .limit(1);
  if (!current) return { ok: false, error: "Pengguna toko tidak ditemukan." };
  if (role === "owner" || current.role === "owner") {
    const ownerGate = await platformGate("owner");
    if (!ownerGate.ok) return ownerGate;
  }
  // ⚠️ AN AUDIT LINE FOR A PRIVILEGE CHANGE THAT MAY NOT HAVE HAPPENED IS WORSE THAN NO AUDIT LINE.
  // This wrote blind and then logged "Peran … diubah → role oleh platform" unconditionally, so a
  // membership already removed in another tab left a permanent record of a promotion that never
  // occurred — in the one log an operator would consult to answer "who granted this?".
  const rows = await db
    .update(schema.storeUsers)
    .set({ role })
    .where(and(eq(schema.storeUsers.id, storeUserId), eq(schema.storeUsers.storeId, storeId)))
    .returning({ id: schema.storeUsers.id });
  if (!rows.length) return { ok: false, error: "Pengguna toko tidak ditemukan." };
  // A role change is a privilege change — promoting a user to `owner` grants them owner-only powers.
  // Log it (with the user's email) exactly like add/remove/reset already do.
  const [su] = await db
    .select({ email: schema.users.email })
    .from(schema.storeUsers)
    .innerJoin(schema.users, eq(schema.users.id, schema.storeUsers.userId))
    .where(eq(schema.storeUsers.id, storeUserId))
    .limit(1);
  await logStore(gate.admin, storeId, `Peran ${su?.email ?? "user"} diubah → ${role}`);
  revalidatePath(`/toko/${storeId}`);
  return { ok: true };
}

export async function removeStoreUser(storeId: string, storeUserId: string): Promise<{ ok: boolean; error?: string }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  // ⚠️ SAME CLASS AS `setStoreUserRole` ABOVE, AND IT WAS LEFT BEHIND (page-map sweep SA-1). The
  // pre-read had no `storeId` filter, the delete did, and the audit line was written regardless of
  // rows affected — so a `storeUserId` from ANOTHER store deleted 0 rows, returned `{ ok: true }`,
  // and wrote "User <the other store's email> dihapus dari toko" into THIS store's log. The
  // membership is read in THIS store only, the delete `.returning()`s, and nothing is logged for
  // a delete that did not happen.
  const [su] = await db.select({ role: schema.storeUsers.role, email: schema.users.email })
    .from(schema.storeUsers).innerJoin(schema.users, eq(schema.users.id, schema.storeUsers.userId))
    .where(and(eq(schema.storeUsers.id, storeUserId), eq(schema.storeUsers.storeId, storeId))).limit(1);
  if (!su) return { ok: false, error: "Pengguna toko tidak ditemukan." };
  if (su.role === "owner") return { ok: false, error: "Owner tidak bisa dihapus." };
  const removed = await db
    .delete(schema.storeUsers)
    .where(and(eq(schema.storeUsers.id, storeUserId), eq(schema.storeUsers.storeId, storeId)))
    .returning({ id: schema.storeUsers.id });
  if (!removed.length) return { ok: false, error: "Pengguna toko tidak ditemukan." };
  await logStore(gate.admin, storeId, `User ${su.email} dihapus dari toko`);
  revalidatePath(`/toko/${storeId}`);
  return { ok: true };
}

/**
 * Add a user to a store. TWO outcomes, and they are not the same event:
 *
 *   `created` — the email was new here, so a `users` row was written WITH a fresh password hash.
 *               That password is the only copy in existence; the operator hands it over once.
 *   `linked`  — the email already belonged to someone on this platform (a merchant who staffs two
 *               shops, a returning owner). We add the MEMBERSHIP and touch nothing else.
 *
 * 🔴 IT REPORTED `created` FOR BOTH. `const pw = tempPassword()` was minted unconditionally, the
 * hash was written only inside `if (!u)`, and the return handed `pw` back either way — so linking an
 * existing person produced a "here is their new password" credential dialog for a string that had
 * never been hashed into any row and could not log anybody in. The operator then reads it out to the
 * merchant, the merchant tries it, it fails, and neither of them can tell why: the password is
 * well-formed, the account exists, and every screen said the operation succeeded.
 *
 * ⚠️ AND THE FIX IS **NOT** TO REHASH. Silently resetting an existing person's password because
 * someone added them to a second store would lock them out of the first one — a worse bug, and one
 * with no message anywhere either. `password: null` plus a caller that says what actually happened
 * is the honest shape. `outcome` is returned as its own field rather than left to be inferred from
 * `password == null`, because "no password" and "no password was NEEDED" read identically at a call
 * site and only one of them is good news.
 */
export async function addStoreUser(storeId: string, input: { name: string; email: string; role: "admin" | "staff" | "gudang" | "advertiser" | "cs" }): Promise<{ ok: boolean; password?: string | null; outcome?: "created" | "linked"; error?: string }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  const email = input.email?.trim().toLowerCase();
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: "Email tidak valid." };
  // Never `owner` from here, and never an unknown string: the signature says so, the request does not.
  if (!ADDABLE_STORE_ROLES.includes(input.role)) return { ok: false, error: "Peran tidak valid untuk pengguna baru." };
  let [u] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)).limit(1);
  // Minted INSIDE the branch that writes it, so the returned credential and the stored hash cannot
  // drift apart again — there is no `pw` in scope on the path that writes no hash.
  let minted: string | null = null;
  if (!u) {
    const pw = tempPassword();
    [u] = await db.insert(schema.users).values({ email, name: input.name?.trim() || email, passwordHash: hashPassword(pw) }).returning({ id: schema.users.id });
    minted = pw;
  }
  const [dup] = await db.select({ id: schema.storeUsers.id }).from(schema.storeUsers).where(and(eq(schema.storeUsers.storeId, storeId), eq(schema.storeUsers.userId, u.id))).limit(1);
  if (dup) return { ok: false, error: "User sudah ada di toko ini." };
  // 🔴 NO `acceptedAt` HERE. It used to write `new Date()`, which asserts that this person accepted
  // an invitation at the instant an OPERATOR pressed a button in the control plane — a fact nobody
  // observed. `accepted_at` is stamped once, on the merchant side, by the first successful sign-in;
  // until then NULL is the truth and reads as "belum pernah masuk".
  // ⚠️ The store's OWN OWNER row (`createStore`, `provision.ts`) is a different case and correctly
  // keeps its stamp: that account is created, not invited. Judge each site; do not sweep.
  await db.insert(schema.storeUsers).values({ storeId, userId: u.id, role: input.role });
  // The audit line says which of the two happened too — "ditambahkan" alone cannot be reviewed later
  // to answer "was this person given a credential?".
  const how = minted ? "akun baru dibuat" : "akun yang sudah ada dihubungkan";
  await logStore(gate.admin, storeId, `User ${email} (${input.role}) ditambahkan — ${how}`);
  revalidatePath(`/toko/${storeId}`);
  return { ok: true, password: minted, outcome: minted ? "created" : "linked" };
}

// ============================================================================
// Pencairan (payouts) — the platform side of the merchant's "Tarik saldo"
// ============================================================================
//
// A merchant requests a payout from /saldo: that writes a `payouts` row (menunggu) AND a NEGATIVE
// `payout` ledger entry, so the money leaves their available pool immediately — it is spoken for.
// Nobody but an operator can move it from there. These four actions are that operator.
//
// THE RULE THAT GOVERNS ALL OF THIS: the book is append-only. Money is never edited in place. A
// payout that must be undone is undone with a NEW opposing entry, never by deleting or mutating the
// entry that took the money out — that entry is the record that we took it, and it stays.

const rupiah = (n: number) => "Rp" + n.toLocaleString("id-ID");

/** Menunggu → Diproses: the operator picked it up / initiated the bank transfer. */
export async function processPayout(payoutId: string): Promise<{ ok: boolean; error?: string }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  const r = await db.transaction(async (tx) => {
    const [p] = await tx.select().from(schema.payouts).where(eq(schema.payouts.id, payoutId)).for("update").limit(1);
    if (!p) return { ok: false as const, error: "Pencairan tidak ditemukan." };
    if (p.status !== "menunggu") return { ok: false as const, error: "Hanya pencairan berstatus Menunggu yang bisa diproses." };
    await tx.update(schema.payouts).set({ status: "diproses" }).where(eq(schema.payouts.id, payoutId));
    return { ok: true as const, storeId: p.storeId, amount: p.amountIdr };
  });
  if (!r.ok) return r;
  await logStore(gate.admin, r.storeId, `Pencairan ${rupiah(r.amount)} diproses (transfer bank dimulai)`);
  revalidatePath("/pencairan");
  revalidatePath(`/toko/${r.storeId}`);
  return { ok: true };
}

/**
 * Diproses → Selesai: the money left the platform's bank account.
 *
 * Nothing is posted to the ledger here — and that is correct. The merchant's balance was already
 * debited when they REQUESTED the payout; paying it out settles an obligation we had already
 * recorded. Crediting or debiting again here would double-count.
 *
 * 🔴 THE SOURCE STATE IS ENFORCED IN THE UPDATE'S OWN WHERE, NOT BY A READ ABOVE IT (Task 5.10 /
 * F-M15). This used to read the row, refuse `selesai` and `gagal`, and update whatever was left —
 * so `menunggu → selesai` passed: a payout **no operator had started transferring** was stamped
 * LUNAS, the merchant was told on `/saldo` that their money had been sent, and `processPayout`
 * could never run again because the status was no longer `menunggu`. The decision now lives in
 * `markPayoutPaidInTxn` (`payout-transition.ts`), where it can be driven against real Postgres for
 * every source status; this function stays what it should be — the gate, the audit line and the
 * revalidate. Do NOT re-add a status check or a status write here: two writers is two rules.
 */
export async function markPayoutPaid(payoutId: string, ref?: string): Promise<{ ok: boolean; error?: string; conflict?: PayoutConflict }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  // Optional bank-transfer reference — trimmed, empty = none (NULL keeps the column untouched).
  const reference = ref?.trim() || null;
  const r = await db.transaction(async (tx) => markPayoutPaidInTxn(tx, payoutId, reference));
  // A refusal wrote nothing, so there is nothing to log and nothing to revalidate. `conflict` rides
  // along because "already lunas" and "never processed" are different facts to a caller; the toast
  // still prints `error`.
  if (!r.ok) return { ok: false, error: r.error, conflict: r.conflict };
  await logStore(gate.admin, 
    r.storeId,
    `Pencairan ${rupiah(r.amount)} ditandai LUNAS — dana sudah ditransfer${reference ? ` (ref: ${reference})` : ""}`,
  );
  revalidatePath("/pencairan");
  revalidatePath(`/toko/${r.storeId}`);
  return { ok: true };
}

/**
 * → Gagal (tolak): the request is refused and THE MONEY MUST COME BACK.
 *
 * The negative `payout` entry that removed it from the available pool is still there, and it stays
 * there — it is a true record of what happened. The correction is a NEW, opposing `adjustment`
 * entry (positive, immediately `available`, carrying the same payout_id) posted beside it. Replay
 * the book and the two cancel out to zero: the merchant is exactly where they started.
 *
 * The reversal is computed from what the LEDGER actually holds for this payout — not from
 * payouts.amount_idr — so it is exact by construction and cannot over- or under-refund if the two
 * ever disagree. A payout already reversed nets to 0 and posts nothing.
 *
 * The payout row is SELECT … FOR UPDATE: two operators clicking Tolak at once would otherwise each
 * post a reversal and hand the merchant their money twice.
 */
export async function rejectPayout(payoutId: string, reason: string): Promise<{ ok: boolean; error?: string; restored?: number }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  const why = reason?.trim();
  if (!why) return { ok: false, error: "Alasan penolakan wajib diisi." };

  const r = await db.transaction(async (tx) => {
    const [p] = await tx.select().from(schema.payouts).where(eq(schema.payouts.id, payoutId)).for("update").limit(1);
    if (!p) return { ok: false as const, error: "Pencairan tidak ditemukan." };
    if (p.status === "selesai") return { ok: false as const, error: "Dana sudah ditransfer — pencairan lunas tidak bisa ditolak." };
    if (p.status === "gagal") return { ok: false as const, error: "Pencairan sudah ditolak." };

    // The net of every ledger entry tied to this payout (normally the single negative `payout` row).
    const rows = (await tx.execute(sql`
      select coalesce(sum(amount_idr), 0)::bigint as net from ledger_entries where payout_id = ${payoutId}
    `)) as unknown as { net: string | number }[];
    const net = Number(rows[0]?.net ?? 0);

    let restored = 0;
    if (net < 0) {
      restored = -net; // exactly what was taken out
      await tx.insert(schema.ledgerEntries).values({
        storeId: p.storeId,
        payoutId,
        kind: "adjustment",
        status: "available", // straight back into the available pool — the merchant can use it now
        amountIdr: restored,
        note: `Pembatalan penarikan: ${why}`,
        availableAt: new Date(),
      });
    }

    await tx.update(schema.payouts).set({ status: "gagal", note: why }).where(eq(schema.payouts.id, payoutId));
    return { ok: true as const, storeId: p.storeId, amount: p.amountIdr, restored };
  });
  if (!r.ok) return r;
  await logStore(gate.admin, r.storeId, `Pencairan ${rupiah(r.amount)} DITOLAK — “${why}” · saldo ${rupiah(r.restored)} dikembalikan ke merchant`);
  revalidatePath("/pencairan");
  revalidatePath(`/toko/${r.storeId}`);
  return { ok: true, restored: r.restored };
}

// ── REFUNDS — the BUYER's money on a cancelled prepaid order (Task 8.31) ─────────────────────────
// Three actions, one shape each: the gate, ONE compare-and-swap in `refund-transition.ts`, the audit
// line, the revalidate. No status is read or written here (two writers is two rules — the payout
// lesson, F-M15), and NOTHING touches the ledger on any path: this money never entered the seller's
// book, so there is nothing to post when it leaves ours.

/** Menunggu → Diproses: an operator has started the transfer back to the buyer. */
export async function processRefund(refundId: string): Promise<{ ok: boolean; error?: string; conflict?: RefundConflict }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  const r = await db.transaction(async (tx) => processRefundInTxn(tx, refundId));
  if (!r.ok) return { ok: false, error: r.error, conflict: r.conflict };
  await logStore(gate.admin, r.storeId, `Refund ${rupiah(r.amount)} ke pembeli diproses (transfer dimulai)`);
  revalidatePath("/pencairan");
  revalidatePath("/");
  revalidatePath(`/toko/${r.storeId}`);
  return { ok: true };
}

/** Diproses → Selesai: the money reached the buyer. `ref` is the transfer reference, kept on `note`. */
export async function markRefundPaid(refundId: string, ref?: string): Promise<{ ok: boolean; error?: string; conflict?: RefundConflict }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  const reference = ref?.trim() || null;
  const r = await db.transaction(async (tx) => markRefundPaidInTxn(tx, refundId, reference));
  if (!r.ok) return { ok: false, error: r.error, conflict: r.conflict };
  await logStore(gate.admin, 
    r.storeId,
    `Refund ${rupiah(r.amount)} ke pembeli SELESAI — dana sudah dikembalikan${reference ? ` (ref: ${reference})` : ""}`,
  );
  revalidatePath("/pencairan");
  revalidatePath("/");
  revalidatePath(`/toko/${r.storeId}`);
  return { ok: true };
}

/**
 * → Gagal: the refund is refused, with a reason. Unlike a rejected PAYOUT nothing is restored
 * anywhere — there is no ledger row to reverse — so the reason is the whole record of why a buyer
 * who paid was not paid back. It is required for that reason, and the seller's order detail shows it.
 */
export async function rejectRefund(refundId: string, reason: string): Promise<{ ok: boolean; error?: string; conflict?: RefundConflict }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  const why = reason?.trim();
  if (!why) return { ok: false, error: "Alasan penolakan wajib diisi." };
  const r = await db.transaction(async (tx) => rejectRefundInTxn(tx, refundId, why));
  if (!r.ok) return { ok: false, error: r.error, conflict: r.conflict };
  await logStore(gate.admin, r.storeId, `Refund ${rupiah(r.amount)} ke pembeli DITOLAK — “${why}”`);
  revalidatePath("/pencairan");
  revalidatePath("/");
  revalidatePath(`/toko/${r.storeId}`);
  return { ok: true };
}

/**
 * Payout policy (`platform_payout`, single row).
 *
 * `release_on` decides WHEN a sale's money becomes withdrawable:
 *   - 'selesai'  — the order completed. Safe, and the default.
 *   - 'dikirim'  — the parcel shipped. DANGEROUS: a parcel can only be RETURNED after it shipped,
 *                  so the merchant can withdraw money for goods that come back. Worse, on COD the
 *                  cash does not exist yet at despatch — the courier collects at the door and
 *                  settles days later, so the platform would be paying out of its own pocket.
 * Kept as a setting rather than a constant so it can be loosened without a deploy — but it defaults
 * to the safe end on purpose, and the UI says so out loud.
 */
// Global subscription-PPN toggle (owner ruling 2026-08-24): OFF at launch so every tenant pays the
// flat DPP; flipping it ON makes the NEXT invoice of every store — new or existing — bill base+PPN 11%.
// It never rewrites an issued invoice: the three creators (billing cron, merchant pay flow, manual
// invoice) each read platform_finance at creation time, and the faktur renders the STORED taxIdr.
export async function setSubscriptionPpn(enabled: boolean): Promise<{ ok: boolean; error?: string }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  const on = enabled === true; // never trust a truthy object over the wire
  // Single-row table (id=1 CHECK, seeded by migration 0101) — upsert rather than assume, same as platform_payout.
  const [existing] = await db.select({ id: schema.platformFinance.id }).from(schema.platformFinance).where(eq(schema.platformFinance.id, 1)).limit(1);
  if (existing) {
    await db.update(schema.platformFinance).set({ subscriptionPpnEnabled: on }).where(eq(schema.platformFinance.id, 1));
  } else {
    await db.insert(schema.platformFinance).values({ id: 1, subscriptionPpnEnabled: on });
  }
  await logPlatform(gate.admin, 
    `PPN 11% langganan ${on ? "DIAKTIFKAN" : "DINONAKTIFKAN"} oleh ${gate.admin.email} — berlaku untuk tagihan berikutnya semua toko (tagihan terbit tidak berubah)`,
  );
  revalidatePath("/pengaturan");
  return { ok: true };
}

export async function savePayoutPolicy(input: { releaseOn: "selesai" | "dikirim"; minPayoutIdr: number }): Promise<{ ok: boolean; error?: string }> {
  const gate = await platformGate();
  if (!gate.ok) return gate;
  if (input.releaseOn !== "selesai" && input.releaseOn !== "dikirim") return { ok: false, error: "Pilihan pelepasan dana tidak valid." };
  const min = Math.floor(Number(input.minPayoutIdr));
  if (!Number.isFinite(min) || min < 0) return { ok: false, error: "Minimum penarikan tidak valid." };

  // Single-row table — and it may never have been seeded, so upsert rather than assume.
  const [existing] = await db.select({ id: schema.platformPayout.id }).from(schema.platformPayout).limit(1);
  if (existing) {
    await db.update(schema.platformPayout).set({ releaseOn: input.releaseOn, minPayoutIdr: min }).where(eq(schema.platformPayout.id, existing.id));
  } else {
    await db.insert(schema.platformPayout).values({ releaseOn: input.releaseOn, minPayoutIdr: min });
  }
  await logPlatform(gate.admin, 
    `Kebijakan pencairan diubah — dana dilepas saat pesanan "${input.releaseOn}", minimum penarikan ${rupiah(min)}` +
      (input.releaseOn === "dikirim" ? " ⚠️ (berisiko: retur & COD belum tentu tertagih)" : ""),
  );
  revalidatePath("/pencairan");
  return { ok: true };
}
