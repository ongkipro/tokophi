-- 0144 — Seller MCP: OAuth 2.1 clients, grants, authorization codes and opaque tokens (MCP-2, ADR 0024).
--
-- TokoΦ is its own authorization server for the Seller MCP endpoint (specs/docs/tasks/2026-12-20-seller-mcp-plan.md
-- §4.1). Tokens are OPAQUE: 256-bit random, only the sha256 is stored (the impersonation_grants /
-- affiliate_sessions / orders.pay_token_hash shape). Revocation is a stamp on a row, effective on the next call.
--
-- Two shapes, on purpose:
--   · `mcp_grants` is STORE-SCOPED: one grant = one store + one store user + one client, with the scopes the user
--     ticked on the consent screen. Standard `tenant_isolation`, so the Seller screen (Pengaturan → Asisten AI)
--     lists and revokes through `withTenant` like every other Seller read/write.
--   · `mcp_clients`, `mcp_auth_codes`, `mcp_tokens` are PLATFORM rows with RLS ENABLED and NO POLICY (the 0125
--     affiliate_sessions shape): the restricted `tokophi_app` role — every Seller path — sees ZERO rows, so no
--     Seller read can reach a token hash or a PKCE challenge even by mistake. The OAuth endpoints and
--     `resolveMcpPrincipal` run on the owner pool (no tenant exists before the token is resolved) and every
--     statement carries an explicit hash / id predicate.
--     Codes and tokens hang off a grant (ON DELETE CASCADE) and carry no store_id: they are never read under a
--     tenant, so the child-table rule (AGENTS.md) does not apply — the store comes from the grant, read in the
--     same owner-pool query that checks the grant is live.
--
-- Invariants held IN THE SCHEMA, not only in code a later edit can skip:
--   · one LIVE grant per (store, user, client) — re-consent updates the scopes of that row instead of minting a
--     second standing key (partial unique index, `where revoked_at is null`);
--   · a code is S256 only (PKCE plain is refused by OAuth 2.1), a token kind is access|refresh;
--   · every hash is unique, so a lookup by hash returns at most one row.
-- `role` is NOT stored on the grant: it is re-read from `store_users` on every call (plan §4.2), so a demotion
-- or a removed member takes effect on the next request.
--
-- All tables are new, constraints sit inline. Idempotent anyway (AGENTS.md): drizzle applies the whole pending
-- batch in ONE transaction, so one "already exists" would roll back every migration behind it.
create table if not exists "mcp_clients" (
  "id" uuid primary key default gen_random_uuid() not null,
  "client_id" text not null,
  "kind" text not null,
  "name" text not null,
  "redirect_uris" text[] not null,
  "created_at" timestamp with time zone default now() not null,
  "last_used_at" timestamp with time zone,
  constraint "mcp_clients_client_id_unique" unique ("client_id"),
  constraint "mcp_clients_kind_check" check ("kind" in ('cimd', 'dcr')),
  constraint "mcp_clients_redirect_uris_check" check (cardinality("redirect_uris") between 1 and 20)
);--> statement-breakpoint

create table if not exists "mcp_grants" (
  "id" uuid primary key default gen_random_uuid() not null,
  "store_id" uuid not null references "stores"("id") on delete cascade,
  "user_id" uuid not null references "users"("id") on delete cascade,
  "client_id" uuid not null references "mcp_clients"("id") on delete cascade,
  "scopes" text[] not null,
  "resource" text not null,
  "created_at" timestamp with time zone default now() not null,
  "last_used_at" timestamp with time zone,
  "revoked_at" timestamp with time zone,
  "revoked_by" uuid references "users"("id") on delete set null,
  "revoked_reason" text,
  constraint "mcp_grants_scopes_check" check (cardinality("scopes") >= 1),
  constraint "mcp_grants_revoked_reason_check" check (
    "revoked_reason" is null
    or "revoked_reason" in ('seller', 'platform', 'refresh_reuse', 'password_changed', 'member_removed', 'second_factor')
  ),
  constraint "mcp_grants_revoked_pair_check" check (("revoked_at" is null) = ("revoked_reason" is null))
);--> statement-breakpoint
create unique index if not exists "mcp_grants_one_live_per_client" on "mcp_grants" ("store_id", "user_id", "client_id")
  where "revoked_at" is null;--> statement-breakpoint
create index if not exists "mcp_grants_store_idx" on "mcp_grants" ("store_id");--> statement-breakpoint
create index if not exists "mcp_grants_user_idx" on "mcp_grants" ("user_id");--> statement-breakpoint
create index if not exists "mcp_grants_client_idx" on "mcp_grants" ("client_id");--> statement-breakpoint
create index if not exists "mcp_grants_revoked_by_idx" on "mcp_grants" ("revoked_by");--> statement-breakpoint

create table if not exists "mcp_auth_codes" (
  "id" uuid primary key default gen_random_uuid() not null,
  "code_hash" text not null,
  "grant_id" uuid not null references "mcp_grants"("id") on delete cascade,
  "code_challenge" text not null,
  "code_challenge_method" text default 'S256' not null,
  "redirect_uri" text not null,
  "created_at" timestamp with time zone default now() not null,
  "expires_at" timestamp with time zone not null,
  "used_at" timestamp with time zone,
  constraint "mcp_auth_codes_code_hash_unique" unique ("code_hash"),
  constraint "mcp_auth_codes_method_check" check ("code_challenge_method" = 'S256')
);--> statement-breakpoint
create index if not exists "mcp_auth_codes_grant_idx" on "mcp_auth_codes" ("grant_id");--> statement-breakpoint

create table if not exists "mcp_tokens" (
  "id" uuid primary key default gen_random_uuid() not null,
  "token_hash" text not null,
  "grant_id" uuid not null references "mcp_grants"("id") on delete cascade,
  "kind" text not null,
  "created_at" timestamp with time zone default now() not null,
  "expires_at" timestamp with time zone not null,
  "revoked_at" timestamp with time zone,
  "replaced_by" uuid references "mcp_tokens"("id") on delete set null,
  constraint "mcp_tokens_token_hash_unique" unique ("token_hash"),
  constraint "mcp_tokens_kind_check" check ("kind" in ('access', 'refresh'))
);--> statement-breakpoint
create index if not exists "mcp_tokens_grant_idx" on "mcp_tokens" ("grant_id");--> statement-breakpoint
create index if not exists "mcp_tokens_replaced_by_idx" on "mcp_tokens" ("replaced_by");--> statement-breakpoint

alter table "mcp_clients" enable row level security;--> statement-breakpoint
alter table "mcp_auth_codes" enable row level security;--> statement-breakpoint
alter table "mcp_tokens" enable row level security;--> statement-breakpoint
alter table "mcp_grants" enable row level security;--> statement-breakpoint
drop policy if exists "tenant_isolation" on "mcp_grants";--> statement-breakpoint
create policy "tenant_isolation" on "mcp_grants"
  using (store_id = app_current_store_id()) with check (store_id = app_current_store_id());--> statement-breakpoint

comment on table "mcp_clients" is
  'Seller MCP OAuth client (ADR 0024). client_id = the CIMD metadata URL (kind cimd) or a random id from dynamic registration (kind dcr). Platform-level: RLS on with NO policy, owner pool only. redirect_uris are matched by exact string.';--> statement-breakpoint
comment on table "mcp_grants" is
  'One AI-assistant connection: one store + one store user + one client, with the scopes ticked at consent. The role is NOT stored — re-read from store_users on every call. At most one live grant per (store, user, client). Revoked = every token of it stops working.';--> statement-breakpoint
comment on column "mcp_grants"."resource" is
  'RFC 8707 audience the grant was issued for (the MCP endpoint URL). Checked on every call; a token for another resource is refused.';--> statement-breakpoint
comment on column "mcp_grants"."revoked_reason" is
  'Why it ended: seller (Putuskan) | platform (Super Admin incident revoke) | refresh_reuse (a spent refresh token was presented) | password_changed | member_removed | second_factor. Set together with revoked_at.';--> statement-breakpoint
comment on table "mcp_auth_codes" is
  'OAuth authorization code (60 s, single-use). code_hash = sha256 of the code; the code itself is never stored. Spent by ONE update … where used_at is null and expires_at > now() returning. PKCE S256 only. RLS on, NO policy.';--> statement-breakpoint
comment on table "mcp_tokens" is
  'Opaque MCP access (1 h) / refresh (30 d, rotated on every use) token. token_hash = sha256; the token itself is never stored. replaced_by links a rotated refresh token to its successor; presenting a replaced one revokes the whole grant. RLS on, NO policy.';
