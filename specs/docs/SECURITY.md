# Security Architecture

**What this document owns:** trust boundaries, identity/authorization, tenant isolation, transport,
secret and key handling, encryption at rest, abuse controls — and the gaps we know about and have
chosen to live with.

**What it does NOT own.** Findings live in `AUDIT-SUMMARY.md` and `tasks/OPEN.md`; this is the
standing shape, not a worklist. Compliance applicability (UU PDP, GDPR, SOC 2) is a **separate,
unwritten document** — deferred deliberately while the product is in beta. Nothing here is a
compliance determination.

Every claim below is labelled **Observed** (measured on a running system or read from code),
**Decision** (a deliberate choice, with its reason), or **Gap** (known and unfixed). An unlabelled
sentence is a bug in this document.

> **2026-12-01 update (ADR 0023 · SOM-5 / SOM-9):** Platform AutoLaris credentials serve TokoΦ subscription
> invoices only (never buyer orders), and all KiriminAja runtime code, webhook (`/api/public/kiriminaja/webhook`),
> stored secrets (wiped by migration `0132`), and env vars (`KIRIMINAJA_*`, `SHIPPING_PROVIDER`) have been
> removed (enforced by `packages/lib/src/no-kiriminaja-runtime.test.ts`). Per-store Mengantar seller keys are
> AES-256-GCM encrypted with `INTEGRATION_TOKEN_KEY` in `store_mengantar_accounts`.
>
> Last measured **2026-08-05** against `origin/main` and production. Re-verification commands are §11.

---

## 1. The surfaces, and what each one is trusted with

| surface | host | who reaches it | what it can do |
|---|---|---|---|
| Storefront | `<slug>.tokophi.com`, `toko.` | the public | read one tenant's catalog, write `checkout_sessions` |
| Seller (admin) | `app.tokophi.com` | a merchant's staff | everything inside ONE store |
| Super Admin | `rich.tokophi.com` | us | **every tenant**, billing, impersonation |
| Public API | `app.tokophi.com/api/public/**` | the public, no session | quote shipping, place orders, redeem vouchers, renew an expired payment instruction (one-order token), receive payment callbacks, receive the Mengantar partner webhook (0137, signed; a pull trigger only) |
| Landing | `tokophi.com` | the public | static, no DB |
| Seller MCP / OAuth (ADR 0024) | `app.tokophi.com/mcp`, `/oauth/{token,register,revoke}`, `/.well-known/oauth-*` — **DORMANT** (404) until `MCP_ISSUER` is set. Even then only stores listed in `MCP_STORES` may connect or be read (`mcpStoreOpen`, checked on the consent page, in its action, at `/oauth/token` and on every call; empty = none). The consent page `/oauth/authorize` is behind the Seller session (never exempt) | an AI assistant acting for ONE Seller, with an opaque bearer token | register a public OAuth client (`/oauth/register`, 10/h/IP, fail-closed), exchange a single-use PKCE-S256 code or rotate a refresh token (`/oauth/token`, 30/min/IP, fail-closed), revoke its own token (`/oauth/revoke`, 30/min/IP, fail-closed, always 200). A grant is minted only by a signed-in Owner/Admin (`mcp:connect`) on the consent page — never from an impersonation session — with scopes ⊆ the role. A CIMD client (`client_id` = https URL) is fetched by the consent page only: dotted DNS name, no IP literal, default port; the socket's own `lookup` refuses unless every resolved address is public (special-use ranges incl. link-local where the cloud metadata service lives, CGNAT, ULA, mapped/6to4/NAT64), so check and connect use the same address; no redirects, 5 KB, 5 s; 20 fetches/min per Seller. `/mcp` (MCP-4): bearer → `resolveMcpPrincipal` on the owner pool (store + role from the rows on every call; refuses a removed member, a role without `mcp:connect`, a password changed at/after the grant, a revoked/expired/refresh/foreign-audience token), foreign `Origin` 403, 64 KB body, 60/min + 2000/day per grant (fail-closed buckets); every tool body runs in `mcpGate` (role ∧ grant scope → `withTenant(token store)`); enrolling 2FA revokes the person's grants. Token secrets: sha256 only, in RLS-on-no-policy tables; every grant/revoke writes `platform_activity` |
| Akun TokoΦ (buyer account, ADR 0016) | `account.tokophi.com` — **not deployed yet**; compose service ready (BUYER-ACCOUNT-DEPLOY) and CLOSED until a Google client is set: every path answers one 503 page before any cookie or DB read (`apps/account/src/lib/availability.ts`). Host trust = `security.allowedDomains` (account.tokophi.com, https) for Astro's origin check | a buyer, signed in with Google | read ONLY the orders that buyer claimed (token + consent), unlink a store, close the account. Cross-tenant by design, owner connection, every statement keyed `buyer_id` |

**Observed:** the Public API is the only unauthenticated *write* surface in the product while Seller MCP is dormant; once `MCP_ISSUER` is set, `/oauth/register` also writes without a session (a client row that grants nothing until a Seller consents). It is served
by the admin app rather than the storefront **(Decision)** so the platform's KiriminAja and AutoLaris
credentials never enter the storefront container.

**Observed (SHIP-MENGANTAR, 2026-11-12):** the second shipping provider adds two OUTBOUND trust
boundaries, both crossed only from server code in `admin`, `super-admin` and the cron/ops processes —
nothing under `apps/storefront`, `apps/landing` or any client component imports a Mengantar module:
- **Partner API** (TokoΦ as Mengantar's partner, one credential per env) — opens and manages one Mengantar
  *seller* account per store. Requests are signed (`partner-id` + `timestamp` + `signature`, a SHA-256 over
  method, path, body, timestamp and the secret — `signPartnerRequest`, `packages/lib/src/mengantar-partner.ts`);
  the secret itself is never sent.
- **Public API, with the STORE'S OWN seller key** — quote, book, cancel, pay, track. There is no platform
  key: every call takes the `cfg` that `openStoreMengantar` (`packages/db/src/mengantar-account.ts`)
  decrypted for that store, and an existing shipment reopens only the account that booked it
  (`mg_env` + `mg_seller_id`; another env or seller is refused, never handed the current key).
- **Decision (D16, superseded by 0137 on 2026-12-13):** the per-SELLER webhook route stayed removed
  (per-seller webhook secrets could only be set by the seller), but since 0137 there IS one inbound Mengantar
  route: the PARTNER webhook `/api/public/mengantar/webhook` (one URL + one Webhook Secret per env, owner-set),
  a signed pull trigger only — see "Observed (0137)" below. Polling from the `cron-tracking` sidecar stays the
  reconciliation path. The public routes under `app/api/public/**` are still the only unauthenticated write surface.
- **`/api/public/pay/retry` ("Bayar ulang", PAY-RETRY, 2026-11-13) — the fifth shopper route.** It
  creates a payment instruction for an EXISTING prepaid order, so it is authorised by a **one-order
  secret**, never by the order number (printed on labels, quoted in chats): 256 random bits minted by
  `/api/public/order`, returned once in that response, held in the checkout browser's `localStorage`;
  only `sha256` is stored (`orders.pay_token_hash`). Wrong token, unknown order, another store, COD and
  pre-0118 orders all get the SAME 404 (no existence oracle). Body through `readPublicBody`, 6/min per
  IP, CORS, provider text never in the response (ADR 0004), at most 5 instructions per order, and the
  decision is taken under the order's row lock so an order never holds two live bills. Worst case for
  a leaked token: someone renews THAT order's bill for the same amount to the same shop — it cannot
  move money, change the amount, or touch another order.

**Observed (KEL-001, ADR 0021 — pending merge on `feat/kelola-plugin-v2`): outbound shopper-PII egress to
`kelolatim.com`, per store, only when that store's OWNER switched it on.** The Kelola CRM plugin POSTs each
eligible order (shopper name, WhatsApp, full address, items, totals) and — opt-in — abandoned checkouts with a
phone to Kelola, from server code in `admin` only (the post-commit `after()` in `/api/public/order` and the
`cron-plugins` sidecar). Boundaries:
- **Who can open it:** `plugins:manage`, OWNER ONLY (not `integrations:write`, which `advertiser` holds);
  classified in `rbac-census.test.ts` with an every-role sweep. The Seller screen carries the UU PDP
  processor disclosure; the storefront privacy page still needs a processor line (owner sign-off, open).
- **Where it can go:** the webhook URL is pinned to `https://kelolatim.com/api/public/toko/order/<token>`
  exactly — https, no port, no userinfo, no subdomain, no fragment (`normalizeKelolaWebhookUrl`; 12 refused
  shapes in `wire.test.ts`, incl. private/loopback IPs and `admin:3000`). An open host would be SSRF from inside
  the admin container plus a PII exfiltration path. A new Kelola origin is a code change.
- **When it flows:** only while the plugin is **Aktif AND connected** (`enabled`, `connected_at`, no
  `broken_at`). **Nonaktif stops both legs immediately**, and what arrives while off is never back-filled on
  re-activation (spec §4.9) — the seller's "off" is consent withdrawn for those orders. Dormant stores: zero
  outbound requests, one indexed read per order. Prepaid orders only once paid; never `batal`/`retur`; 7-day window.
- **What comes back:** nothing is consumed (no inbound Kelola route in v1); Kelola's response text stays
  seller-side and token-redacted (`@tokophi/lib/redact`) in logs and `plugin_kelola_*.last_error`; it never
  reaches a shopper (ADR 0004 pattern). "Kelola" is a seller-chosen integration: named on Seller screens,
  never on shopper surfaces (`provider-label.test.ts` scope). No plugin path writes `orders`
  (`lib/plugins/no-order-writes.test.ts`).

---

## 2. Identity

- **Observed.** Passwords are **scrypt**, stored `salt:hash` (`apps/admin/lib/auth.ts`). Comparison is
  `timingSafeEqual`.
- **Observed.** Sessions are **jose JWT in an httpOnly cookie**, 7 days, signed with `AUTH_SECRET`.
- **Observed.** All **seven** session-cookie writers go through `@tokophi/lib/session-cookie`:
  `httpOnly · sameSite=lax · path=/ · secure` (secure = `NODE_ENV === "production"`, verified `true`
  inside the running container). Guarded by a repo-wide sink scan that fails on a hand-written options
  object.
- **Decision.** Generated passwords are **60 bits** over a 32-symbol Crockford alphabet, one
  implementation in `@tokophi/lib/password`. `password.test.ts` measures the generator's real
  min-entropy and fails under 48 bits.
- **Decision (ADR 0016).** Buyers have **no password** — Google sign-in only (a dev-only email sign-in is
  404 in a production build). Their session is a host-only `tphi_account` cookie on the account origin
  carrying a `buyer_sessions` id; the row decides every request. It is signed with a key **derived** from
  `AUTH_SECRET` (HMAC, fixed label) and requires audience `tokophi-account`, so a Seller/Super Admin token
  never verifies as a buyer session and vice versa (`apps/account/src/lib/account-lib.test.ts`).
- **Observed.** A password change **revokes every other session** (`@tokophi/lib/session-revocation`,
  migrations 0087/0088) — one implementation shared by merchant and platform sides.

> ### 🔴 Second factor (TOTP) — Seller and Super Admin, one implementation (0139, 2026-12-20)
> `@tokophi/db/second-factor` is the ONE place a code is accepted (`consumeSecondFactor`), for
> `users` and `platform_admins` alike:
> - **No replay.** A code is accepted only if its 30-second step is NEWER than `totp_last_step`, by a
>   compare-and-swap in the UPDATE's WHERE. Before 0139 a code worked again for its whole ±1-step
>   window (~90 s), and the enrolment code itself could sign in.
> - **Recovery codes.** Ten single-use codes (50 bits each), shown once; only their sha256 is stored
>   (`totp_recovery_hashes`) and one is removed in the same statement that checks it.
> - **Secret sealed at rest** with the integration cipher (§7), AAD scope `totp:<surface>:<id>`, so a
>   blob copied onto another account does not open. A plaintext secret is REFUSED (it neither signs in
>   nor confirms an enrolment; production held zero enabled plaintext rows when this changed, measured
>   2026-12-20). Enrolment refuses when `INTEGRATION_TOKEN_KEY` is missing.
> - **A session must carry the proof, not only the account** (review 2026-12-20). A sign-in that
>   verified a code writes `mfa: true` into the signed session; `sessionHoldsSecondFactor`
>   (`@tokophi/lib/second-factor`) makes `getSession` / `resolvePlatformSession` refuse any session
>   without it once the account has 2FA on. Enrolling therefore ENDS every session opened with the
>   password alone, and the enrolling tab is re-issued one with `mfa`. Impersonated Seller sessions are
>   exempt (their proof is the operator's single-use grant) and cannot change 2FA settings at all.
> - **Settings that check a code** (confirm, disable, regenerate) run under a per-account cap of 5 per
>   15 minutes, and disable/regenerate verify and write inside one transaction holding the row
>   `FOR UPDATE`, so the factor that is proved is the factor that is changed.
> - **Constant-time TOTP match** across the whole ±1 window; query errors in the 2FA module are logged
>   as operation + Postgres code only (drizzle errors carry bound parameters).
> - **Google sign-in no longer skips it.** The Seller's Google callback minted the session directly,
>   so 2FA did nothing for anyone holding the account's Google login (exposure depends on Google
>   sign-in being configured for that environment; not re-checked for production). It now issues a 5-minute pending token signed with a key DERIVED from
>   `AUTH_SECRET` (never verifies as a session) and `completeSecondFactor` mints the session only after
>   a code. Guard: `apps/admin/lib/google-second-factor.test.ts`.
> - **Owner operators must enrol.** `mustEnrolTwoFactor` (`apps/super-admin/lib/two-factor-policy.ts`):
>   `platformRouteGate` sends such an owner to `/keamanan` and `platformGate` refuses every action, so
>   the redirect is UX and the gate is the boundary. `admin`/`support` may enrol and are then held to it.
> - Wrong codes count on the same failure streak as wrong passwords on both doors (`failed-login.test.ts`).
> - **"Daftar dengan Google" cannot open a store on a 2FA account** that lost its memberships — the
>   callback reads `users.totp_enabled` on its own, not through the membership join, and refuses.
>
> **Gap.** First enrolment is a trust-on-first-use moment: whoever holds an owner's password before the
> owner enrols can enrol their own authenticator. Enrol each owner right after this ships.
> **Seller password reset by email** (0145, `apps/admin/lib/password-reset.ts`):
> - 256-bit token, only its sha256 stored, 30 minutes, single use; a newer request or any other password change kills it.
> - Caps per hour: 10 requests per IP, 3 per address, 20 set attempts per IP.
> - The answer is the same for a known and an unknown address, and the lookup runs after the response.
> - The token rides in the URL fragment (`#t=`), so no access log or Referer can hold it; the page scrubs it from the address bar.
> - The link's origin comes from `ADMIN_URL`, never the Host header. A reset signs nobody in, ends every session, and leaves 2FA on.
>
> The affiliate reset link (0136) carries its token in the fragment the same way.
> **Gap.** Affiliate accounts (`apps/affiliate`) have no second factor yet (planned as a follow-up).
> **Operator "Reset 2FA"** (2026-12-22): `resetStoreUser2fa` and `resetPlatformAdmin2fa` clear a lost factor.
> OWNER rank, never the operator's own row, the audit line in the same transaction, and the account holder is emailed.
> **Notice emails** (`@tokophi/lib/security-notice`, 2026-12-22): a password, 2FA, recovery-code or login-email change
> emails the account holder on Seller, Super Admin and affiliate accounts. An email change is announced to the OLD
> address. Best effort: a mail failure never blocks the change, and the message carries no link.

> ### 🔴 The operator's rank is re-read from `platform_admins` on every request. Never from the cookie.
> **Observed, driven against a live server 2026-08-03:** with the JWT held constant, an operator
> demoted to `support`, one whose row was **deleted**, and one whose password had been **rotated** all
> still minted new platform operators. The merchant side had re-read `store_users` since day one; the
> control plane — which reaches every tenant — was the weaker half. Fixed in `platform-session.ts`.

**A Seller session is a row** (0150, `apps/admin/lib/session-store.ts`). Every sign-in writes `user_sessions` and the cookie
carries its id; `getSession` refuses a missing or revoked row. `/akun/keamanan` lists connected devices and the sign-in
history, and can end one device or all others. Signing out ends the row too. Only the person sees their list, never an
impersonating operator. Rows hold IP, country and browser, and are deleted 90 days after they expire. Cookies from before
0150 work until they expire and are ended by "Keluarkan yang lain". Failed attempts are not in this list. Super Admin
has no such list yet.

**Spent links are deleted.** The billing cron removes password-reset and impersonation rows older than 30 days
(`apps/admin/lib/link-retention.ts`).

**Failed sign-ins are audited per burst, not per attempt.** `recordFailedLogin` counts a streak per account and
writes one `platform_activity` row at 5, 25 and 125 failures; the door refuses at 25 (§9). A single wrong
password leaves no row. **Gap:** nothing alerts a person; the rows have to be read.

---

## 3. Authorization

- **Observed.** Every mutating merchant action begins with `await requireCapability("<cap>")`
  (`apps/admin/lib/rbac.ts`). The UI's `useCan` is convenience, never the boundary.
- **Observed.** The role→capability matrix is `lib/rbac-policy.ts`. `admin` is derived by
  **subtraction** from `ALL_CAPABILITIES`, so a new owner-only capability leaks to Admin unless
  excluded explicitly. **`rbac-census.test.ts` pins the class**: a `Record<Capability, …>` that fails
  `tsc` *and* vitest until someone classifies the new capability.
- **Observed.** Super Admin has its own ladder — `support` 1 < `admin` 2 < `owner` 3
  (`platform-rank.ts`, pure, no DB import). An unknown role scores **0**: fail closed.
- **Decision.** Handing over a merchant's account is **owner-rank on every route that reaches it**.
  `resetStoreUserPassword` once ran at rank 2 and looked its target up by `userId` alone — no store
  filter — so a rank-2 operator could reset any user on the platform.

---

- **Role read gates** (2026-12-22, `apps/admin/lib/read-gate.tsx`). Pesanan needs `orders:read`, Pelanggan and CRM
  `customers:read`, Keuangan and its CSV `finance:read`. The page refuses before it queries, so a role without the
  capability receives no buyer data. Sidebar, search, notifications and the dashboard's order lists follow the same
  rule. Dashboard sales totals, Analitik and the `/affiliate` page stay visible to every role.
- **A store user's password** can be reset by an `admin` operator only while that user owns no store at all; accounts
  are global, so owning ANY store makes it owner-rank.

## 4. Tenant isolation

- **Decision (ADR 0016, BUYER-ACCOUNT-P1, 2026-11-14).** The buyer account is the first surface that
  holds ONE person's relationship with SEVERAL tenants. Isolation is layered: `buyer_accounts` and
  `buyer_sessions` have RLS enabled with **no policy** (every Seller path, as `tokophi_app`, reads zero
  rows — no email, name or device can reach a merchant even through a deliberate join);
  `buyer_order_claims` and `buyer_store_links` carry `store_id` + `tenant_isolation`, so a Seller sees
  only "connected / saved" facts of ITS customers and cannot write into another store. The account app
  reads on the owner connection with `buyer_id = <me>` on the claim AND an active link of the same buyer
  and store. **Observed:** `apps/admin/lib/data/customers-account.test.ts` (one buyer, two stores, under
  RLS; red when the claims policy is opened or `buyer_accounts` gets a permissive policy) and
  `apps/account/src/data/buyer-data.test.ts` (red when the buyer predicate is dropped). **Decision:**
  nothing is matched by phone or email — possession of the order's claim token is the proof.

- **Observed, re-verified on production 2026-08-05 (`npm run verify-rls`):** RLS is enabled on
  **51 of 52** store-scoped tables. The one exception is `platform_activity` — the platform's own
  audit log, cross-tenant by design, written before a session exists.
- **Observed.** Merchant reads run inside `withCurrentTenant`, writes inside `withTenant`: a
  transaction that sets `app.store_id` and `SET LOCAL ROLE tokophi_app`, so tenant queries execute as
  a **non-owner** role with policies applied.
- **Observed (Task 4.12 / SEC-18, 2026-08-22).** `withTenant` now runs on its **own pool** (`appDb`,
  from `APP_DATABASE_URL`) wherever `DATABASE_RUNTIME_ROLE=app`, so the restriction is a property of
  the *connection* rather than of the last statement anyone ran on it — `SET LOCAL ROLE` does not
  survive a `RESET ROLE`, and says nothing about a connection that is a superuser to begin with.
  `@tokophi/db` proves the role against `pg_roles` (`current_user` **and** `session_user`: no
  superuser, no BYPASSRLS, and able to assume `tokophi_app`) **once per process, before the first
  tenant query**, and `process.exit(1)`s if it cannot. There is no owner fallback: the label used to
  resolve to `DATABASE_URL` when `APP_DATABASE_URL` was absent, which is how every app service ran as
  `rolsuper = t, rolbypassrls = t` while claiming to be restricted.
- **Decision.** Auth, Super Admin and the storefront stay on the owner connection — there is no
  session/tenant yet, the surface is deliberately cross-tenant, or the read is Host-resolved catalog.
  ⚠️ **This is now MEASURED, not merely chosen.** All 50 policies are `TO PUBLIC`, so they apply to
  any role without BYPASSRLS; with no `app.store_id` GUC, `app_current_store_id()` is NULL and every
  policed table returns nothing. On production as `tokophi_app`: `stores` **0**, `store_users` **0**,
  `products` **0** (owner sees 14 / 13 / 78) — RLS filtering, not a missing grant. Moving those
  surfaces onto the restricted role would delete the login page, 404 every shop and empty the control
  plane. Super Admin and the storefront have **zero** `withTenant` call sites and are therefore
  declared `DATABASE_RUNTIME_ROLE: owner`; admin is `app`.
- 🔴 **`FORCE ROW LEVEL SECURITY` IS NOT THE MISSING HARDENING — MEASURED ON PRODUCTION 2026-08-22, AND
  IT IS THE WRONG CHANGE FOR THIS DESIGN.** It has been carried as an open owner decision ("0 of 54
  tables are forced") since Task 4.12's preflight. It is now closed by measurement, in a rolled-back
  transaction against a scratch table so no real table was touched:

  | owner of the table | RLS | rows the OWNER sees through a `USING (false)` policy |
  |---|---|---|
  | `tokophi` (**superuser**, owns all 81 tables) | enabled | **1** — bypassed |
  | `tokophi` (**superuser**) | enabled **+ FORCED** | **1** — still bypassed |
  | a non-superuser role | enabled | 1 — owner bypass |
  | a non-superuser role | enabled **+ FORCED** | **0** — bound at last |

  Two conclusions, and they point the same way:
  1. **Today it would change nothing.** PostgreSQL lets a superuser bypass row security
     *unconditionally*; `FORCE` binds a table's OWNER, and cannot bind a superuser. Applying it to 54
     tables would produce a migration, a changelog line and the appearance of a closed gap, with
     identical behaviour — the exact shape of defect this document exists to catch (see the
     `DATABASE_RUNTIME_ROLE=app` label that was true of nothing for months).
  2. **The day the owner is demoted, it would be an outage.** Auth's pre-session read, the
     storefront's Host resolution and every Super Admin read are cross-tenant **by design** and run on
     the owner connection. Forced, they return 0 rows — the same failure measured for `tokophi_app`
     two bullets up.

  **What would actually reduce privilege** is demoting `tokophi` from `rolsuper` while leaving the
  tables *unforced*: owner-bypass keeps those three paths alive, and the connection loses superuser
  powers (server-side file access, role management, DDL beyond its own objects). ⚠️ **Prerequisite,
  measured the same day:** `tokophi` holds **no membership** in `tokophi_app` (`pg_auth_members`: 0
  rows) — `SET ROLE tokophi_app` succeeds today *only* because superuser may assume any role. Demoting
  without `GRANT tokophi_app TO tokophi` breaks anything still doing that. The only installed
  extension is `plpgsql` and `app_current_store_id()` is **not** `SECURITY DEFINER`, so neither blocks
  the demotion; the open question is whether the deploy-time `migrate`/`seed` chain needs superuser for
  any statement it runs. **Not attempted here — it is a deploy-path change, not a migration.**
- ⚠️ **`stores` is keyed by `id`, not `store_id`**, so `verify-rls` structurally could not see it.
  That blind spot leaked two merchants' data until `0058` added an id-based policy. **The `WHERE` is
  the rule; the policy is only the net.**
- 🔴 **The child-table rule.** 11–12 store-scoped tables have no `store_id` and no RLS, and
  `tokophi_app` holds full DML on them. Before any write, every id the row is keyed on must have been
  read back from an RLS-protected table **inside the same transaction**. This class has produced
  **five** shipped cross-tenant bugs.

**Gap (N16).** `0012_tenant_rls.sql` grants `tokophi_app` full DML on *all* tables and there is no
`REVOKE`; the `stores` policy is `FOR ALL`, so a tenant can UPDATE its own `comped`/`status`. Needs an
architecture decision before the PostgREST cutover.

---

## 5. Transport and edge

> ### 🔴 THIS SECTION DESCRIBED ONE ZONE. THERE ARE TWO, AND THE OTHER ONE CARRIES THE SHOPPERS.
> Corrected 2026-08-07. `tokophi.id` is a **separate** Cloudflare zone (`4ba39c04…`) and it is where
> merchant storefronts serve — `<slug>.tokophi.com` 301s to `<slug>.tokophi.id`. The platform surfaces
> go the other way: `app.tokophi.id` / `rich.tokophi.id` 301 **to `.com`**. Everything below is `.com`.
>
> | | `tokophi.com` | `tokophi.id` |
> |---|---|---|
> | HSTS | `31536000; includeSubDomains` | `31536000; includeSubDomains` ✅ 2026-08-07 |
> | `ssl` | `strict` | `strict` ✅ 2026-08-07 |
> | `min_tls_version` | 1.2 | **1.0** — open, T-4 (a compatibility call, not a pure security one) |
> | origin certificate | `*.tokophi.com` + `tokophi.com` | `*.tokophi.id` + `tokophi.id` ✅ 2026-08-07 |
>
> ⚠️ **How `.id` came to be weaker, because the shape is worth remembering.** Traefik serves ONE
> `defaultCertificate` to any host without its own — that is what gives every `<slug>` TLS, since Let's
> Encrypt cannot wildcard over HTTP-01. That default was `.com`-only, so `.id` hosts were handed a
> certificate for the wrong name, and Cloudflare accepted it purely because `.id` ran `ssl: full`, which
> does not validate the origin. `full` was **load-bearing**, not laziness: `strict` could not have worked.
> Fixed by issuing a SECOND Origin CA certificate for the `.id` names and adding it to Traefik's list —
> the default is still `.com`, so nothing that already worked depended on the change. `T-3` has the order.


- **Observed 2026-08-05.** All six DNS records are **Cloudflare-proxied**; none DNS-only, no MX. That
  is a standing requirement — the wildcard's TLS is a Cloudflare **Origin CA** cert that browsers do
  not trust directly.
- **Observed.** `ssl = strict` · `min_tls_version = 1.2` · `always_use_https = on`.
- **Observed.** **HSTS `max-age=31536000; includeSubDomains`**, `preload` **off**, verified on all six
  hosts including a tenant subdomain.
- 🔴 **Decision with a consequence that outlives the setting.** HSTS cannot be withdrawn early:
  disabling it stops us *sending* the header but does not reach a browser that already holds one,
  which refuses `http://` for this domain and every subdomain for up to a year from its last visit.
- ✅ **SETTLED 2026-08-22 (owner) — the merchant's own domain carries it too, at a year.** Custom
  hostnames are wired, and the header is emitted **at the origin** by the Traefik middleware
  `tokophi-custom-hsts` (`/data/coolify/proxy/dynamic/tokophi-custom-domains.yaml`), not by the zone:
  whether Cloudflare's zone-level HSTS reaches SaaS custom-hostname traffic is undocumented, so the
  origin header is the certain one. It walked the same ladder `.com` and `.id` did — live at `86400`
  from 2026-08-11, raised to `31536000` on 2026-08-22 after eleven quiet days, hot-reload, no deploy.
  Measured immediately after on all four hosts: `taniniaga.com` 200, `www.taniniaga.com` 301,
  `beautyinu.co` 200, `www.beautyinu.co` 301 — every one `max-age=31536000; includeSubDomains`.
  `preload` stays **off**.
  🔴 **What the merchant is now signed up to, stated plainly:** `includeSubDomains` at a year means
  every subdomain of their domain is pinned to https in any browser that has visited, including
  subdomains TokoΦ does not serve, and it survives them leaving the platform — a browser that holds
  the pin refuses `http://` there for up to a year from its last visit. Certs are Cloudflare-managed
  and auto-renew, so the pin is safe to honour while the domain is with us. **Say this to a merchant
  before attaching their domain, not after.**
  ⚠️ The middleware attaches **per router**, so every future `Host()` block must list
  `tokophi-custom-hsts` or that domain ships bare and nothing reports it.

- **Response headers from the origin** (2026-12-22). Every surface sends `nosniff`, a `Referrer-Policy` and an ENFORCED
  `base-uri 'self'; object-src 'none'`; every surface except the storefront also refuses framing. The storefront
  leaves `/lp/<slug>` out, because that page is raw merchant HTML. The full script policy is still report-only.
  Guard: `test/security-headers.test.ts`.

---

## 6. Secrets and key management

- **Decision — fail closed.** `AUTH_SECRET` missing or weak in production **throws**
  (`@tokophi/lib/secret`). The throw is **lazy**, at first use rather than module load, because
  `next build` runs with `NODE_ENV=production` but without runtime env.
- **Decision (Task 8.33, 2026-09-17) — provider credentials are MANAGED FROM SUPER ADMIN and stored
  ENCRYPTED; the container env is the fallback.** KiriminAja (one key per environment) and AutoLaris
  live in `shipping_aggregator.sandbox_key_enc` / `production_key_enc` and
  `platform_payment_gateways.credentials_enc` (migration 0111), AES-256-GCM under
  `INTEGRATION_TOKEN_KEY` with the column as GCM scope (`provider:kiriminaja:<env>`,
  `provider:autolaris:key`) — a blob moved between columns does not decrypt. **Precedence: DB row >
  env var** (`@tokophi/lib/provider-config`, one resolver, cached in-process for 60 s and
  invalidated by the writers), so a deploy that never opened the card keeps reading
  `KIRIMINAJA_API_KEY` / `KIRIMINAJA_ENV` / `AUTOLARIS_API_KEY` exactly as before. The keys are
  never in the repo and never returned to a browser: the card shows `maskKey()` — the last four
  characters — and the last successful test time; `api/health/env` reports only the SOURCE
  (`db` / `env` / `none`) per key. Writing a key or flipping `active_env` is **owner rank**
  (`saveProviderCredentials`, `setProviderEnv`), audited to `platform_activity` with the operator's
  e-mail and the masked tail, and both REFUSE unless the key just passed a live test against the
  environment it is for — so a stored key is always one that worked, and the environment can only
  move onto a proven key (N35: a sandbox booking is shaped like a production one, so a switch onto
  a dead key would look healthy). Pinned by `packages/lib/src/provider-config.test.ts` and
  `apps/super-admin/lib/provider-credentials.test.ts` (five mutations, five reds).
- **Decision (SHIP-MENGANTAR, 0116) — Mengantar has two kinds of credential, and neither is a platform
  shipping key.**
  - **The Partner credential, one per environment** (owner O1: swappable, not hard-coded):
    `shipping_provider_config.mengantar_{sandbox,production}_partner_secret_enc`, GCM scope
    `provider:mengantar:partner:<env>`; env `MENGANTAR_PARTNER_ID` / `_SECRET` are the fallback, read as a
    PAIR, and a slot of the other env is never read (`resolveMengantar`). Saving it and flipping the
    shipping switch are **owner rank** (`saveMengantarPartner`, `setShippingProvider`), audited with the
    masked tail. ⚠️ Unlike KiriminAja, a Partner credential for an env with NO known Partner origin
    (production today) is stored **untested** and the audit line says so — there is nothing to probe it
    against. A probe that runs and fails stores nothing.
  - **A seller key per store** (`store_mengantar_accounts.api_key_enc`, RLS on `store_id`), fetched from
    the Partner API at registration and **never shown to anyone** — the card shows `key_hint` only, and
    there is no key field anywhere in the product (D13: no bring-your-own-key). Rotation = the system
    regenerates once (store owner via `settings:write`, or Super Admin owner rank); a lost regenerate
    answer is recovered with get-key, never a second regenerate.
  - 🔴 **The seller key travels in the URL PATH** (`{base}/api/public/{key}/…`). So: origins are a FIXED
    per-env table (`MENGANTAR_ORIGINS`, no host override — an arbitrary host would receive every store's
    key); every message the client throws or returns passes through `redactKey()` (raw AND URL-encoded);
    no original error is attached as `cause`; the estimate cache key carries a SHA-256 fingerprint of the
    key, never the key; `packages/lib/src/mengantar.ts` is `server-only`. Never log a Mengantar URL.
  - **Consent is the owner's own act.** Registration refuses without a recorded `consented_at`
    (`awaiting_consent`): signup and the Seller "Hubungkan Mengantar" button record it (owner-only
    `settings:write`), and the button is **refused under impersonation** — an operator in "Buka Dashboard
    Seller" cannot agree to Mengantar's Terms for the merchant. Super Admin and the cron can queue a store,
    never register it without consent.
  - **Only a store set to Mengantar is registered (ADR 0019, 2026-11-13).** `stores.shipping_provider` is
    checked at the sink (`connectStoreMengantar`, enqueue, requeue, the retry sweep), so no caller can open a
    Mengantar account — and hand an owner's email and phone to the partner — for a store the platform did not
    put on Mengantar. Changing a store's provider and managing signup codes are Super Admin acts at ONE rank
    (`SHIPPING_PROVIDER_MIN_RANK`, owner), audited in `platform_activity`; the seller cannot choose.
  - **Signup codes are a selector on a public form, not a credential.** `/daftar` accepts an optional code
    (`?kode=` or typed). What a valid code buys: a self-serve store created on that code's provider — still
    locked until an operator approves it (0090), and no Mengantar account is registered before approval
    (D15) nor without the consent shown for that exact code. We rely on: (1) the signup door's own limit
    (`signup:admin:<ip>`, 5 / 10 min) for submissions; (2) `signup-code:admin:<ip>` (30 / 10 min) on the live
    check, which is a code-existence oracle by design; (3) one refusal sentence for unknown / inactive /
    malformed codes (no hint which); (4) codes being deactivatable at once (the signup transaction re-reads
    the code `FOR SHARE`). `signup_codes` has RLS with no policy (owner pool only). Known gap, same as every
    limit here: process-local decision, IP-keyed — the wall is Cloudflare. A code is not a secret and may
    appear in a URL. **Since ADR 0020 (2026-11-13) a code MAY also grant money**: its
    `discount_first_invoice_idr` (set by an owner-rank operator at creation, bounded below the monthly price)
    comes off the new store's FIRST paid subscription invoice, once. What a guessed or leaked discount code buys
    is therefore at most that one discount, on a store that must still be approved before it can trade — and it
    is priced ONLY inside `createSubscriptionInvoice` from the store's own `signup_code` (nothing the client
    sends can set it; at most one live discounted invoice per store is a DB constraint, 0119). A leaked code
    is deactivated at once; stores that already signed up with it keep their discount (owner-confirmable). Never
    make a code grant anything beyond the provider choice and this one first-invoice discount.
  - **Exception (owner O11, 2026-11-12):** `ops/mengantar-attach-own-key.ts` attaches an account the store
    owner already owns (production: the demo store only). The key comes from `secrets-env` at run time, is
    sealed exactly as a registered key, and is never printed; `partner_id` NULL marks the row so rotate /
    refresh never call the Partner API for it. An ops step, not a product feature.
- **Observed.** `packages/lib/src/no-published-credentials.test.ts` scans **every** app source for a
  credential printed on a shipped screen. It exists because both login pages once published a working
  account — and it was **four** sites, not the two visible `Dev:` lines: each email input's
  `defaultValue` named *which account to attack*.
- **Gap, procedural not code.** The seed now mints per-account passwords, but **the seed is not a
  migration**: deployments created earlier still hold the old credential until rotated by hand.
  Procedure: `tasks/2026-08-03-rotate-exposed-owners.md`. **Unrun** (N29).
- 🔴 **Decision (SEC-16, Task 4.13, 2026-08-21) — a reusable first-party secret never goes in a URL,
  and nothing here mints one any more.** Two credentials used to travel that way:
  - **`CRON_SECRET`** — all five compose sidecars sent `?secret=$CRON_SECRET` to the routes that
    suspend stores, raise invoices, cancel orders and restore stock across **every tenant**, and all
    six gated routes (five cron + `/api/health/env`) accepted it. It is now the `x-cron-secret`
    **header** only, in one shared gate (`apps/admin/lib/cron-auth.ts`); a request that supplies
    `?secret=` is refused **and logged**, so a caller left behind on the old shape is visible rather
    than merely 401. There was no vendor on this path — both ends are ours — so it is fully closed.
  - **`AUTOLARIS_CALLBACK_SECRET`** — `payCallbackUrl()` embedded the secret verbatim in every bill's
    `callback_url`. It now emits a **per-payment HMAC** over the `reff_id` (`?cb=<reff>.<sig>`), and
    `/api/public/pay/callback` binds that signature to the row it resolves, so a leaked callback URL
    authorises one payment instead of every payment on the platform.
- ⚠️ **Documented provider exception, the one SEC-16 allows for: the callback still ACCEPTS
  `?token=<secret>`.** AutoLaris echoes `callback_url` and attaches no headers of its own, so until
  the vendor confirms it can send `X-Callback-Token` (or its own signature — PROD_PLAN §7), refusing
  that parameter would 401 every genuine payment. It is unbound and therefore the weakest of the
  three transports; every use is logged as deprecated, and no new bill carries one. **Closing it is a
  vendor conversation, not a code change** — pinned as a knowingly-open door by
  `apps/admin/app/api/public/pay/callback/route.auth.test.ts`.

---

## 7. Encryption at rest

- **Observed.** There is **exactly one** at-rest cipher in the repo: `@tokophi/lib/crypto`
  (AES-256-GCM via `createCipheriv`; `apps/admin/lib/crypto.ts` re-exports it and carries the
  `server-only` guard), used for **CAPI tokens** in `store_tracking_channels` and, since Task 8.33,
  for the platform's own **provider keys** (§6). Both bind the ciphertext to its row/column through
  the GCM scope.
- **Observed (0116, 0137).** The same cipher seals the Mengantar **Partner secret** (scope
  `provider:mengantar:partner:<env>`), the partner **Webhook Secret** (scope `provider:mengantar:webhook:<env>`,
  a separate blob so one never decrypts as the other) and every store's Mengantar **seller key** under the scope
  `mengantar:<store>:<env>:<seller>:v<n>` (`mengantarKeyScope`) — a blob replayed into another store, env,
  seller or key version does not decrypt, and an undecryptable key fails CLOSED (`key_unreadable`: no
  cfg, the quote falls back to the default provider and a booking is refused). Registration is held
  (`configuration_blocked`) while `INTEGRATION_TOKEN_KEY` is unset rather than storing a key in clear.
  ⚠️ An ops script that seals a key (`ops/mengantar-attach-own-key.ts`) must run with the TARGET
  deployment's `INTEGRATION_TOKEN_KEY`, or it writes a blob the app cannot open.
- **Observed (KEL-001, pending merge).** The Kelola plugin seals `{webhook_url, webhook_secret}` TOGETHER in
  `store_plugins.secret_enc` (the URL path carries Kelola's store token, so the URL is a credential too) under
  scope `kelola:<store_id>:v<secret_v>` (`kelolaScope`) — a blob replayed into another store or an older version
  does not decrypt, and `secret_v` bumps on every accepted re-save. Nothing is stored unless Kelola accepted a
  signed test call; the browser only ever sees the masked URL. **Nonaktif keeps the sealed blob** (re-activation
  needs no re-typing); **"Hapus koneksi" deletes it** with the store's plugin rows. With `INTEGRATION_TOKEN_KEY`
  unset the connect form refuses to save rather than storing in clear.
- **Decision.** Its key is derived with **scrypt**, not a bare SHA-256, because the env var is allowed
  to be a human-chosen string; scrypt makes offline GPU cracking expensive. Derived once and cached.
- **Observed, and state it plainly:** everything else — orders, customer names, phone numbers,
  delivery addresses, bank details — is **plaintext in Postgres**, protected by database access
  control and disk, not by application-layer encryption. That is the normal posture for this
  architecture; it is written down so nobody assumes otherwise.

---

## 8. The public API boundary

- **Observed.** Bodies are read through `readPublicBody()`, never `req.json()` — which has **no size
  ceiling** in a Route Handler (measured: a **64 MB** body accepted, buffered and parsed). The cap
  counts the *stream*, not `Content-Length`, because a chunked upload declares none.
- **Body ceilings elsewhere** (2026-12-22). MCP and OAuth routes read through a streamed cap (`lib/mcp/http.ts`). The
  Astro servers refuse a body above 256 KB (storefront) or 64 KB (account, affiliate); the adapter default is 1 GB.
- **A paid callback is all or nothing** (2026-12-22). Marking the invoice paid and extending the store's period share one
  transaction, so a failure between them leaves the invoice open for the provider's retry.
- **Observed.** `items[]` is capped at **100** on the raw array. `/api/public/order` does four
  sequential DB round-trips per element: measured, 10.000 items = **50.498 index scans and 63,8 s in
  one request**.
- **Decision (ADR 0004).** A provider's own error text never reaches a shopper. It did — the
  aggregator answered *"kurir … tidak terdaftar di sistem kami"* in the first person on a merchant's
  checkout, and the gateway's `ket` went out as `payError`. The seller-facing path keeps the
  provider's words, because the merchant is who acts on them.
- **Decision.** There is deliberately **no bot gate** on these four routes. `isBot()` treats an empty
  User-Agent as a bot, and a privacy browser would have its order refused with nobody able to find
  out. Rate limit + caps are the floor; the wall is Cloudflare.
- **Observed (0137) — `/api/public/mengantar/webhook`, the Mengantar partner webhook.** Provider-facing, one
  URL for every seller TokoΦ registered. **The Webhook Secret is the only thing separating a genuine update from
  a forged one** (Mengantar publishes no source IPs), so: 404 while the server's env has no secret; body read
  through `readPublicBody` (16 KB cap on the stream); the secret comes from the 60 s provider cache
  (`getProviderRows`), so an unauthenticated request costs an HMAC and no DB read; HMAC-SHA256 of
  `${x-timestamp}.${raw body}` compared constant-time BEFORE a ±5-minute freshness check (replay); a delivery
  from the other environment is refused (`x-environment: sandbox` only on sandbox); a test delivery is verified
  and never acted on. **Even a validly signed body cannot write a status**: the route only triggers a PULL of
  the order it names — same env, same `mg_seller_id`, still live, and the body's `externalUserId` must be the
  one TokoΦ derives for that order's store — through the tracking writer with that store's own key. Worst case
  for a leaked secret is extra reads of orders the attacker can name, never a forged state.
  Secret at rest: AES-256-GCM, scope `provider:mengantar:webhook:<env>` (§7), owner-written, audited masked.
  Known gap: no rate limit on failed signatures (cost is one HMAC, no I/O).
- **Decision.** `storeSlug` in the body **is** the tenant selector here and is correct — these routes
  are served by `app.` while the shopper is on `<slug>.`, so the Host carries no tenant. Filed once as
  a cross-tenant bug; it is not one.

---

## 9. Abuse controls — every limit, with its real value

**Observed** (`git grep -oE 'rateLimit\(...'`, 2026-08-05):

| key | limit | window | what it protects |
|---|---|---|---|
| `login:admin:<ip>` | 15 | 1 min | merchant login, before the scrypt check |
| `login:platform:<ip>` | 10 | 1 min | **control-plane** login |
| `signup:admin:<ip>` | 5 | 10 min | store creation **and** the email-existence oracle |
| `signup-code:admin:<ip>` | 30 | 10 min | the `/daftar` signup-code check (ADR 0019) — a code-existence oracle; over the limit the form shows "checked at signup" and the boundary decides |
| `paycb:<ip>` | 60 | 1 min | payment callback |
| `tracking-retry:<storeId>` | 5 | 1 min | provider quota |
| `tracking-test:<storeId>:<channel>` | 10 | 1 min | provider quota |

| `order:<ip>` | 10 | 1 min | the only unauthenticated WRITE surface |
| `ongkir:<ip>` | 60 | 1 min | live courier quote (provider quota) |
| `promo:<ip>` | 30 | 1 min | voucher lookup |
| `chat:*:<ip>` / `chat:send:v:<visitor>` | see `LIMITS`, `apps/storefront/src/lib/chat.ts` | 1 min / 1 h / 10 min | shopper ⇄ merchant chat |
| order email (`PER_ADDRESS_PER_DAY`, `order-email.ts`) | 10 "diterima" per address | 24 h, all stores | anyone can type a stranger's email at checkout; counted from `order_emails`, not the shared counter |
| `loginfail:<surface>:<email>` | audit at 5/25/125… · **sign-in refused at 25** | 15 min idle | the per-ACCOUNT brake an edge rule cannot be |

Over-limit answers **429** with `Retry-After` in whole seconds (`rateLimited()`,
`apps/admin/lib/public-guard.ts`); the two login doors return a Bahasa
`"Terlalu banyak percobaan…"` from the server action instead, since they render, not respond.

✅ **THE COUNTER IS SHARED SINCE 2026-09-09** (Task 6.3 / NF-6, migration **0106**). It used to be an
in-process `Map` that reset on every redeploy and did not span replicas, and code had been written
here assuming otherwise. It is now one row per key in `rate_limit_counters`, bumped by a single
atomic `insert … on conflict do update … returning` — the read, the window roll and the increment
under one row lock, so two replicas cannot both observe the same count. It also no longer counts
**IPs only**: `loginfail:<surface>:<email>` is keyed on the account, which is the half a Cloudflare
rule could never do (the address lives in the POST body of a server action).

⚠️ **WHAT IS STILL TRUE.** The decision is served from a process-local cache and the shared count is
merged back **write-behind**, because every call site is `if (!rateLimit(...).ok)` and a synchronous
function cannot do I/O. Consequences, measured: the first call for a key on a freshly started
process is answered before the shared count is known — **one request per key per replica, where it
used to be the whole quota, on every deploy** — and a burst inside one round-trip can overshoot by
the number of requests in flight. `login:*` and `signup:*` fail **CLOSED** when the shared counter is
known-broken (they already need the database on the next line, so this adds no outage); `order`,
`ongkir`, `promo`, `paycb` and `chat` fail **OPEN**, because refusing a real shopper for a fault of
ours is the worse bug. The list is pinned by `packages/lib/src/rate-limit.test.ts`. Cloudflare Rate
Limiting remains the right OUTER wall — it absorbs volume before it costs a round-trip — and is a
recommendation this repository cannot implement (zone configuration).

---

## 10. Known gaps we are living with

| gap | why it is acceptable today | what would change that |
|---|---|---|
| **Script policy is report-only.** `base-uri`, `object-src` and (off the storefront) framing are enforced; `script-src` is not. | The storefront renders no third-party HTML except `/lp/<slug>` (below). | Clean reports over a period, plus nonces for the inline scripts. |
| **9 moderate advisories in production dependencies** (`npm audit --omit=dev`, 2026-12-22): `css-what` through `svgo` in Astro, `uuid` in `@measured/puck`. | npm offers only a downgrade of Astro or Puck. Both parse our own files, not visitor input. | An upstream release that carries the fix. |
| 🔴 **`/lp/<slug>` `set:html` EXECUTES.** A `<script>` in pasted landing HTML **runs**, on the shop's origin, on the page carrying the COD order form. No sanitizer, no CSP. | Gated behind `landing:html` — **owner only** — and the admin now says so truthfully instead of claiming scripts are stripped. | A staff-writable path to it, or a real sanitizer/CSP being cheap. ⚠️ **Do not "fix" with a regex stripper** — `onerror=`, `javascript:`, `<iframe srcdoc>` and SVG handlers are not `<script>`. |
| **No alert on failed sign-ins.** They are audited per burst (§2), but nobody is notified. | Small operator set, 60-bit mints, refusal at 25. | An alert channel. |
| **Write-behind rate limits.** The count is shared (0106) but the DECISION is served from a process-local cache one round-trip stale. | A redeploy now leaks one request per key per replica instead of a whole quota; production runs one replica per surface. | Making `rateLimit` async at its ~20 call sites, which turns the merge into a read-before-decide. |
| ✅ **N1 — CLOSED 2026-08-21 (Task 4.11 / SEC-10).** The URL carried a 2-minute session-shaped JWT: verified, never spent, so REUSABLE for its whole life from history, `Referer`, proxy logs or a pasted ticket — and the session it minted lasted 7 days with no operator marker on it. | The URL now carries a 256-bit **opaque** handle backed by `impersonation_grants` (0098), spent by one atomic `update … where consumed_at is null and expires_at > now()`. Replay/tamper/expiry all match zero rows. The session is **30 minutes** and carries the signed operator identity, which `requireCapability` writes into `platform_activity` on every gated write; `/impersonate/exit` ends it on demand. | It is closed — do not reopen it by putting any signed token back in a URL. `apps/admin/lib/impersonation.test.ts` fails if `jwtVerify` returns to the route or `signImpersonation` comes back. |
| **N16 — `tokophi_app` DML on platform tables.** | Enforced by app code today. | The PostgREST cutover. |
| **No compliance document.** | Beta; deferred deliberately. | Leaving beta, or the first real DSAR. |
| **Kelola plugin (pending merge): no storefront processor line yet, and post-push state is never synced.** A store that activates Kelola ships shopper PII to a processor; the Seller screen discloses it, the shopper-facing privacy page does not yet. Kelola is create-only, so an order cancelled after the push stays live there until CS closes it. | Opt-in per store, owner-only, dormant by default; one-way mirror that never writes `orders`. | Owner sign-off on the privacy line before the first store activates; a Kelola update endpoint or the deferred receiver (spec §4.6). |
| **Mengantar production Partner API not reachable (O2).** `MENGANTAR_ORIGINS.production.partner` is `null` and the host's egress IP is not yet confirmed on Mengantar's allow-list (DEPLOY.md § Mengantar), so no store can be registered in production; the stored production Partner credential (if any) is untested. | Every Partner call refuses before sending; stores without an account fall back to KiriminAja (D11). Production Mengantar today is one owner-attached account (O11). | Mengantar publishes the origin + allow-lists the IP → one-line code PR, then the DEPLOY.md runbook. |
| **Mengantar `idempotencyKey` not relied on in production.** It is sent on every booking, but a retry after an unreadable answer could still be a second parcel and a second wallet debit. | Every unreadable `POST /order` is `unknown` and blocks re-booking until an operator reconciles it — no blind retry exists. | Replay behaviour confirmed against production. |

---

## 11. How to re-verify this document

```bash
npm run verify-rls -w @tokophi/db          # tenant isolation, table count
npm test                                    # includes rbac-census, no-published-credentials, password entropy
git grep -oE 'rateLimit\(`[^`]+`, *[0-9]+, *[0-9_]+' -- apps/ packages/   # §9 table
for h in tokophi.com app.tokophi.com rich.tokophi.com toko.tokophi.com batiknusantara.tokophi.com; do
  curl -sI https://$h/ | grep -i strict-transport-security; done          # §5
```

Zone settings (`ssl`, `min_tls_version`, `always_use_https`, `security_header`) are read with the
Cloudflare API — procedure in `CLOUDFLARE-PERF.md` §4.

⚠️ **`verify-rls` and `verify-ledger` default to the LOCAL DEV database.** To check production, run
them where the credential already lives rather than exporting it:
the db-jobs image (`packages/db/Dockerfile`, used by `migrate`/`seed`; since OPS-3 the Seller image has no
`tsx`) with the admin container's `DATABASE_URL` passed by `--env-file` — exact command in
`specs/docs/rules/order-ledger.md` (`verify-ledger`).
