# Research: Telegram Mini App Shopping UI

## Frontend approach

**Decision**: Use Vite with vanilla TypeScript. Do not add React, a router, or
a component library for the MVP.

**Rationale**: The Mini App has four small customer views and no existing
frontend. Vite builds static browser assets to `dist/` and supports
development/preview commands; TypeScript improves contract safety while
keeping framework runtime code out of the bundle. This matches the explicit
lightweight-stack requirement.

**Alternatives considered**:

- React with Telegram UI: provides prebuilt components, but adds React,
  React DOM, and component-library dependencies not necessary for this flow.
- Plain unbundled JavaScript: smallest toolchain, but makes type-safe endpoint
  contracts and maintainable UI state harder to validate.
- Other frameworks: no project need outweighs the additional runtime or
  ecosystem surface.

**Sources**:

- [Vite TypeScript features](https://vite.dev/guide/features.html): Vite
  transpiles TypeScript but does not type-check; run `tsc --noEmit`.
- [Vite static deployment](https://vite.dev/guide/static-deploy.html): build
  output defaults to `dist/`; `vite preview` locally serves a production build.

## Telegram host integration and visual styling

**Decision**: Load the official Telegram `telegram-web-app.js` script in
`index.html`, use its host APIs for readiness/navigation/action controls, and
style semantic HTML with Telegram theme CSS variables. Do not add an independent
theme picker or custom design system.

**Rationale**: Telegram provides host theme colors (for example
`--tg-theme-bg-color`, `--tg-theme-text-color`, and
`--tg-theme-button-color`) and controls such as BackButton and MainButton.
These are platform APIs and theme parameters, not a complete prebuilt catalog
component library. Native browser elements plus a few layout rules keep the
runtime small and adapt to the host appearance.

**Alternatives considered**:

- Telegram UI component library: it is a React component kit, not a requirement
  of the Mini Apps SDK; rejected to avoid adding React and a UI dependency.
- Hard-coded brand colors: rejected because the host theme must be respected
  and can change while the app remains open.
- Hand-built auth/fetch using init data: rejected; the project contract uses
  `Telegram.WebApp.Serverless.call` and platform-verified context.

**Sources**:

- [Telegram Mini Apps official documentation](https://core.telegram.org/bots/webapps):
  Web App script, theme parameters/CSS variables, BackButton, MainButton,
  `ready()`, and theme-change behavior.
- Project [AGENTS.md](../../../AGENTS.md): same-host endpoint calls use
  `Telegram.WebApp.Serverless.call(name, input, callback)`; do not hand-roll
  `fetch` plus init data.
- [Telegram UI library](https://github.com/telegram-mini-apps/TelegramUI):
  optional React component library, not the platform SDK itself.

## Endpoint integration and error handling

**Decision**: Define a typed injected `ApiClient` around the three existing
endpoint names. The production implementation wraps
`Telegram.WebApp.Serverless.call`; tests inject deterministic responses.

**Rationale**: The frontend can be tested locally without a Serverless token
while preserving the actual host authentication boundary in production. The
backend remains authoritative for product publication, cart prices/totals,
order snapshot, validation, and idempotent replay.

**Alternatives considered**:

- Direct `fetch` with manually attached init data: rejected because it
  duplicates a sensitive platform-authentication mechanism.
- Production mock fallback when Telegram is absent: rejected because it could
  make unauthenticated preview look like a real order.

## Uncertain order outcomes

**Decision**: Create one submission ID on the first submit for an order intent.
Reuse it while retrying that intent and retain only the ID in `sessionStorage`
until a definitive success or a user-visible resolution. Never persist phone,
address, consent payload, or raw init data.

**Rationale**: Network loss can occur after the server commits the order.
Reusing the same key lets the existing backend return the stored result rather
than creating another order. Client button disabling alone cannot cover reloads
or lost responses.

**Alternatives considered**:

- Generate a new ID on every tap or retry: rejected because it turns retries
  into independent order intents.
- Persist the full order form: rejected because it stores unnecessary personal
  data.
- Merge requests by timestamp: rejected because timing cannot distinguish a
  retry from a new customer intent.

## Local validation and runtime boundary

**Decision**: Validate endpoint mapping and pure UI state in Node's built-in
test runner, type-check with `tsc --noEmit`, and build/preview with Vite. Add a
deterministic local fixture adapter that is injected only in development/test.
Do not claim these checks prove Telegram authentication, SDK behavior, Bot API,
or cloud endpoint execution.

**Rationale**: The Serverless token is unavailable; local validation should
still cover the complete customer flow without fabricating a production host
or identity. Node 24 is available in the current development environment and
supports stripping erasable TypeScript syntax for tests.

**Sources**:

- [Node.js TypeScript support](https://nodejs.org/api/typescript.html):
  native type stripping supports erasable TypeScript syntax; TypeScript
  compilation/type checking still uses `tsc`.
- [Vite TypeScript features](https://vite.dev/guide/features.html): use
  `tsc --noEmit` to perform type checking.

## Telegram-native inquiry and conversation

**Decision**: The primary inquiry launch is an inline `web_app` button in the
private bot chat. The Mini App calls its authenticated same-host inquiry
endpoint; the endpoint takes the customer only from verified `ctx.initData`,
persists an idempotent cart snapshot, and uses `api.answerWebAppQuery` with the
verified `query_id` to publish a concise customer-originated result in the
originating chat. It then queues administrator notification and a bot-authored
message with customer controls. Telegram may close the Mini App when the
customer-originated result is answered, so the bot chat—not an in-app
confirmation view—is the primary success surface. The Bot API relays later
messages between the customer and active administrators.

**Rationale**: `answerWebAppQuery` returns a Web App result to the chat where
the app was launched and may close the Mini App, unlike `sendData`, which is
limited to reply-keyboard launches and closes the Mini App. The inquiry
remains a server-side business record regardless of whether Telegram delivery
succeeds. Use the existing admin callback/message handlers for mode changes,
reply routing, and close actions; do not build a separate admin web interface.

**Operational rules**:

- The setting is store-wide, disabled by default, and changed only by an
  authenticated active administrator callback.
- The server rechecks the setting at inquiry submission. It snapshots
  available products, quantities, prices, total, verified customer identity,
  and a stable submission ID; it never creates an order.
- A unique `(customer_id, submission_id)` makes client retries idempotent. A
  customer-thread row keyed by customer allows only one active inquiry at a
  time. The customer or an active administrator can close it.
- The inquiry is committed before Bot API delivery. Track each delivery
  separately and surface failures; never delete the inquiry when a Telegram
  API call fails.
- `query_id` is optional in the general init-data shape and answer delivery is
  one-shot. Do not retry an uncertain `answerWebAppQuery` blindly. Keep the
  inquiry and show a truthful recovery status; test the actual inline launch
  and method support on a test bot before production. When possible, send a
  separate bot-authored control/recovery message to the verified customer
  chat. It must not be presented as a customer-originated post; if that also
  fails, show the saved-but-not-delivered state in the app and to admins.
- Relayed messages are tagged with the inquiry ID and are not stored as
  message bodies by the application. Persist only delivery metadata needed
  for retries, authorization, deduplication, and audit. Use Bot API
  `copyMessage` for supported message types and give an explicit response for
  unsupported types.
- Customer and administrator close actions are callback buttons. Verify the
  callback's Telegram user against the inquiry owner or active-admin table;
  never trust the inquiry ID in callback data by itself.

**Rejected alternatives**:

- `sendData`: requires a reply-keyboard launch and closes the app, so it
  conflicts with an in-app submit/retry experience.
- `shareMessage`: lets the customer choose a destination and does not ensure
  that the inquiry reaches this store's bot/admins.
- Manual administrator outreach: a numeric Telegram ID does not make an
  administrator's client able to start a private chat with that customer.
- Direct admin-to-customer chat: bots do not create a private human-to-human
  Telegram conversation; the bot must mediate both directions.
- Telegram contact/location requests, invoice/payment, CloudStorage,
  `requestWriteAccess`, haptics, and popups: not needed for this inquiry MVP.
  Reconsider contact sharing only for a later conventional checkout, and
  payments only in a dedicated payment feature.

**Sources**:

- [Telegram Mini Apps: Web App methods and init data](https://core.telegram.org/bots/webapps):
  inline launch, `query_id`, `answerWebAppQuery`, `sendData`,
  `requestWriteAccess`, and other host APIs.
- [Telegram Bot API: `answerWebAppQuery`, `copyMessage`, callback queries](https://core.telegram.org/bots/api):
  result delivery, message copy, callback sender identity, and supported Bot
  API operations.
- Project [tgcloud SDK reference](../../tgcloud-sdk.md): verified
  `ctx.initData`, dynamic `api.<method>` dispatch, and `BotApiError`.
