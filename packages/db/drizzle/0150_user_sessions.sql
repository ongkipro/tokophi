-- 0150 (SELLER-SESSIONS, owner 2026-12-22): sign-in history and connected devices for Seller accounts.
--
-- A Seller session was only a signed 7-day cookie: nothing listed it, and one device could not be signed out
-- without changing the password. Now every sign-in writes one row, the cookie carries its id (`sid`), and
-- `getSession` refuses a session whose row is missing or revoked. The rows double as the sign-in history.
--   · `issued_at` and `mfa` follow the CURRENT token of that device (a password change or 2FA enrolment
--     re-issues it), so the list can apply the same two rules `getSession` applies;
--   · `users.sessions_valid_after` ends cookies minted before this migration, which carry no `sid`. They are
--     otherwise accepted until they expire, so the deploy signs nobody out.
-- No token and no token hash is stored: a database read cannot be replayed as a session.
-- Rows are deleted 90 days after they expire (`lib/link-retention.ts`), because they hold an IP address.
--
-- `users` is GLOBAL (one person, many stores), so there is no store_id. RLS is ENABLED with NO policy: the
-- restricted tokophi_app role sees nothing; the app reads it on the owner connection by user id. Idempotent.
create table if not exists "user_sessions" (
  "id" uuid primary key default gen_random_uuid() not null,
  "user_id" uuid not null references "users"("id") on delete cascade,
  "method" text not null,
  "mfa" boolean default false not null,
  "ip" text,
  "country" text,
  "user_agent" text,
  "created_at" timestamp with time zone default now() not null,
  "issued_at" timestamp with time zone default now() not null,
  "last_seen_at" timestamp with time zone default now() not null,
  "expires_at" timestamp with time zone not null,
  "revoked_at" timestamp with time zone
);--> statement-breakpoint
create index if not exists "user_sessions_user_idx" on "user_sessions" ("user_id", "created_at");--> statement-breakpoint
alter table "user_sessions" enable row level security;--> statement-breakpoint
comment on table "user_sessions" is 'One row per Seller sign-in (0150): sign-in history and connected devices. The session cookie carries the id; a missing or revoked row ends it. Global like users: no store_id; RLS on with NO policy.';--> statement-breakpoint
alter table "users" add column if not exists "sessions_valid_after" timestamp with time zone;--> statement-breakpoint
comment on column "users"."sessions_valid_after" is 'Ends session cookies minted before 0150 (they carry no session id) when the user signs out other devices. NULL = none ended.';
