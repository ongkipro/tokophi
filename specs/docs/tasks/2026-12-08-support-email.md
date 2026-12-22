# SUPPORT-EMAIL-1208 — a real support address on tokophi.com (owner: "catat dulu, kita coba nanti")

Status: **partly superseded 2026-12-22.** Every email is sent as `noreply@tokophi.com` with no reply address, and the
affiliate fallback links to `tokophi.com/kontak`; `SUPPORT_EMAIL` no longer exists. The owner confirmed the same day that
`hello@tokophi.com` receives no mail yet, so the landing pages stopped showing it. Left: steps 1–3 below, then a landing build
with `PUBLIC_CONTACT_EMAIL=hello@tokophi.com`. Step 4 and "Done when" are obsolete.

## Why
Affiliate "Lupa kata sandi?" (support fallback) and the `reply_to` of every email TokoΦ sends
(`apps/affiliate/src/lib/view.ts` `SUPPORT_EMAIL`) still point at the owner's personal Gmail. The landing page
already advertises `hello@tokophi.com` (`apps/landing/src/lib/identity.ts`), and nobody has confirmed that
mailbox exists.

## Facts (checked 2026-12-08)
- `tokophi.com` MX = Google Workspace (`aspmx.l.google.com` …); SPF = `include:_spf.google.com`.
- Cloudflare Email **Sending** is onboarded (records on `cf-bounce.tokophi.com`); it only sends.
- Cloudflare Email **Routing** (receiving) refuses a domain whose MX belongs to another provider
  (error 2008 "Non-Cloudflare MX records exist"). It can be added to a **subdomain** of the same zone
  (literal rules only; catch-all is apex-only); untested here next to Workspace on the apex.
- Super Admin already has **Tiket** (`support_tickets`, `support_messages`), but every row is tied to a
  `store_id` — affiliates and buyers have no store.

## Options
| | A. Google Workspace alias/group | B. Inbox inside Super Admin | C. Cloudflare forward to Gmail |
|---|---|---|---|
| How | `hello@tokophi.com` as an alias (or a Group) → the owner's mailbox | mail to `bantuan.tokophi.com` → Email Worker → signed webhook → a ticket in Super Admin, answered from there | Email Routing on a subdomain forwards to Gmail |
| Work | 5 min by the owner + one constant change | Large: table change (ticket without a store), Worker deploy, MIME parsing, spam filter, reply UI | Small |
| Trade-off | Not recorded in the system | A helpdesk to maintain | A reply from Gmail shows the Gmail address |

**Recommendation: A now, B only when inbound volume justifies it** (today merchants use Tiket in-app,
affiliates reset by email, buyers talk to the seller).

## Option A — owner tutorial (Google Workspace, NOT personal Gmail)
1. Open **admin.google.com** and sign in with an admin account of `tokophi.com`.
   If that fails, the Workspace admin is someone else → tell the agent (fallback: option C).
2. Pick one:
   - **Into an existing Workspace mailbox** (e.g. `ongki@tokophi.com`):
     Directory → Users → that user → *Alternate email addresses (email aliases)* → add `hello` → Save.
   - **Into the personal Gmail** :
     Directory → Groups → Create group → address `hello@tokophi.com` → add the Gmail address as a member →
     group settings: *Who can post* = **Anyone on the web**; allow external members if asked.
3. Wait a few minutes (up to a few hours), then send a test from another address to `hello@tokophi.com`.
4. Tell the agent it arrived. The agent then:
   - sets `SUPPORT_EMAIL = "hello@tokophi.com"` in `apps/affiliate/src/lib/view.ts` (affiliate help text +
     `reply_to` of reset/notice emails) and the matching tests/copy;
   - PR → CI → deploy → sends one reset email and checks that a reply lands in the mailbox.

## Done when
A test email to `hello@tokophi.com` is received by the owner, and production emails carry
`reply_to: hello@tokophi.com`.
