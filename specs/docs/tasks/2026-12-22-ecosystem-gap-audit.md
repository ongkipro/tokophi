# TokoΦ ecosystem: what is missing, and how the system fits together

**Date:** 2026-12-22 · **Checked against:** `origin/main` `68a5a8d2` (the production deploy of 2026-12-21 14:49 UTC)
**Owner request:** "Analisa mana aja yang belum dan buat md nya, termasuk architect sistemnya"

This is an analysis, not a task queue. Active work lives in the root [`TASKS.md`](../../../TASKS.md); the record of what is
built lives in the root [`ARCHITECTURE.md`](../../../ARCHITECTURE.md).

**How it was checked:** code search on `origin/main`, HTTP status of the public login and signup pages, and a read-only look
at the open worktrees. No page was opened in a browser and no flow was run end to end for this document.


> **Update 2026-12-22 (branch `feat/polish-integration-1222`, not merged or deployed yet):**
> - **Fixed:** G-01, G-02, G-04, G-06, G-07, G-09, G-12 (order emails, OFF until a seller turns them on), G-21 (no personal address in the affiliate app; the contact page instead), G-15 (the `F-A17` half), G-16, G-19, and the F-A14 half of G-15.
> - **Checked in a browser:** 86 screens of five surfaces at 390 px and 1440 px on a seeded throwaway database. No horizontal overflow and no console error. Detail screens were sampled, not covered in full.
> - **New G-20 (P2, M):** Segmen never evaluated anything. The counts came from the demo seed, and the create dialog promised automatic rules that do not exist. The false figures and the promise are removed; since the same day a segment has a rule and its members are counted live (**fixed**).
> - **New G-21 (P2, Owner):** the affiliate "Lupa kata sandi" page prints a personal support address whenever the mail sender is not configured. Choose a TokoΦ address.

---

## 1. Summary

All seven surfaces are built and share one database. Six are live. The buyer account is deployed but switched off.

| Surface | Host | Sign in | Sign up | Password recovery | State |
|---|---|---|---|---|---|
| Seller | `app.tokophi.com` | yes | yes | **no self-service** | live |
| Super Admin | `rich.tokophi.com` | yes | by invitation | another owner resets it | live |
| Affiliate | `affiliate.tokophi.com` | yes | yes | by email | live |
| Buyer account | `account.tokophi.com` | Google only | on first Google sign-in | not applicable | **503, switched off** |
| Storefront | `<slug>.tokophi.id` | guest checkout | not needed | not applicable | live |
| Landing | `tokophi.com` | none | links to Seller | not applicable | live |
| Panduan | `panduan.tokophi.com` | none | none | not applicable | live |

**The five gaps that matter most**

1. The COD order form on `/promo` and `/lp` shows a total without the COD fee (G-01).
2. Three finished lanes of work, including login polish, are uncommitted (G-02).
3. Deploys are on hold: server disk at 67% on the last probe, and SSH is unreachable from the workstation (G-03).
4. A Seller who forgets the password cannot recover alone (G-04).
5. The buyer account cannot open yet: owner decisions, missing transfer instructions and no Super Admin tooling (G-05 to G-07).

---

## 2. System architecture

### 2.1 The whole ecosystem

```mermaid
flowchart TB
  subgraph People
    Buyer([Buyer])
    Seller([Seller team])
    Aff([Affiliate])
    Ops([TokoΦ operator])
    AI([Seller's AI assistant])
  end

  subgraph Surfaces
    WEB["Landing + Panduan<br/>static, no database"]
    SF["Storefront<br/>one container, tenant from Host"]
    ADM["Seller<br/>+ public API + cron routes + MCP"]
    SA["Super Admin"]
    AFF["Affiliate"]
    ACC["Buyer account<br/>switched off"]
  end

  subgraph Data
    RLS["Restricted pool<br/>withTenant, RLS on"]
    OWN["Owner-mode pool<br/>explicit filters"]
    PG[("PostgreSQL 16<br/>104 tables, 145 migrations")]
  end

  subgraph Providers
    MG["Courier aggregator<br/>each store's own account"]
    PSP["Payment provider<br/>store plugin, or TokoΦ subscription"]
    ADS["Meta, Google, TikTok"]
    MAIL["Transactional email"]
  end

  Seller --> WEB
  Seller --> ADM
  Buyer --> SF
  Buyer -.-> ACC
  Aff --> AFF
  Ops --> SA
  AI -.->|"dormant"| ADM

  SF -->|"quote, order, promo, pay retry"| ADM
  SF -.->|"claim link after an order"| ACC
  SF -->|"join link"| AFF
  SA -->|"one-time impersonation grant"| ADM

  ADM --> RLS
  ADM -->|"sign-in, public API, cron"| OWN
  SF --> OWN
  SA --> OWN
  AFF --> OWN
  ACC --> OWN
  RLS --> PG
  OWN --> PG

  ADM <--> MG
  ADM <--> PSP
  SF -->|"pixels"| ADS
  ADM -->|"server events"| ADS
  ADM --> MAIL
  AFF --> MAIL
```

Dotted lines are built but not active in production.

There is no message bus and no separate sync job between surfaces. They read and write the same rows, so a change is visible to
the others on their next read. The cross-surface calls and their files are listed in [`SYSTEM_MAP.md`](../SYSTEM_MAP.md) §1.2.

### 2.2 One order across the ecosystem

```mermaid
sequenceDiagram
  participant B as Buyer
  participant SF as Storefront
  participant API as Order API (Seller app)
  participant DB as Database
  participant S as Seller
  participant A as Affiliate
  participant SA as Super Admin
  participant ACC as Buyer account

  B->>SF: Checkout, with an affiliate code if any
  SF->>API: Place order
  API->>API: Re-price items, re-quote shipping, check COD
  API->>DB: Order, stock, payment, affiliate commission
  API-->>SF: Order number (and a claim link when the account is on)
  DB-->>S: Order appears in Pesanan
  DB-->>A: Commission appears as pending
  DB-->>SA: Store activity and shipping overview
  S->>DB: Ship, complete, cancel or return
  Note over DB: One status writer updates the order and the commission
  opt Buyer account switched on
    B->>ACC: Google sign-in, save the order, consent per store
    ACC->>DB: Claim and store link
    DB-->>S: Pelanggan, Akun Pembeli
  end
```

### 2.3 Identity: four separate accounts

| Who | Account table | Session cookie | Second factor | Never shared with |
|---|---|---|---|---|
| Seller team | `users` + `store_users` | `session` | optional TOTP | buyer, affiliate, operator |
| Operator | `platform_admins` | `platform_session` | TOTP | Seller |
| Affiliate | `affiliate_accounts` | `tphi_affiliate` | none | buyer (ADR 0022) |
| Buyer | `buyer_accounts` | `tphi_account` | through Google | Seller, affiliate (ADR 0016) |

The separation is a decision, not a gap. Nothing links two accounts by matching a phone number or an email address.

### 2.4 Which surfaces are connected

| Link | What is shared | State |
|---|---|---|
| Storefront ↔ Seller | catalogue, prices, stock, orders, promos, tracking | active |
| Affiliate ↔ Seller | applications, commission per order, paid marks | active once the Seller turns the programme on |
| Affiliate ↔ Super Admin | find an account, reset its password, disable it | active |
| Seller ↔ Super Admin | stores, billing, shipping, tracking health, support tickets | active |
| Buyer account ↔ Seller | saved orders and consented store links | built, switched off |
| Buyer account ↔ Super Admin | nothing | **not built** (G-06) |
| Seller ↔ AI assistant (MCP) | read-only store data | endpoint and order tools deployed dormant (G-08) |

---

## 3. What is missing

Size: **S** up to a day of work, **M** a few days, **L** a week or more, for a person. "Owner" marks what only the owner can do.

### P0: fix or unblock first

| ID | Gap | Evidence | Done when | Size |
|---|---|---|---|---|
| **G-01** | The COD funnel on `/promo/[handle]` and `/lp/[slug]` promises a total **without the COD fee**, while the order API records one. `/thanks` has no COD fee row. | `orderTotal()` in `OrderFunnel.astro` adds goods, shipping and PPN only; `api/public/order` stores `codFeeFinalIdr`. Root Task 9.1. | The button, `/thanks` and the stored order show the same amount, for the minimum fee and the percentage fee, checked in a browser. | S |
| **G-02** | Three finished lanes are **uncommitted**: `feat/user-auth-polish-1222` (29 changed files), `feat/affiliate-polish-1222` (39), `feat/menu-uiux-polish-1222` (33), plus new files. | `git status` in each worktree. All three edit generated docs; two of them edit the order detail page and the Super Admin affiliate page. | Each is reviewed, tested, committed and merged one at a time. | M |
| **G-03** | Deploys are on hold. The last probe failed on disk only: 67% used against a 65% limit. SSH from the workstation times out. | Probe 2026-12-21 14:49 UTC; SSH retried 2026-12-22. | SSH works, disk is under 65%, probe exits 0. | S, Owner |

### P1: complete the ecosystem

| ID | Gap | Evidence | Done when | Size |
|---|---|---|---|---|
| **G-04** | No self-service password reset for Sellers. The login page links to help instead. | Comment and link in `apps/admin/app/login/login-form.tsx`; the uncommitted auth lane does not add it. Affiliate already has the pattern (`password-reset.ts`, migration 0136). | A one-time emailed link sets a new password, ends old sessions, keeps 2FA required, and never reveals whether an email is registered. | M |
| **G-05** | The buyer account is switched off. | 503 on `account.tokophi.com`; `BUYER-ACCOUNT-ENABLE`. | The four owner steps in §4 are done and one real buyer completes sign-in and saves an order. | S, Owner |
| **G-06** | Super Admin cannot find or suspend a buyer account. The `suspended` status exists in the schema, but no code sets it. | No `buyer_accounts` reference in `apps/super-admin`; ADR 0016 lists it as deferred. | An operator can find an account, see its linked stores, suspend and restore it; sessions end and the action is logged. | M |
| **G-07** | An unpaid bank-transfer order in the buyer account shows no transfer destination. | No use of `transfer_destination` in `apps/account`. Root Task 9.3, which makes it a condition for G-05. | The saved order shows the account details captured when it was placed. | S |
| **G-08** | Seller MCP is incomplete: catalogue and customer tools wait in PR #647, report and support tools on their own branch. Missing: the Seller screen to disconnect an assistant, the guide and a pilot. | `SELLER-MCP` in [`TASKS.md`](../TASKS.md). | MCP-5b to MCP-8 merged and a pilot store has connected and disconnected an assistant. | L |
| **G-09** | No test follows one order across all surfaces. Each app is tested on its own. | The order API test touches commissions and buyer claims; no test was found that then checks the Affiliate, buyer account and Super Admin reads. | One automated run covers order, commission, status change, return and buyer claim, and compares every surface. | M |
| **G-10** | Server alerts do not reach the owner. | `notify()` in `ops/tokophi-probe.sh` only prints. Root Tasks 8.1 and 8.2. | A forced failure reaches the chosen channel, and low hosting balance also alerts. | S, Owner |

### P2: improve after that

| ID | Gap | Evidence | Size |
|---|---|---|---|
| **G-11** | A guest buyer has no page to track an order. | No tracking route in the Storefront. Root Task 9.5. | M |
| **G-12** | Buyers receive no order email. Email is used only for affiliate notices and affiliate password reset. | Callers of `sendMail()`. | M |
| **G-13** | No marketing consent choice on the Storefront. | No `consent` in `apps/storefront/src`. Needs an owner decision. | M, Owner |
| **G-14** | Product photos cannot be reordered, and a photo already uploaded cannot be picked again. | `lib/actions/media.ts` has upload and delete only; no picker component. | M |
| **G-15** | Affiliate data erasure (F-A17) is not built. The paid-then-returned flag (F-A14) exists only in the uncommitted affiliate lane. | `AFFILIATE-V11`; G-02. | S |
| **G-16** | The Seller panel has no "page not found" screen of its own. | No `not-found.tsx` in `apps/admin/app`. Root Task 9.2. | S |
| **G-17** | CRM: the real follow-up queue is not built. | `CRM-FU-1` to `CRM-FU-4`. | L |
| **G-18** | First-party tracking phase 3, and the Google Ads live check. | `TRACK-ENGINE T3` and its go-live task. | L, Owner |
| **G-19** | The order API has no visible refusal for an item priced at Rp0. | Found by code search, not by a test order. Root Task 9.3. | S |

### Hidden or left out on purpose

These are decisions, not gaps: buyer-to-Seller chat (hidden by `CHAT_ENABLED`), seller balance and withdrawals (removed; money
goes to the Seller directly, ADR 0023), app and theme marketplaces, and one shared account for all roles.

---

## 4. Decisions only the owner can make

| Needed for | Decision or action | Recommendation |
|---|---|---|
| G-03 | Allow the workstation's new address in the SSH firewall | Do this first; it blocks every deploy |
| G-05 | Create the Google sign-in client and enter it in Coolify | This also turns on "Masuk dengan Google" for Sellers |
| G-05 | Approve the privacy drafts in [`PRIVACY-COMPLIANCE.md`](../PRIVACY-COMPLIANCE.md) | Required before real buyer data is stored |
| G-05 | How long to keep signed-out buyer sessions | 90 days |
| G-10 | Where alerts go | One channel the owner reads daily |
| G-13 | Whether tracking waits for consent | Decide before opening the buyer account |

The fourth step for G-05, adding the `ACCOUNT_*` names to `.env.coolify.example`, needs no owner input.

---

## 5. Recommended order

| Step | Work | Needs the server |
|---|---|---|
| 1 | Review and commit the three finished lanes (G-02), so nothing is lost or overwritten | no |
| 2 | Correct the COD total (G-01) | no |
| 3 | Seller password reset (G-04), on top of the auth lane because both edit the login page | no |
| 4 | Buyer accounts in Super Admin (G-06) and transfer details (G-07) | no |
| 5 | Cross-surface order test (G-09) | no |
| 6 | Restore SSH and disk (G-03), then merge and deploy one at a time, including PR #647 | **yes** |
| 7 | Open the buyer account (G-05) | **yes** |
| 8 | Finish the Seller MCP (G-08), then P2 | **yes** |

---

## 6. Older notes this analysis corrects

| Note | What the code shows |
|---|---|
| `specs/docs/TASKS.md`: manual order "still missing" | Shipped: `/pesanan/baru` (`ORDER-MANUAL`) |
| `specs/docs/TASKS.md`: no screen assigns product and category templates | Shipped: the Tema screen calls the assign actions |
| `specs/docs/TASKS.md`: rich-text editor packages unused | In use: `packages/ui` `rich-text-editor.tsx` |
| `specs/docs/TASKS.md`: repository private, CI inactive | The repository is public and CI runs |
| Root `ARCHITECTURE.md`: 138 migrations, no MCP or support inbox | 104 tables and 145 migrations (`0000`–`0144`); updated with this document |

[`REQUIREMENTS.md`](../REQUIREMENTS.md) still marks many items "NOT MET", some with evidence from August 2026. They were not
re-tested here, so they are neither counted as gaps nor confirmed as done.
