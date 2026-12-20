# SUPPORT-CENTER — Seller Bantuan ↔ Super Admin Tiket, one inbox across stores

Owner request (2026-12-20, verbatim):
- "https://app.tokophi.com/store/batiknusantara/bantuan -> buatkan konsep dan sistem halaman support juga di suport admin dashbord dan saling tercoinet antar toko untuk super admin."
- "halaman support termasuk uiux mungkin pakai reference volum admin dan benchmark"

Owner decisions (AskUserQuestion, 2026-12-20):
- Scope: **"Inbox lengkap (Recommended)"**: migration; Super Admin inbox over every store with filters (status, store, category, date), priority, assignee, internal notes the Seller never sees, unread state; Seller picks a category, sees a status timeline, gets notified of replies.
- Attachments: **"Nanti saja (Recommended)"**: text only in phase 1.

## What exists (read 2026-12-20)

- `support_tickets` (store_id, subject, status `open|answered|closed`, last_message_at, created_at) and `support_messages` (ticket_id, store_id denormalised for RLS, sender `merchant|platform`, body).
- Seller: `/bantuan` list + `/bantuan/[id]` thread (`lib/data/support.ts`, `lib/actions/support.ts`, capability `support:write`).
- Super Admin: `/tiket` list + `/tiket/[id]` thread (`lib/data.ts` `getAllTickets`/`getTicketAdmin`, `lib/actions.ts` `replyTicketAdmin`/`setTicketStatus`), route floor `support`.
- The two halves are already linked: a Seller ticket is a Super Admin row. Missing: triage (category, priority, owner), private notes, read state, filters, any UI beyond a flat list.

## Phase 1 design

### Data (one hand-written, idempotent migration; number taken from `origin/main` at build time)
- enum `ticket_category`: `pesanan, pembayaran, pengiriman, produk, akun, langganan, teknis, lainnya`.
- enum `ticket_priority`: `rendah, normal, tinggi, mendesak`.
- `support_tickets` + `category` (default `lainnya`), `priority` (default `normal`), `assignee_id` → `platform_admins.id` (null = belum ditugaskan), `opened_by` → `users.id`, `merchant_seen_at`, `platform_seen_at`, `closed_at`.
- `support_messages` + `internal boolean not null default false`, `author_admin_id`, `author_user_id`.
- 🔴 **An internal note never reaches a Seller.** Every Seller read of `support_messages` filters `internal = false`, and so does every Seller-facing count, preview or notification; a guard test reads the Seller data layer's code and a DB test proves an internal row is absent from the Seller thread.

### Rules
- Unread = the other side wrote after your `*_seen_at`. Opening a thread stamps your side only.
- Priority is the PLATFORM's triage. The Seller picks a category; the default priority follows it (`pembayaran`/`pesanan` → `tinggi`, else `normal`), and only Super Admin changes it.
- Rank: `support` replies, writes internal notes, changes status/priority, takes a ticket for themself; assigning someone else is `admin`+. Every Super Admin write goes to `platform_activity`, and its outcome is re-read via `.returning()`.
- A reply to a `closed` ticket from the Seller reopens it (`open`); a platform reply sets `answered`; closing stamps `closed_at`.

### Super Admin `/tiket` (Volum admin pattern: one quiet list-detail, no card per region)
- Status tabs with counts: Perlu dibalas (`open`) · Dibalas · Selesai · Semua.
- Toolbar: search (subject or store), category, priority, assignee (Saya · Belum ditugaskan · semua), the shared date-range picker. State in the URL.
- Rows: unread dot, subject, store, category, priority (glyph + word), assignee, last activity.
- Thread: messages with internal notes visibly different ("Catatan internal — tidak terlihat Seller"), composer with Balas / Catatan internal, side panel with the store (plan, billing status, link to `/toko/[id]`) and the triage controls.

### Seller `/bantuan`
- Tabs: Terbuka · Dibalas · Selesai · Semua, plus the date picker. Rows show category and unread.
- New ticket: category (required) + subject + message.
- Thread: status timeline (Dibuat → Dibalas → Selesai), reply reopens a closed ticket.
- Notifications: the existing `ticket` kind in the Seller feed counts unread platform replies (internal notes excluded).

### Out of phase 1
Attachments, canned replies, SLA timers, email notifications, help-article deflection.

## Done-when
- Migration verified (`verify-migrations`, `verify-rls` green); journal, local and production counts equal after deploy.
- DB tests: internal note invisible to the Seller (thread, list preview, notification count); unread flips per side; rank gates on assign; Seller reply reopens.
- Browser proof at 390 and 1440 on both surfaces, console clean.

## Shipped — phase 1 (2026-12-20)
- Built as designed above; evidence in `BUILD-LOG.md` → "[2026-12-20 16:30 UTC] — SUPPORT-CENTER phase 1".
- Done-when status: migration + `verify-migrations` ✓; `verify-rls` structural ✓; DB tests for the internal note (thread, list, bell, timeline) and per-side unread ✓; assign rank rule ✓ (pure `mayAssign` test); "Seller reply reopens" is covered by code review and the shared UPDATE, **not** by a dedicated test; browser proof 390/1440 on both surfaces ✓, console clean. Production counts are checked at deploy.
- Not built: attachments (owner: "nanti saja"), SLA/first-response timers, canned replies, email notice on reply.
