# Quickstart Validation: Shopping Flow MVP

This guide validates the serverless modules after implementation. It does not
apply migrations or deploy code automatically.

## Prerequisites

1. Node.js, npm, and the project dependency from `package.json`.
2. A configured `tgcloud` login for runtime scenarios. Until the token is
   available, perform static checks and keep runtime checks pending.
3. A test Telegram user, at least two configured administrator IDs, and test
   products.

## Deployed module inventory

The deployed JavaScript surface is:

- `schema.js` — named SQLite table declarations;
- `lib/auth.js`, `lib/cart.js`, `lib/catalog.js`, `lib/catalog-commands.js`,
  `lib/localization.js`, `lib/logging.js`, `lib/notifications.js`,
  `lib/orders.js`, and `lib/validation.js` — shared runtime modules;
- `endpoints/catalog.js` — `POST /api/catalog`;
- `endpoints/cart.js` — `POST /api/cart`;
- `endpoints/orders.js` — `POST /api/orders`;
- `handlers/message.js` — administrative slash/JSON commands and notification
  retry;
- `handlers/callback_query.js` — catalog publish/hide callback actions.

Relative imports between deployed modules include the `.js` extension. Runtime
modules import only `sdk`, `sdk/db`, and project modules under `tgcloud/`.

## Module boundary checklist

Before accepting a deployed module, verify:

- relative project imports use the `.js` extension;
- runtime imports come only from `sdk`/`sdk/db` or project modules under
  `tgcloud/`;
- no runtime module imports npm packages, accesses the filesystem, or reads
  local environment files;
- every database terminal operation is awaited;
- no foreign-key declaration is used; logical relationships are enforced by
  application code;
- endpoint functions receive `(input, ctx)` and derive identity from verified
  `ctx.initData`.

## Feature validation fixture outline

Use a deterministic fixture for local contract and integration tests:

- customer `telegram_id=1001` with `language=ru` and a consented phone;
- active administrators `telegram_id=2001` and `telegram_id=2002`;
- one published `in_stock` product with valid EAN-13 ID `2000000000008`;
- one hidden product with a distinct valid EAN-13 ID;
- an empty cart, a cart containing the published product, and a cart containing
  a previously visible product that is now hidden;
- a verified context fixture containing `ctx.initData.user.id=1001` and
  malformed/missing identity variants for negative tests.

## Local test checks

Local tests do not require a Telegram Serverless token, network access,
credentials, or a configured database:

```powershell
npm test
```

The local suite is divided into unit, contract, and integration tests. It uses
only deterministic fixtures and test doubles outside `tgcloud/`. Passing it is
evidence for business rules and module contracts, not for platform-specific
SDK or database behavior.

The customer-path contract and end-to-end local adapter scenario can also be
run directly:

```powershell
node --test test/contracts/shopping-flow.contract.test.mjs test/contracts/catalog-cart-order.contract.test.mjs test/integration/shopping-flow.integration.test.mjs
```

The integration scenario uses an in-memory repository, Telegram API double,
logger sink, and notification delivery adapter. It verifies catalog-to-cart-to-
order flow, persistence of the created order, per-administrator partial
delivery state, and redaction of phone/address values from logs.

Administrator authorization and status-transition scenarios are covered by the
SDK-free contract fixture:

```powershell
node --test test/contracts/admin-order-status.contract.test.mjs
```

The fixture verifies an active administrator, an inactive administrator with no
protected writes, valid history recording, invalid transitions, and terminal
orders.

Notification delivery state transitions and Bot API failure categories are
covered by a separate SDK-free contract fixture:

```powershell
node --test test/contracts/notification-delivery.contract.test.mjs
```

It verifies delivered records, retryable rate limits, non-retryable blocked
administrators, attempt counts, and retry timestamps. It does not prove live
Telegram credentials or network delivery.

Notification retry and localization checks:

```powershell
node --test test/contracts/notification-delivery.contract.test.mjs test/contracts/notifications.contract.test.mjs
```

These scenarios verify that eligible retryable deliveries are selected without
resending delivered or permanently failed records, that one administrator may
succeed while another remains failed, and that the immutable order snapshot is
rendered in `kk`, `ru`, and `en`. Retry logs contain only identifiers and
failure categories; customer phone, address, and other payload fields must not
appear. The functional delivery check is separate from the post-MVP statistical
95% target and does not require a Serverless token.

## Extension contract compatibility checks

The payment-provider and order post-processor extensions are contract-only MVP
interfaces. Run their SDK-free checks with the full local suite:

```powershell
node --test test/contracts/extensions.contract.test.mjs
```

Before accepting an adapter implementation, verify that:

1. every request and response declares the exact supported contract version;
2. order snapshots and order events are treated as immutable and contain no
   database, customer-mutation, or credential authority;
3. repeated operation/event idempotency keys produce one logical side effect;
4. changed snapshots under an existing key return a non-retryable conflict;
5. timeout or lost-response outcomes are reported as `unknown`, not as
   definitive failure;
6. terminal outcomes are not marked retryable;
7. error categories and stable codes contain no raw provider responses,
   credentials, card data, or stack traces;
8. payment adapters do not mutate application orders, carts, customers, or
   fulfilment state, and post-processors do not charge payments or alter the
   customer-facing order contract.

These checks validate the provider-neutral boundary only. They do not prove
provider credentials, webhooks, payment settlement, queue delivery, or
Telegram Serverless runtime behavior.

## Static checks

From the repository root:

```powershell
npm install
node --check tgcloud/schema.js
node --test test/schema.test.mjs
Get-ChildItem tgcloud\lib,tgcloud\endpoints,tgcloud\handlers -Filter *.js -Recurse |
  ForEach-Object { node --check $_.FullName }
git diff --check
```

Expected result: every deployed JavaScript module parses successfully and
there are no whitespace errors.

The local test suite and static checks are mandatory before opening a pull
request. Runtime-only checks remain pending until Serverless access is
available.

The import and database-operation review for T041 must confirm that every
terminal SDK operation (`.get()`, `.all()`, `.run()`, and `.returning()`)
is awaited, including operations returned from runtime repository methods.
Returning a raw terminal-operation promise from an adapter is not accepted as
evidence of compliance.

## Runtime scenarios

Use `npx tgcloud run` with the module names from the contracts. Example:

```powershell
npx tgcloud run endpoints/catalog '{}' --ctx '{ initData: { user: { id: 1001 } } }'
npx tgcloud run endpoints/cart '{"operation":"get"}' --ctx '{ initData: { user: { id: 1001 } } }'
npx tgcloud run endpoints/orders '{"submission_id":"submission-runtime-1","phone":"+77001234567","phone_consent":{"confirmed":true,"source":"explicit"},"fulfilment":{"type":"pickup"},"language":"ru"}' --ctx '{ initData: { user: { id: 1001 } } }'
```

The `--ctx` fixture represents context already verified by the Telegram
Serverless platform; it is not a client-supplied identity and must not be used
as evidence that application code can trust an arbitrary `user.id`. Runtime
validation MUST also cover missing or malformed `ctx.initData.user` and verify
the platform's freshness/replay guarantees.

For handler checks, use Telegram update payloads with `npx tgcloud run
handlers/message` and `npx tgcloud run handlers/callback_query`. Handler
identity must come from the platform-provided update/context boundary; do not
use a client-supplied ID as an authorization substitute.

Runtime prerequisites:

- `npx tgcloud login` must have configured the project credentials;
- the project must be linked to the intended bot;
- the database schema must already be migrated before endpoint scenarios;
- active administrator rows, customer/cart data, and test products must exist;
- Bot API delivery scenarios require a reachable bot token and administrator
  chats that can receive messages.

Without a Serverless token, run all local tests and static checks, but mark
runtime results as pending rather than simulating successful platform access.

Expected application error codes include:

- catalog: `AUTHENTICATION_REQUIRED`, `ADMIN_NOT_AUTHORIZED`,
  `INVALID_INPUT`, `INVALID_AVAILABILITY`, `PRODUCT_NOT_FOUND`,
  `PRODUCT_HIDDEN`, `INVALID_PRODUCT_ID`;
- cart: `INVALID_INPUT`, `INVALID_PRODUCT_ID`, `INVALID_QUANTITY`,
  `PRODUCT_NOT_FOUND`, `PRODUCT_HIDDEN`;
- orders: `INVALID_INPUT`, `INVALID_SUBMISSION`, `INVALID_PHONE`,
  `INVALID_PHONE_CONSENT`, `INVALID_FULFILMENT`,
  `INVALID_DELIVERY_ADDRESS`, `EMPTY_CART`, `PRODUCT_NOT_FOUND`,
  `PRODUCT_HIDDEN`;
- administrator commands: `ADMIN_NOT_AUTHORIZED`, `ORDER_NOT_FOUND`,
  `INVALID_STATUS`, `INVALID_STATUS_TRANSITION`,
  `STATUS_PERSISTENCE_FAILED`, `NO_RETRYABLE_DELIVERIES`.

Invalid platform init data remains a platform authentication failure and must
not be converted into a generic application error.

Verify:

1. Published products are returned; hidden products are absent.
2. A customer can create, update, and remove cart items; totals recalculate.
3. Empty carts, invalid phone numbers, missing delivery addresses, and hidden
   products produce localized endpoint errors without creating orders.
4. Valid pickup and delivery requests create one `created` order with item and
   price snapshots.
5. Repeating the same `submission_id` returns the same order and creates no
   second order; a new key is independent.
6. Notification records cover every active administrator and preserve orders
   when one delivery fails. Run the retry command as an active administrator
   with and without an order ID, confirm eligible retryable failures are
   processed, permanent failures and delivered records are skipped, and
   localized retry errors are returned. Confirm that initial order creation
   dispatches one delivery attempt per active administrator and that a
   repeated submission does not resend existing notification records. This is
   a functional check; statistical measurement of the 95% target is deferred
   to a later load-validation stage.
7. Only `created -> confirmed -> completed`, `created -> cancelled`, and
   `confirmed -> cancelled` succeed.
8. Non-administrators cannot read or mutate catalog-management or order-status
   data.

The MVP does not measure the under-3-minute customer-flow target or the
under-2-minute administrator-flow target. Both timing targets, together with
the 95% order and notification targets, require a separate post-MVP load and
usability validation stage.

## Schema review and recovery gate (T010)

Complete this review before any migration application command. The read-only
`npx tgcloud migrate --dry-run` command is explicitly permitted during this
review; record approval before any non-dry-run migration application command:

1. Compare `tgcloud/schema.js` with `data-model.md` and the order contract.
   Confirm that the named `orders` table contains the immutable snapshot and
   required fulfilment/status fields; `order_id` is unique; and
   `uidx_orders_customer_submission` covers exactly `(customer_id,
   submission_id)`. Confirm the order checks for status, fulfilment type,
   non-negative total, and delivery address are present.
2. Review related indexes and checks for `customers`, `products`, `carts`,
   `cart_items`, `order_status_history`, and `notification_deliveries`.
   Confirm that logical relationships remain application-enforced because the
   platform does not support usable foreign keys.
3. Inspect the schema diff using the CLI's read-only mode:

   ```powershell
   npx tgcloud status
   npx tgcloud migrate --dry-run
   ```

   Save the proposed changes and classify each as safe, warning, manual, or
   undocumented. `npx tgcloud status` is an offline local check and may run
   without Serverless access; the live `migrate --dry-run` diff requires cloud
   access. The dry-run computes and displays the live diff but applies no
   changes.
4. Confirm the provider's recovery capabilities before applying anything.
   The current SDK and CLI documentation do not document a database restore,
   backup/export, or snapshot operation. Therefore restore is currently
   unavailable/unverified, not an assumed migration prerequisite. Record the
   provider's explicit capability and owner if a supported recovery mechanism
   is supplied; otherwise block migration unless the manual-recovery gate in
   step 5 is approved.
5. Record the rollback/recovery plan. For additive changes, stop and use a
   provider-confirmed restore only if one exists. For destructive or type
   changes, do not rely on deleting a declaration: the SDK requires
   `.deprecated('reason')` for drops and manual SQL for type changes. If restore
   remains unavailable or unverified, use a reviewed forward repair or manual
   SQL recovery procedure, with compatibility checks and a re-run of the
   read-only diff and smoke checks. Never test rollback against production
   without an approved recovery procedure.

`npx tgcloud push` records/deploys the schema and reports what the database
would change; it does not apply database changes. `npx tgcloud migrate` is a
separate, interactive operation that applies the reviewed diff. A push is not
approval to migrate, and a successful local parse or test is not evidence that
cloud schema changes have been applied.

## Migration and deployment gate

After schema review and approval:

```powershell
npx tgcloud status
npx tgcloud push
npx tgcloud migrate
npx tgcloud webhook
```

`push` and `migrate` are separate controlled operations. The dry-run is part of
schema review; do not run a non-dry-run migration application command until the
schema diff and rollback/recovery approach are reviewed and approved.

## Catalog → cart → order compatibility gate (#73)

The SDK-free contract test `test/contracts/catalog-cart-order.contract.test.mjs`
uses one injected repository and shared state for the complete customer path.
It verifies that a published catalog ID propagates through cart mutation and
order creation, that order snapshots revalidate the current product price,
quantity and immutable product fields, and that hidden products are excluded
or rejected. Run it with:

```powershell
npm test -- test/contracts/catalog-cart-order.contract.test.mjs
```
