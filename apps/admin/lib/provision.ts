import "server-only";
import { db, schema } from "@tokophi/db";
import { and, eq } from "drizzle-orm";
import { BILLING } from "@tokophi/lib/billing";
import { normalizePhone } from "@tokophi/lib/validate";
import { NAME_MAX, STORE_NAME_MIN, isReservedSlug, slugify } from "@tokophi/lib/store-slug";
import { uniqueViolationConstraint } from "@tokophi/lib/pg-errors";
import { enqueueMengantarConnect } from "@tokophi/db/mengantar-account";
import { normalizeSignupCode, SIGNUP_CODE_UNKNOWN_MSG } from "@tokophi/lib/signup-code";
import { DEFAULT_SHIPPING_PROVIDER, type ShippingProvider } from "@tokophi/lib/provider-config";

// Self-serve onboarding (Daftar + Google auto-provision). Mirrors the super-admin's
// `createStore` one-txn tenant bootstrap (account → user → store → membership → location →
// settings → stats). Both now stamp REAL timestamps: `createStore` used to write a frozen
// `ANCHOR = 2026-07-02` "for deterministic demo data", which made every store it provisioned read
// "30 hari lalu" on its first day and vanish from `newSignups30d`. Removed — the seed may be
// anchored; the app is not. Only difference left: this path is reached without a platform session.
// Runs on the OWNER connection — deliberate: there is no session/tenant yet, exactly like
// `lib/auth.ts` (RLS tenant scoping only applies to signed-in admin reads/writes).

export type ProvisionInput = {
  storeName: string;
  ownerName: string;
  email: string;
  passwordHash?: string | null;
  authProvider?: "password" | "google";
  googleSub?: string | null;
  /** Existing user (e.g. a Google account with no store yet) → reuse it instead of inserting one. */
  userId?: string;
  /**
   * ── STEPS ② AND ③ OF THE SIGNUP WIZARD — ALL OPTIONAL, ON PURPOSE ─────────────────────────────
   *
   * A shop can be created from step ① alone (name, email, password). Everything here is collected
   * after the account already exists in the form's state and written in the SAME transaction, so a
   * merchant who abandons the wizard halfway still HAS a shop — the alternative is a signup that can
   * fail at step ③ and leave someone with nothing after typing an address.
   *
   * Why collect it at signup at all: `store_settings.sender_kecamatan_id` is what prices every
   * shipment (`shipping-quote.ts`), and a store with none falls back to its registered CITY, fuzzy
   * matched — a guess, flagged `originFrom: "store-city"`. A Surabaya merchant would quote Yogyakarta
   * rates until they found the setting. And the queued store is READ-ONLY while it waits for review,
   * so a "fill this in later" checklist could not be filled in until an operator approved it.
   */
  ownerPhone?: string | null;
  senderAddress?: string | null;
  senderKecamatanId?: number | null;
  senderKecamatanName?: string | null;
  senderKelurahanName?: string | null;
  senderPostcode?: string | null;
  /**
   * ADR 0019 — an optional SIGNUP CODE made in Super Admin (`signup_codes`). An active code decides the
   * store's shipping provider; no code = KiriminAja (owner 2026-11-13: "default pakai KiriminAja").
   * An unknown, inactive or malformed code is REFUSED (`SignupCodeError`), never ignored: a typo silently
   * landing the store on the wrong provider is the worse failure — the merchant who was given a code
   * would never learn it did nothing.
   */
  signupCode?: string | null;
  /**
   * The Mengantar consent sentence was SHOWN for this exact code (the form posts the code it rendered the
   * sentence for; the Google door carries the same flag through its cookie). Only meaningful when the
   * code maps to Mengantar — then it is what records the owner's consent (partner docs: it "has to happen
   * on your side"). False → the account is queued WITHOUT consent and waits for the owner's click in
   * Pengaturan → Pengiriman, exactly like an operator-created store. Never registered without it.
   */
  mengantarConsent?: boolean;
};

export type ProvisionResult = {
  userId: string;
  storeId: string;
  role: string;
  email: string;
  name: string;
  slug: string;
  /** ADR 0019: the provider the store was created on (from its signup code; default = the default provider). */
  shippingProvider: ShippingProvider;
};

// `slugify` moved to `@tokophi/lib/store-slug` — super-admin's `createStore` had its OWN copy and the
// two had already drifted ("Café Senja" → `cafe-senja` here, `caf-senja` there). Re-exported because
// callers import it from this module.
export { slugify };

// Unique store slug: "batik-nusantara" → "batik-nusantara-2" → … (bounded, then random suffix).
//
// ⚠️ A RESERVED slug is skipped exactly like a TAKEN one. `RESERVED_SLUGS` is the storefront's own
// list of hostnames it refuses to resolve as a store (`app`, `rich`, `www`, `api`, …) — it was
// consulted on the way OUT and by nothing on the way IN, so a shop called "App" got `slug: "app"`
// and a storefront that 404s on its own subdomain, with no screen anywhere saying why. Falling
// through to `app-2` is the same answer this function already gives for a name someone else has.
async function uniqueSlug(base: string): Promise<string> {
  for (let i = 0; i < 25; i++) {
    const candidate = i === 0 ? base : `${base}-${i + 1}`;
    if (isReservedSlug(candidate)) continue;
    const [dup] = await db
      .select({ id: schema.stores.id })
      .from(schema.stores)
      .where(eq(schema.stores.slug, candidate))
      .limit(1);
    if (!dup) return candidate;
  }
  return `${base}-${Math.random().toString(36).slice(2, 7)}`;
}

export async function emailTaken(email: string): Promise<boolean> {
  const [row] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.email, email.toLowerCase().trim()))
    .limit(1);
  return Boolean(row);
}

/**
 * Self-serve signup master switch — CLOSED while the platform is still in development (2026-07-16).
 *
 * Fails CLOSED: registration is off unless `SIGNUP_ENABLED` is explicitly turned on, so a forgotten
 * env var can never quietly re-open the front door (same posture as `authSecret()`). To re-open, set
 * `SIGNUP_ENABLED=true` in Coolify and redeploy.
 *
 * This does NOT touch super-admin's own `createStore` — that is a different path, so we can still
 * onboard a merchant by hand while public signup is shut.
 */
export const signupOpen = () => /^(1|true|yes|on)$/i.test((process.env.SIGNUP_ENABLED ?? "").trim());

export class SignupClosedError extends Error {
  constructor() {
    super("Pendaftaran toko baru sedang ditutup sementara.");
    this.name = "SignupClosedError";
  }
}

/**
 * A rule about the input, refused AT THE BOUNDARY so both self-serve paths obey it.
 *
 * The length rules lived in `registerStore` only — so the GOOGLE path, which takes the store name
 * from the Google profile and never touches that function, enforced NOTHING: a one-character display
 * name created a one-character shop, and there was no upper bound anywhere on either column
 * (`text()`, no cap, straight into `stores.name`, `accounts.name` and the `platform_activity` line
 * the control plane reads).
 *
 * `message` is merchant-facing Indonesian, because `registerStore` returns it to the form.
 */
export class ProvisionInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProvisionInputError";
  }
}

/**
 * The email or the slug was taken BETWEEN our check and our INSERT.
 *
 * `emailTaken()` and `uniqueSlug()` are unlocked reads followed by a write, so two signups racing on
 * the same address (or the same shop name) both pass the check. Postgres refuses the second —
 * `users.email` and `stores.slug` are both `UNIQUE`, so the data is never wrong — but it surfaced as
 * an unhandled throw, i.e. a Next error digest, on a form that is otherwise careful to return a
 * sentence the person can act on. The constraint is the lock; this is how the lock reports itself.
 */
/** ADR 0019: the signup code is unknown, inactive or malformed. One sentence for all three (no oracle on WHY). */
export class SignupCodeError extends ProvisionInputError {
  constructor() {
    super(SIGNUP_CODE_UNKNOWN_MSG);
    this.name = "SignupCodeError";
  }
}

export class ProvisionConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProvisionConflictError";
  }
}

/**
 * Shown to the merchant, verbatim, on their own dashboard the moment they finish signing up — so it
 * is written to be read by someone who has done nothing wrong, and it says how long. It is also the
 * `suspended_reason` an operator sees in the queue.
 */
export const SIGNUP_PENDING_REASON =
  "Menunggu persetujuan tim TokoΦ — pendaftaran baru ditinjau dulu, biasanya dalam 1×24 jam.";

export const EMAIL_TAKEN_MSG = "Email sudah terdaftar. Silakan masuk.";
const SLUG_TAKEN_MSG = "Nama toko itu baru saja dipakai. Coba nama lain sedikit.";

/**
 * Constraint name → the sentence a person can act on.
 *
 * ⚠️ These strings come from the MIGRATIONS, not from `schema.ts` prose — drizzle derives
 * `<table>_<column>_unique` from a column-level `.unique()`. They are pinned by
 * `packages/db/src/provision-conflicts.test.ts`, which provokes BOTH violations against the real test
 * database, so a rename lands as a red test instead of as an unexplained 500 on the signup form.
 */
const CONFLICT_MESSAGES: Record<string, string> = {
  users_email_unique: EMAIL_TAKEN_MSG,
  stores_slug_unique: SLUG_TAKEN_MSG,
};

/** Create account + owner user + store (3-day trial) + membership + default location/settings/stats — ONE txn. */
export async function provisionStore(input: ProvisionInput): Promise<ProvisionResult> {
  // THE boundary. Both self-serve paths — the /daftar form (registerStore) and the Google OAuth
  // callback — funnel through here, so closing the gate HERE closes both. Hiding the form would be
  // UX only: the server action and the OAuth callback would still happily create a store.
  if (!signupOpen()) throw new SignupClosedError();

  const email = input.email.toLowerCase().trim();
  const storeName = input.storeName.trim();
  const ownerName = input.ownerName.trim() || storeName;

  // Both bounds, at the boundary — see `ProvisionInputError`. The floor was in `registerStore` only
  // and the ceiling was nowhere.
  if (storeName.length < STORE_NAME_MIN) {
    throw new ProvisionInputError(`Nama toko minimal ${STORE_NAME_MIN} karakter.`);
  }
  if (storeName.length > NAME_MAX) throw new ProvisionInputError(`Nama toko maksimal ${NAME_MAX} karakter.`);
  if (ownerName.length > NAME_MAX) throw new ProvisionInputError(`Nama pemilik maksimal ${NAME_MAX} karakter.`);

  // The optional wizard fields are normalised and bounded HERE, at the boundary, for the same reason
  // the name rules moved here: the Google path does not go through the form either. A field that is
  // present but junk is refused; a field that is ABSENT is not an error — steps ②/③ are skippable.
  if (input.ownerPhone) {
    const phone = normalizePhone(input.ownerPhone);
    // Structure, not carrier — never a prefix list (AGENTS.md: a list would one day refuse a real
    // customer, silently and permanently).
    if (!phone) throw new ProvisionInputError("Nomor WhatsApp tidak valid. Contoh: 0812xxxxxxx.");
    input = { ...input, ownerPhone: phone };
  }
  if (input.senderAddress && input.senderAddress.trim().length < 10) {
    throw new ProvisionInputError("Alamat penjemputan terlalu pendek — tulis jalan, nomor, RT/RW.");
  }
  if (input.senderPostcode && !/^\d{5}$/.test(input.senderPostcode.trim())) {
    throw new ProvisionInputError("Kode pos harus 5 angka.");
  }
  // Shape first (cheap, no DB); whether it is a LIVE code is decided inside the transaction below.
  const signupCode = normalizeSignupCode(input.signupCode);
  if (signupCode === null) throw new SignupCodeError();

  const base = slugify(storeName) || slugify(email.split("@")[0]) || "toko";
  const slug = await uniqueSlug(base);
  const trialEndsAt = new Date(Date.now() + BILLING.TRIAL_DAYS * 86_400_000);

  let r: ProvisionResult;
  try {
    r = await insertTenant({ input, email, storeName, ownerName, slug, trialEndsAt, signupCode });
  } catch (e) {
    // The check-then-insert races, caught where the DB actually decides them.
    const constraint = uniqueViolationConstraint(e);
    if (constraint !== null) throw new ProvisionConflictError(CONFLICT_MESSAGES[constraint] ?? SLUG_TAKEN_MSG);
    throw e;
  }
  // Mengantar Partner Business API — ONLY for a store a Mengantar signup code put on Mengantar (ADR 0019;
  // a KiriminAja store gets no account and no row: "kalo Mengantar harus double register"). Queued here,
  // AFTER the commit, and never awaited on the provider: a Mengantar outage cannot fail or slow store
  // creation. ⚠️ The registration itself waits for the store's APPROVAL (`connectStoreMengantar` checks
  // `approved_at`): this door proves nothing about the email, and an account at Mengantar must not be
  // opened in a stranger's name. Consent is recorded only when the sentence was shown for this code;
  // otherwise the row waits for the owner's click (`awaiting_consent`). `enqueueMengantarConnect` checks
  // the store's provider again itself — this `if` only saves a read.
  if (r.shippingProvider === "mengantar") {
    await enqueueMengantarConnect(r.storeId, { source: "signup", actorUserId: input.mengantarConsent ? r.userId : null });
  }
  return r;
}

type InsertTenantArgs = {
  input: ProvisionInput;
  email: string;
  storeName: string;
  ownerName: string;
  slug: string;
  trialEndsAt: Date;
  /** Canonical code, or "" for none (already shape-checked). */
  signupCode: string;
};

async function insertTenant({
  input,
  email,
  storeName,
  ownerName,
  slug,
  trialEndsAt,
  signupCode,
}: InsertTenantArgs): Promise<ProvisionResult> {
  return db.transaction(async (tx) => {
    // ADR 0019 — the code is read INSIDE the transaction, `FOR SHARE`: an operator deactivating it at this
    // instant either waits for this signup or wins and this signup is refused — never a store created on a
    // code that was already off. Owner pool: `signup_codes` has RLS with no policy (0117).
    let shippingProvider: ShippingProvider = DEFAULT_SHIPPING_PROVIDER;
    if (signupCode) {
      const [code] = await tx
        .select({ provider: schema.signupCodes.shippingProvider })
        .from(schema.signupCodes)
        .where(and(eq(schema.signupCodes.code, signupCode), eq(schema.signupCodes.active, true)))
        .limit(1)
        .for("share");
      if (!code) throw new SignupCodeError();
      shippingProvider = code.provider === "mengantar" ? "mengantar" : DEFAULT_SHIPPING_PROVIDER;
    }
    const [acc] = await tx.insert(schema.accounts).values({ name: storeName }).returning();
    const [u] = input.userId
      ? [{ id: input.userId }]
      : await tx
          .insert(schema.users)
          .values({
            email,
            name: ownerName,
            passwordHash: input.passwordHash ?? null,
            authProvider: input.authProvider ?? "password",
            googleSub: input.googleSub ?? null,
          })
          .returning({ id: schema.users.id });
    const [st] = await tx
      .insert(schema.stores)
      .values({
        accountId: acc.id,
        name: storeName,
        slug,
        // 🟠 A SELF-SERVE STORE IS BORN LOCKED, PENDING REVIEW (0090).
        //
        // There is no email verification on the password path and no mailer in this repo to build
        // one with, so nothing here proves the person controls the address they typed
        // (`specs/docs/tasks/2026-08-05-signup-open-audit.md`). Handing out a live shop on that
        // basis is what makes squatting permanent — registering someone else's address blocks the
        // real owner, who is told only "Email sudah terdaftar" and has no self-service way back.
        // A human reviewing the queue is the cheapest thing that closes it, and the machinery
        // already exists: `suspendedAt` (0086) locks writes while leaving the storefront up.
        //
        // ⚠️ `approvedAt` stays NULL — that is what separates "nobody has looked yet" from
        // "an operator locked this for cause", and the merchant is shown different words for each.
        // Super-admin's own `createStore` does NOT come through here: an operator typing a
        // merchant in by hand has already vetted them, so that path stays instant.
        //
        // The 3-day trial starts now, not at approval. Approving is meant to take hours, and if it
        // takes longer the operator already has "Perpanjang trial" — a second clock keyed on
        // approval would be a new mechanism for a case an existing button covers. It also keeps the
        // subscription underneath in a clean `trial` state, so the billing cron cannot decide a
        // queued store is overdue and raise it an invoice.
        status: "suspended",
        suspendedAt: new Date(),
        suspendedReason: SIGNUP_PENDING_REASON,
        trialEndsAt,
        firstInvoicePaid: false,
        // ADR 0013 — a NEW store starts on the stable catalog id and therefore never pays the one-way
        // re-key that switching costs. The column defaults to 'handle' for stores that already exist
        // and may already have a catalog ingested somewhere; a store created now has none.
        catalogIdScheme: "number",
        // ADR 0019: from the signup code (default KiriminAja). Never from anything else the form posts.
        shippingProvider,
        signupCode: signupCode || null,
      })
      .returning();
    await tx.insert(schema.storeUsers).values({ storeId: st.id, userId: u.id, role: "owner", acceptedAt: new Date() });
    await tx.insert(schema.locations).values({ storeId: st.id, name: "Gudang Utama", isDefault: true });
    // Steps ②/③ land HERE, in the same transaction as the store itself — never as a follow-up write,
    // which the queued (read-only) store would refuse. `sender_kecamatan_id` is the field that makes
    // every future shipping quote real instead of a fuzzy match on the city name.
    await tx.insert(schema.storeSettings).values({
      storeId: st.id,
      senderName: ownerName,
      senderPhone: input.ownerPhone ?? null,
      senderAddress: input.senderAddress ?? null,
      senderKecamatanId: input.senderKecamatanId ?? null,
      senderKecamatanName: input.senderKecamatanName ?? null,
      senderKelurahanName: input.senderKelurahanName ?? null,
      senderPostcode: input.senderPostcode ?? null,
    });
    await tx
      .insert(schema.storePaymentMethods)
      .values({ storeId: st.id, method: "transfer", enabled: false })
      .onConflictDoNothing();
    await tx.insert(schema.storeStats).values({ storeId: st.id, gmvIdr: 0, ordersCount: 0, productsCount: 0 });
    await tx.insert(schema.platformActivity).values({
      kind: "signup",
      // The feed is the control plane's inbox — it has to say that something is WAITING, not merely
      // that something happened, or the queue is only discoverable by browsing the store list.
      text: `Toko baru "${storeName}" mendaftar (${email})${signupCode ? ` dengan kode ${signupCode} (penyedia pengiriman: ${shippingProvider})` : ""} — menunggu persetujuan`,
      storeId: st.id,
    });
    return { userId: u.id, storeId: st.id, role: "owner", email, name: ownerName, slug, shippingProvider };
  });
}
