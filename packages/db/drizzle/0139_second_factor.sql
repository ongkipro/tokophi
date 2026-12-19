-- 0139 (AUTH-2FA, owner 2026-12-20): a second factor that actually holds.
--
-- Seller 2FA existed (`users.totp_secret`, `totp_enabled`) but three things let it be walked round:
--   1. A code was valid for its whole ±1-step window, ~90 s, and could be used again inside it: a
--      code read over a shoulder or relayed by a phishing proxy signed in a second time. The fix is
--      the newest ACCEPTED step per account, `totp_last_step`, advanced by a compare-and-swap.
--   2. There was no way back from a lost phone except an operator. `totp_recovery_hashes` holds the
--      sha256 of ten single-use recovery codes; using one removes it in the statement that checks it.
--   3. The secret sat in plaintext beside the password hash it backs up. It is sealed now with the
--      platform's AES-256-GCM cipher (application side; no column change needed — `text` still).
--
-- The Super Admin control plane had NO second factor at all. `platform_admins` gets the same four
-- columns; an `owner` operator must enrol (enforced in `platform-auth.ts`, not here).
--
-- Every statement is idempotent. Existing rows: no recovery codes (empty array), no step yet.
alter table "users" add column if not exists "totp_last_step" bigint;--> statement-breakpoint
alter table "users" add column if not exists "totp_recovery_hashes" text[] not null default '{}'::text[];--> statement-breakpoint
alter table "platform_admins" add column if not exists "totp_secret" text;--> statement-breakpoint
alter table "platform_admins" add column if not exists "totp_enabled" boolean not null default false;--> statement-breakpoint
alter table "platform_admins" add column if not exists "totp_last_step" bigint;--> statement-breakpoint
alter table "platform_admins" add column if not exists "totp_recovery_hashes" text[] not null default '{}'::text[];--> statement-breakpoint
comment on column "users"."totp_last_step" is 'Newest 30-second TOTP step accepted for this account (0139); a code whose step is not newer is a replay and is refused.';--> statement-breakpoint
comment on column "users"."totp_recovery_hashes" is 'sha256 of each unused 2FA recovery code (0139); one is removed per use, atomically.';--> statement-breakpoint
comment on column "platform_admins"."totp_secret" is 'Operator TOTP secret, sealed v1:… with the integration cipher, scope totp:platform:<id> (0139).';--> statement-breakpoint
comment on column "platform_admins"."totp_enabled" is 'Operator 2FA on (0139). Owner rank must enrol before using the control plane.';--> statement-breakpoint
comment on column "platform_admins"."totp_last_step" is 'Newest 30-second TOTP step accepted for this operator (0139); replays are refused.';--> statement-breakpoint
comment on column "platform_admins"."totp_recovery_hashes" is 'sha256 of each unused operator recovery code (0139); one is removed per use, atomically.';
