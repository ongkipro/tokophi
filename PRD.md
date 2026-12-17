# PRD — TokoΦ (entrypoint)

> **This file is the entrypoint named in the authority map for product scope and non-goals.** The platform PRD lives in [`specs/PRD.md`](specs/PRD.md) (v0.5, verified 2026-07-14 and superseded on money/shipping/plugins by [`ADR 0021`](specs/decisions/0021-first-party-plugins.md) and [`ADR 0023`](specs/decisions/0023-mengantar-shipping-autolaris-payment.md)).

| Need | Read |
|---|---|
| Platform product scope, personas, and evolution notes | [`specs/PRD.md`](specs/PRD.md) |
| Verifiable requirements and current status (`SEC-*`, `F-*`, `NF-*`) | [`specs/docs/REQUIREMENTS.md`](specs/docs/REQUIREMENTS.md) |
| Marketing front door (`tokophi.com`) | [`specs/docs/LANDING_PRD.md`](specs/docs/LANDING_PRD.md) |
| Feature specifications beside the PRD | [`specs/PROMO_SPEC.md`](specs/PROMO_SPEC.md) · [`specs/THEME_EDITOR_SPEC.md`](specs/THEME_EDITOR_SPEC.md) · [`specs/AFFILIATE_SPEC.md`](specs/AFFILIATE_SPEC.md) · [`specs/docs/CHAT_SPEC.md`](specs/docs/CHAT_SPEC.md) · [`specs/docs/TOKOPHI_ACCOUNT_SPEC.md`](specs/docs/TOKOPHI_ACCOUNT_SPEC.md) · [`specs/docs/PANDUAN_SPEC.md`](specs/docs/PANDUAN_SPEC.md) · [`specs/docs/KELOLA_PLUGIN_SPEC.md`](specs/docs/KELOLA_PLUGIN_SPEC.md) · [`specs/docs/PAYMENT_PLUGIN_SPEC.md`](specs/docs/PAYMENT_PLUGIN_SPEC.md) · [`specs/docs/HEADLESS_STOREFRONT_SPEC.md`](specs/docs/HEADLESS_STOREFRONT_SPEC.md) |
| Decisions that shaped scope & money/shipping ownership | [`DECISIONS.md`](DECISIONS.md) → [`specs/decisions/`](specs/decisions/) |
| Implemented topology & code map | [`ARCHITECTURE.md`](ARCHITECTURE.md) · [`CODEMAP.md`](CODEMAP.md) |
| Active work queue | [`TASKS.md`](TASKS.md) (the single active execution queue) |

**Non-goals, in one line** (full history in `specs/PRD.md`): no Themes marketplace, no third-party Apps/Plugins marketplace (only first-party compiled-in opt-in plugins per `ADR 0021`), no plan tiers (single plan per `ADR 0020`), no mandatory buyer account at checkout (guest checkout is normal), no platform custody of buyer order funds under Seller-Owned Money (`ADR 0023` — sellers bring their own Mengantar and optional AutoLaris accounts; platform AutoLaris bills subscriptions only), and no courier/PSP brand leaks to shoppers (`ADR 0004`).
