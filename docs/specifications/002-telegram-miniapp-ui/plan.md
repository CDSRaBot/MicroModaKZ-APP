# Implementation Plan: Telegram Mini App Shopping UI

**Branch**: `002-telegram-miniapp-ui` | **Date**: 2027-01-01 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `docs/specifications/002-telegram-miniapp-ui/spec.md`

## Summary

Build the customer shopping flow as a static Mini App with catalog, product
detail, cart, standard order checkout, and an administrator-controlled cart
inquiry flow. Use a lightweight vanilla TypeScript frontend, Vite, Telegram
host controls/theme variables, and the project's
`Telegram.WebApp.Serverless.call` bridge. Persist inquiries separately from
orders, publish the customer's inquiry to the originating bot chat using
`answerWebAppQuery`, and relay customer/admin messages through the bot. Keep
administrator controls in Telegram bot handlers. Local fixtures must never
act as production authentication or identity.

## Technical Context

**Language/Version**: TypeScript targeting modern mobile web browsers; Node.js
24 for local build, type-check, and built-in test runner

**Primary Dependencies**: Vite and TypeScript as development/build tools;
Telegram `telegram-web-app.js` supplied by the host; no React, component kit,
or additional Telegram SDK package

**Storage**: Business state is server-side in `tgcloud/schema.js`: persistent
store inquiry mode, inquiry records, notification delivery state, and one
active conversation pointer per customer. `sessionStorage` may hold only an
unresolved order or inquiry submission ID; do not persist form PII or raw init
data.

**Testing**: Node.js built-in tests for UI/API adapter behavior, backend
authorization, mode enforcement, idempotency, concurrency and relay routing;
TypeScript type-check (`tsc --noEmit`), Vite production build, local preview,
and live Telegram/Serverless validation. Local checks cannot prove Bot API
`query_id` availability or runtime method support.

**Target Platform**: Telegram Mini App on supported mobile Telegram clients;
ordinary browser preview for local development and deterministic fixtures

**Project Type**: Static single-page web application hosted by the existing
Telegram Serverless project

**Performance Goals**: Keep runtime JavaScript and dependency footprint small;
render the catalog shell immediately, show request progress, and avoid blocking
the interface on nonessential host API methods; load product images only when
visible or within a two-viewport prefetch distance

**Constraints**: Use Telegram theme parameters and host controls without a
custom component system; call same-host endpoints through
`Telegram.WebApp.Serverless.call`; never hand-roll init-data authentication;
derive customer ID only from verified server context; use an inline `web_app`
launch and verified `query_id` for `answerWebAppQuery`; persist the inquiry
before Bot API delivery; preserve API-returned totals; build output must be
`dist/`; `npm run deploy` must build before push

**Scale/Scope**: Customer catalog/detail/cart/checkout/confirmation views,
three supported languages (`kk`, `ru`, `en`), existing pickup/delivery order
flow, inquiry submission and one active inquiry conversation per customer.
Admin controls and replies stay in the bot. No payment, inventory, external
image upload, or catalog pagination.

## Future Roadmap (Deferred)

The following customer capabilities are recorded for later feature
specification and planning. They are not part of this release's interfaces,
acceptance criteria, or task sequence.

1. **Share a cart by link**: Encode cart lines using
   `product_id:quantity;product_id:quantity` in a store/Mini App link. Opening
   the link should open the catalog and populate the recipient's own cart for
   review and checkout. The future design must choose the canonical Telegram
   deep-link or URL format, define validation and payload limits, and handle
   unavailable or changed products. The link must never carry trusted prices
   or customer identity; the server resolves current products and prices.
2. **Customer order history**: Add a customer-facing list of past orders and
   order details/status, scoped exclusively to the verified Telegram user.
   The future design must define fields, ordering, pagination, status refresh,
   and retention. Existing administrative order-status history is a separate
   capability and does not provide this customer UI or API.

Create separate specs and contracts before either roadmap item enters the
implementation task list.

## Constitution Check

*GATE: Must pass before implementation. Re-check after design.*

- **Contract-First Modules**: PASS — UI, host bridge, and endpoint adapter
  boundaries are documented in `contracts/ui.md` before implementation.
- **Strict Spec-Driven Development Gates**: PASS — UI specification and
  requirements checklist are approved; this plan defines the technology and
  validation boundaries before tasks or code.
- **Platform-Boundary Architecture**: PASS — frontend remains ordinary static
  browser code outside `tgcloud/`; endpoints and handlers alone access the
  database, Bot API, and verified platform identity.
- **Layered Quality**: PASS — local API-adapter tests, TypeScript checking,
  production build, browser preview, and later Telegram runtime scenarios are
  specified separately.
- **Defense in Depth**: PASS — use verified platform context, authorize every
  admin callback/message, never trust client identity or mode, disclose
  message relaying, and map raw failures to safe localized messages.
- **Schema-First Data Design**: PASS — inquiry, mode, delivery, and active
  conversation state are modeled before schema implementation; no foreign-key
  assumptions are permitted by the runtime.
- **Reproducible Releases**: PASS — `dist/` output is explicitly built before
  deployment; runtime and migration gates remain separate.
- **Structured Logging**: PASS — the UI does not log phone/address or init
  data; operational logging remains in backend adapters.

### Post-Design Gate

PASS with a live-runtime validation gate. The design requires new schema and
endpoint/handler behavior; a successful local test/build is not evidence that
the Serverless runtime supplies `query_id` or accepts `answerWebAppQuery`.
Before production rollout, deploy to a test bot, verify an inline launch,
confirm one-shot `answerWebAppQuery` behavior, and exercise both relay
directions and retry handling. The bot relay is a platform-mediated private
conversation, not a direct admin-to-customer chat.

## Project Structure

### Documentation

```text
docs/specifications/002-telegram-miniapp-ui/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── ui.md
└── tasks.md
```

### Source Code

```text
index.html
src/
├── main.ts
├── app.ts
├── styles.css
├── api/
│   ├── client.ts
│   ├── serverless.ts
│   └── fixtures.ts
├── host/
│   └── telegram.ts
├── state/
│   ├── navigation.ts
│   └── submission.ts
└── i18n/
    └── messages.ts
test/
└── ui/
    ├── api-client.test.ts
    ├── navigation.test.ts
    └── submission.test.ts
```

**Structure Decision**: Add a small frontend at the repository root because
`tgcloud.jsonc` hosts a static build folder next to the bot. Keep all runtime
code in `src/`, static entry at `index.html`, and the deployable output in
`dist/`. Keep local fixture responses behind the same injected client
interface; do not make a mock client the production fallback.

### Backend Integration Targets

```text
tgcloud/
├── schema.js                         # store setting, inquiry/thread/delivery records
├── endpoints/
│   ├── checkoutConfig.js             # authoritative checkout mode
│   └── inquiries.js                  # submit/replay inquiry
├── handlers/
│   ├── message.js                    # private customer messages and admin replies
│   └── callback_query.js             # settings and authorized close actions
└── lib/
    └── inquiries.js                  # shared persistence, authorization and relay rules
```

Keep the existing `orders` endpoint and standard order semantics unchanged.
Use existing administrator authorization, localization, logging, and Bot API
error conventions where applicable; extend rather than duplicate shared
helpers. Schema changes require explicit `tgcloud migrate`; deployment alone
does not migrate the database.

## Complexity Tracking

No constitution violations. No complexity exception is required.
