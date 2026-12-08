-- 0136 (AFFILIATE-PW-RESET, owner 2026-12-07): self-service password reset by email for affiliate accounts.
--
-- Until now "Lupa kata sandi?" could only point at support (no mail provider; ADR 0022 §3). Cloudflare Email
-- Sending is now onboarded for tokophi.com, so an affiliate can request a one-time link.
--
-- One row per requested link. Only the sha256 of the 256-bit token is stored (same rule as
-- affiliate_sessions.token_hash and impersonation_grants): a database read cannot be replayed as a link.
-- A link is redeemed by ONE `update … where used_at is null and expires_at > now() returning` — never a
-- read-then-write — so a link works exactly once even from two tabs. Redeeming sets the new password and
-- revokes every session of the account in the same transaction.
--
-- Cross-tenant platform identity like affiliate_accounts: no store_id, RLS ENABLED with NO policy, so the
-- restricted tokophi_app role (every Seller path) sees nothing; the affiliate app reaches it on the owner
-- connection with an explicit token-hash / account-id predicate. Idempotent.
create table if not exists "affiliate_password_resets" (
  "id" uuid primary key default gen_random_uuid() not null,
  "account_id" uuid not null references "affiliate_accounts"("id") on delete cascade,
  "token_hash" text not null,
  "created_at" timestamp with time zone default now() not null,
  "expires_at" timestamp with time zone not null,
  "used_at" timestamp with time zone,
  constraint "affiliate_password_resets_token_hash_unique" unique ("token_hash")
);--> statement-breakpoint
create index if not exists "affiliate_password_resets_account_idx" on "affiliate_password_resets" ("account_id");--> statement-breakpoint
alter table "affiliate_password_resets" enable row level security;--> statement-breakpoint
comment on table "affiliate_password_resets" is 'One-time password reset links for affiliate_accounts (AFFILIATE-PW-RESET, 0136). Only sha256(token) is stored; redeemed by one conditional UPDATE (used_at is null and expires_at > now()). Cross-tenant, no store_id; RLS on with NO policy.';
