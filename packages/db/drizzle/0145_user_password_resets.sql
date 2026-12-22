-- 0145 (SELLER-PW-RESET, G-04, 2026-12-22): self-service password reset by email for Seller accounts.
--
-- Until now a Seller who forgot the password had to ask the TokoΦ team. This is the Seller half of what
-- 0136 did for affiliates, with the same rules:
--   · one row per requested link; only sha256 of the 256-bit token is stored, so a database read cannot be
--     replayed as a link;
--   · redeemed by ONE `update … where used_at is null and expires_at > now() returning`, never a
--     read-then-write, so a link works exactly once even from two tabs;
--   · signing out every device needs no code here: writing `users.password_hash` fires the
--     `users_stamp_password_changed_at` trigger (0087), which revokes every older session.
--
-- `users` is a GLOBAL table (one person, many stores), so this has no store_id. RLS is ENABLED with NO
-- policy: the restricted tokophi_app role (every signed-in Seller path) sees nothing; the front door reaches
-- it on the owner connection, before any tenant exists, by token hash or user id. Idempotent.
create table if not exists "user_password_resets" (
  "id" uuid primary key default gen_random_uuid() not null,
  "user_id" uuid not null references "users"("id") on delete cascade,
  "token_hash" text not null,
  "created_at" timestamp with time zone default now() not null,
  "expires_at" timestamp with time zone not null,
  "used_at" timestamp with time zone,
  constraint "user_password_resets_token_hash_unique" unique ("token_hash")
);--> statement-breakpoint
create index if not exists "user_password_resets_user_idx" on "user_password_resets" ("user_id");--> statement-breakpoint
alter table "user_password_resets" enable row level security;--> statement-breakpoint
comment on table "user_password_resets" is 'One-time password reset links for Seller users (SELLER-PW-RESET, 0145). Only sha256(token) is stored; redeemed by one conditional UPDATE (used_at is null and expires_at > now()). Global like users: no store_id; RLS on with NO policy.';
