---

description: "Implementation tasks for Shopping Flow MVP"
---

# Tasks: Shopping Flow MVP

**Input**: Design documents from
`docs/specifications/001-shopping-flow/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`,
`contracts/`, and `quickstart.md`

**Tests**: Local validation uses the Node.js built-in test runner with unit,
contract, and deterministic integration tests outside `tgcloud/`. Runtime
validation uses the contract scenarios and `quickstart.md`; platform checks
requiring a Serverless token remain separate.

**Execution tracking**: GitHub Issues linked below are the source of truth for
task status, implementation progress, blockers, validation results, and related
commits or pull requests. This document remains the ordered design task list;
project decisions remain in the specification and contracts.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Create the deployed module layout without changing runtime
behavior.

- [x] [T001](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/2) Create the planned `tgcloud/lib/`, `tgcloud/endpoints/`, and
  `tgcloud/handlers/` module files with `.js` extensions, preserving the
  existing `tgcloud/handlers/message.js` entry point
- [x] [T002](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/3) [P] Add a shared module boundary checklist to
  `docs/specifications/001-shopping-flow/quickstart.md` covering SDK-only
  imports, `.js` relative imports, and awaited database operations
- [x] [T003](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/4) [P] Add a feature validation fixture outline to
  `docs/specifications/001-shopping-flow/quickstart.md` for a test customer,
  two administrators, published products, and a hidden product

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Implement the schema, trust boundaries, common validation, and
logging primitives required by every user story.

**Checkpoint**: No user story implementation begins until this phase is
complete and the schema review has passed.

- [x] [T004](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/5) Define the named SQLite tables, indexes, checks, timestamps, and
  logical relationships in `tgcloud/schema.js` for Customer.id,
  Customer.telegram_id, Customer.username, Customer.display_name,
  Customer.phone, Customer.phone_consent_source, Customer.language, Customer.created_at,
  Customer.updated_at, Administrator.telegram_id, Administrator.is_active,
  Administrator.created_at, Administrator.updated_at, Product.id, Product.name,
  Product.description, Product.images, Product.price_kzt,
  Product.attributes, Product.is_published, Product.availability_status,
  Product.created_at,
  Product.updated_at, Cart.customer_id, Cart.updated_at, CartItem.cart_id,
  CartItem.product_id, CartItem.quantity, Order.customer_id,
  Order.submission_id, Order.status, Order.fulfilment_type, Order.total_kzt,
  Order.order_id, Order.created_at, Order.updated_at, Order.items_snapshot,
  including the database-enforced unique index on
  `(Order.customer_id, Order.submission_id)`,
  OrderStatusHistory.order_id,
  OrderStatusHistory.previous_status, OrderStatusHistory.next_status,
  OrderStatusHistory.actor_telegram_id, OrderStatusHistory.reason,
  OrderStatusHistory.created_at, NotificationDelivery.order_id,
  NotificationDelivery.administrator_telegram_id, NotificationDelivery.status,
  NotificationDelivery.attempt_count, NotificationDelivery.next_attempt_at,
  NotificationDelivery.last_error, NotificationDelivery.sent_at,
  NotificationDelivery.created_at, and NotificationDelivery.updated_at as
  specified in `data-model.md`
- [x] [T005](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/6) Implement trust-boundary validation and stable categorized errors in
  `tgcloud/lib/validation.js` for Customer.phone, Customer.phone_consent_source,
  Customer.language, Product.images,
  Product.id, Product.price_kzt, CartItem.quantity, Order.fulfilment_type,
  Order.submission_id, and delivery address rules from `data-model.md`
- [x] [T006](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/7) [P] Implement locale selection, three-language system messages,
  `Asia/Almaty` display formatting, and primary-language product text handling
  in `tgcloud/lib/localization.js` for Product.name, Product.description, and
  Customer.language from `data-model.md`
- [x] [T007](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/8) [P] Implement structured redacted logging with correlation IDs in
  `tgcloud/lib/logging.js`, excluding raw init data, tokens, credentials, and
  unnecessary customer or order payloads
- [x] [T008](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/9) Implement verified Mini App customer resolution and active
  administrator authorization helpers in `tgcloud/lib/auth.js`, using
  platform-verified `ctx.initData.user.id` and
  Administrator.telegram_id / Administrator.is_active from `data-model.md`;
  reject missing or malformed verified identity and never accept a
  client-supplied user ID
- [ ] [T009](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/10) Verify that the documented SDK supports the selected single-row
  atomic order insert, the database-enforced unique index on
  `(customer_id, submission_id)`, and uniqueness-conflict replay handling;
  document the limitation against multi-row transactions in
  `docs/specifications/001-shopping-flow/research.md`
- [ ] [T010](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/11) Review the schema diff and migration/recovery approach in
  `docs/specifications/001-shopping-flow/quickstart.md` before any
  `tgcloud migrate` command

## Phase 3: User Story 1 - Browse and Select a Product (Priority: P1) 🎯 MVP

**Goal**: Customers can view published products and inspect a product card
without seeing hidden products.

**Independent Test**: With one published and one hidden product, the catalog
endpoint returns only the published product and its complete card data.

### Implementation

- [x] [T011](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/12) [P] [US1] Implement published-product queries and product-card
  mapping in `tgcloud/lib/catalog.js` for Product.name,
  Product.description, Product.images, Product.price_kzt,
  Product.attributes, Product.is_published, and Product.availability_status from
  `data-model.md`; support the `in_stock` catalog filter
- [x] [T012](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/13) [US1] Implement the Mini App `catalog` endpoint contract in
  `tgcloud/endpoints/catalog.js`, deriving the caller from verified init data
  and returning the shapes in `contracts/catalog.md`
- [x] [T013](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/14) [US1] Add localized not-found and hidden-product handling to
  `tgcloud/endpoints/catalog.js` using `tgcloud/lib/validation.js` and
  `tgcloud/lib/localization.js`
- [x] [T014](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/15) [US1] Implement authorized catalog create, edit, publish, and hide
  command handling in `tgcloud/handlers/message.js` and
  `tgcloud/lib/catalog.js`, enforcing Administrator.telegram_id and
  Administrator.is_active from `data-model.md`; store only external image
  URL/key and metadata in Product.images, with optional Telegram file_id.
  The MVP accepts a pre-existing HTTPS URL or storage key and does not upload
  image bytes or select/configure an object-storage provider.
- [ ] [T015](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/16) [US1] Run the catalog scenarios in
  `docs/specifications/001-shopping-flow/quickstart.md` and verify that
  unauthorized users receive no administrative catalog data and that the
  `in_stock` filter returns only published available products

**Checkpoint**: Published catalog browsing and product administration are
independently demonstrable.

## Phase 4: User Story 2 - Build a Cart (Priority: P1)

**Goal**: A customer can add, update, remove, and review products in a
personal cart with recalculated totals.

**Independent Test**: A customer can perform every cart operation, see totals
change, and cannot submit a hidden product.

### Implementation

- [x] [T016](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/17) [P] [US2] Implement customer/cart ownership queries and cart item
  mutations in `tgcloud/lib/cart.js` for Cart.customer_id,
  CartItem.product_id, CartItem.quantity, and the unique cart/product pair
  from `data-model.md`
- [x] [T017](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/18) [US2] Implement cart total calculation from current Product.price_kzt
  and Product.is_published in `tgcloud/lib/cart.js`, never treating a client
  total as order truth
- [x] [T018](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/19) [US2] Implement the Mini App `cart` endpoint contract in
  `tgcloud/endpoints/cart.js` using the operations and response shape in
  `contracts/cart.md`
- [x] [T019](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/20) [US2] Reject invalid quantities and newly adding hidden products in
  `tgcloud/endpoints/cart.js` using CartItem.quantity and Product.is_published
  citations from `data-model.md`
- [ ] [T020](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/21) [US2] Run the cart scenarios in
  `docs/specifications/001-shopping-flow/quickstart.md`, including a hidden
  item already present in a cart

**Checkpoint**: Cart behavior is independently demonstrable and preserves
customer ownership.

## Phase 5: User Story 3 - Create an Order (Priority: P1)

**Goal**: A customer can submit a valid pickup or delivery order without
payment, with a stable immutable snapshot.

**Independent Test**: Valid pickup and delivery submissions create one
`created` order; invalid submissions create none; a repeated submission key
returns the original order.

### Implementation

- [X] [T021](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/22) [P] [US3] Implement order input normalization and fulfilment
  validation in `tgcloud/lib/orders.js` for Customer.phone,
  Customer.phone_consent_source, Customer.language,
  Order.fulfilment_type, Order.submission_id, and delivery address/comment
  rules from `data-model.md`
- [X] [T022](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/23) [US3] Implement current-product revalidation, immutable item
  snapshot construction, and KZT total calculation in
  `tgcloud/lib/orders.js` for Product.is_published, Product.price_kzt,
  Order.items_snapshot, and Order.total_kzt from
  `data-model.md`
- [ ] [T023](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/24) [US3] Implement atomic order creation and duplicate submission
  handling in `tgcloud/lib/orders.js` for Order.customer_id,
  Order.order_id, Order.submission_id, Order.status, Order.created_at, and
  Order.items_snapshot from `data-model.md`, using the single-row insert
  strategy selected by T009; replay a duplicate only after a documented
  conflict-specific signal or runtime-confirmed lost uniqueness race proves
  the conflict, otherwise preserve/propagate the original error and leave
  replay behavior pending
- [X] [T024](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/25) [US3] Implement the Mini App `orders` endpoint contract in
  `tgcloud/endpoints/orders.js` with the success and EndpointError shapes in
  `contracts/order.md`
- [X] [T025](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/26) [US3] Persist the order before any external Telegram API call and
  create durable notification records for each active administrator in
  `tgcloud/lib/orders.js` for NotificationDelivery.order_id,
  NotificationDelivery.administrator_telegram_id, and NotificationDelivery.status
  from
  `data-model.md`
- [ ] [T026](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/27) [US3] Run order validation scenarios from
  `docs/specifications/001-shopping-flow/quickstart.md` for empty carts,
  hidden products, changed prices, invalid phones, missing delivery address,
  pickup, delivery, and repeated submission IDs

**Checkpoint**: Order creation is independently demonstrable and payment-free.

### Extension contracts

- [x] [T027](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/28) [P] [US3] Define the payment-provider extension interface and
  compatibility examples in
  `docs/specifications/001-shopping-flow/contracts/payment-provider.md`
- [x] [T028](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/29) [P] [US3] Define the order post-processor extension interface and
  retry-safety examples in
  `docs/specifications/001-shopping-flow/contracts/post-processor.md`
- [x] [T029](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/30) [US3] Add contract compatibility checks for payment-provider and
  post-processor extensions to
  `docs/specifications/001-shopping-flow/quickstart.md` without implementing
  payment collection or external fulfillment

## Phase 6: User Story 4 - Manage Catalog and Orders (Priority: P1)

**Goal**: Authorized administrators can manage products and valid order status
transitions; unauthorized users cannot access administrative data.

**Independent Test**: An active administrator can perform supported catalog
actions and valid status transitions, while an unauthorized Telegram ID and
invalid transition produce no protected write.

### Implementation

- [X] [T030](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/31) [P] [US4] Implement centralized administrator command parsing and
  refusal behavior in `tgcloud/handlers/message.js` using
  Administrator.telegram_id and Administrator.is_active from `data-model.md`
- [X] [T031](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/32) [US4] Implement callback acknowledgement and action routing in
  `tgcloud/handlers/callback_query.js`, delegating all mutations to shared
  `tgcloud/lib/` modules
- [X] [T032](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/33) [US4] Implement order status transition validation and history writes
  in `tgcloud/lib/orders.js` for Order.status and OrderStatusHistory.order_id,
  OrderStatusHistory.previous_status, OrderStatusHistory.next_status,
  OrderStatusHistory.actor_telegram_id, OrderStatusHistory.reason,
  OrderStatusHistory.created_at, and Order.status from
  `data-model.md`; use awaited separate writes with a compensating status
  update when history persistence fails, and emit a categorized recovery log
- [X] [T033](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/34) [US4] Implement administrator order-status commands and localized
  confirmations in `tgcloud/handlers/message.js` according to
  `contracts/admin.md`
- [X] [T034](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/35) [US4] Reject completed-order mutations and all invalid transitions
  without a database write in `tgcloud/lib/orders.js`, preserving the terminal
  Order.status invariant from `data-model.md`; return
  `STATUS_PERSISTENCE_FAILED` when compensation cannot restore a consistent
  order/history state
- [X] [T035](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/36) [US4] Run administrator authorization and status-transition
  scenarios from `docs/specifications/001-shopping-flow/quickstart.md`,
  including partial permissions and terminal orders

**Checkpoint**: Catalog and order administration is independently demonstrable.

## Phase 7: User Story 5 - Notify Administrators (Priority: P1)

**Goal**: Every active administrator receives the fulfilment information for a
  newly created order, and failed delivery remains diagnosable and retryable.

**Independent Test**: A valid order creates one notification record per active
administrator; successful sends are marked delivered, failed sends preserve the
order, and the administrator retry command can reprocess failures.

### Implementation

- [X] [T036](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/37) [P] [US5] Implement localized fulfilment notification rendering in
  `tgcloud/lib/notifications.js` from the immutable Order.items_snapshot,
  using Order.total_kzt, Order.fulfilment_type, Customer.phone, and
  NotificationDelivery data-model fields
- [X] [T037](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/38) [US5] Implement Telegram delivery and categorized Bot API failure
  handling in `tgcloud/lib/notifications.js`, recording
  NotificationDelivery.status, NotificationDelivery.attempt_count,
  NotificationDelivery.last_error, NotificationDelivery.sent_at,
  NotificationDelivery.updated_at, and NotificationDelivery.next_attempt_at from
  `data-model.md`
- [X] [T038](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/39) [US5] After T037, implement administrator-triggered notification retry in
  `tgcloud/handlers/message.js` and `tgcloud/lib/notifications.js`, selecting
  failed NotificationDelivery records and honoring retry metadata without
  exposing customer payloads in logs
- [X] [T039](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/40) [US5] Verify per-administrator partial success, retry behavior,
  localized output, privacy redaction, and functional notification delivery;
  defer statistical 95% measurement to the later load-validation stage
  using `docs/specifications/001-shopping-flow/quickstart.md`

**Checkpoint**: Notification delivery and retry diagnosis are independently
demonstrable.

## Phase 8: Polish and Cross-Cutting Validation

**Purpose**: Validate the complete MVP against the specification and release
controls.

- [X] [T040](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/41) [P] Update `docs/specifications/001-shopping-flow/quickstart.md`
  with the final module names, runtime commands, expected errors, and any
  serverless-token prerequisites discovered during implementation
- [X] [T041](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/42) [P] Review every deployed import and database terminal operation in
  `tgcloud/` for SDK-only imports, `.js` relative imports, and `await` usage
- [X] [T042](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/43) Run the complete quickstart validation, `node --check` for every
  deployed module, `git diff --check`, a security review follow-up, and a
  secret/log redaction review
- [X] [T043](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/81) Wire order creation to the Telegram notification delivery adapter
  so pending NotificationDelivery records are dispatched to active
  administrators while preserving per-administrator partial success and
  retryable failure state; add endpoint/service contract coverage
- [ ] [T044](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/82) Apply the deferred JavaScript naming refactoring from
  `docs/development/naming.md`; implementation is blocked until the user
  explicitly requests this refactoring, and must preserve external
  schema/API names unless separately approved
- [ ] [T045](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/44) Review schema changes and migration/recovery state, then document
  the approved `tgcloud push` and separate `tgcloud migrate` sequence in
  `docs/specifications/001-shopping-flow/quickstart.md`
- [ ] [T046](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/45) Run `/speckit-converge` after implementation and resolve every
  remaining specification, contract, or validation gap before release

## Phase 9: Local Test Foundation

**Purpose**: Establish deterministic local evidence before a Telegram
Serverless token is available. These tasks do not replace runtime validation
for SDK, database, Bot API, migration, or webhook behavior.

- [X] [T047](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/51) [P] Add the Node.js built-in test runner, test directory conventions,
  smoke test, and local/runtime validation boundary documentation
- [X] [T048](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/52) Add deterministic contract fixtures and assertions for the auth,
  catalog, cart, and order input/output/error boundaries; depends on T047
- [X] [T049](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/53) Add local repository, Telegram API, logger, and notification doubles
  and integration scenarios for the catalog-to-order vertical slice; depends
  on T048

## Phase 10: Contract and Flow Audit Remediation

**Purpose**: Close all eight locally verifiable contract and data-flow findings
from the shopping-flow audit. These tasks have deterministic local regression
coverage; runtime SDK/database/Bot API behavior remains subject to T045.

- [X] [T050](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/88) [A4] Reject `add` for hidden products even when a cart line already exists; preserve the existing line and add regression coverage in `test/unit/cart.test.mjs`
- [X] [T051](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/87) [A8] Guard cart line multiplication, aggregate totals, and quantity increments with safe-integer checks; cover overflow boundaries in `test/unit/cart.test.mjs`; depends on T050
- [X] [T052](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/86) [A1] Return an existing order for a validated customer/submission key before cart or product validation; preserve the stored response and avoid replay side effects; cover changed/empty cart replay in `test/unit/orders.test.mjs`
- [X] [T053](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/89) [A3] Compare-and-set order status against the previously read state, reject stale transitions, and compensate history failure without overwriting newer status; cover concurrent status changes in `test/unit/orders.test.mjs`; depends on T052
- [X] [T054](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/84) [A6] Include one minimal customer identifier (display name, username, or Telegram ID) in localized administrator order notifications; test required output in `test/contracts/notifications.contract.test.mjs`
- [X] [T055](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/85) [A5] Log production notification delivery failures from the delivery service using redacted structured fields; verify Bot API failure logging and privacy in `test/contracts/notification-delivery.contract.test.mjs` and `test/integration/shopping-flow.integration.test.mjs`; depends on T054
- [X] [T056](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/90) [A7] Recheck current administrator active state before retrying each notification and exclude inactive recipients; cover deactivation in `test/contracts/notification-delivery.contract.test.mjs`; depends on T055
- [X] [T057](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/83) [A2] Claim notification attempts with compare-and-set and a 60-second lease, persist uncertain outcomes, and retry at-least-once after lease expiry with explicit duplicate-risk logging; cover persistence failure and retry in `test/contracts/notification-delivery.contract.test.mjs`; depends on T054-T056

## Phase 11: Memory and Concurrent State Hardening

**Purpose**: Bound notification retry memory and ensure competing notification
or cart operations cannot overwrite or lose newer persisted state.

- [X] [T058](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/91) Page eligible notification retry candidates in ascending ID order with a maximum batch of 100; verify bounded page size and scanning past inactive recipients in `test/contracts/notification-delivery.contract.test.mjs`
- [X] [T059](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/92) Persist delivery outcomes only when notification state and claimed attempt count still match; a stale attempt returns skipped and cannot overwrite a newer result; test a send that crosses lease expiry in `test/contracts/notification-delivery.contract.test.mjs`
- [X] [T060](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/93) Make cart creation, add, update, and remove atomic database operations; guard concurrent-add overflow and verify no lost increments in `test/unit/cart.test.mjs`; keep DB adapter behavior behind the repository boundary

## Dependencies and Execution Order

### Phase Dependencies

- Setup (Phase 1) has no prerequisites.
- Foundational (Phase 2) depends on Setup and blocks every user story.
- User stories depend on Foundational and follow the dependency graph below.
- Polish depends on all MVP user stories and completed runtime validation.
- Local Test Foundation T047 has no Serverless prerequisite and should be
  completed before T048; T049 depends on T048. Runtime-only limitations remain
  explicitly pending until a token is available.
- Audit remediations T050-T057 have local regression tests and do not require a
  Serverless token to validate business logic. T051 follows T050, T053 follows
  T052, and T055-T057 follow the notification-rendering/production-logging/
  active-recipient sequence. T045 remains the gate for live database and Bot
  API evidence; no migration is claimed complete by local tests.
- T058-T060 are independent of each other and use local repository doubles;
  SDK SQL behavior and live concurrency remain part of the T045 runtime gate.

### User Story Dependency Graph

```text
Foundational
    ├──> US1 Catalog
    └──> US2 Cart ───> US3 Orders ───> US5 Notifications
             └──────────────> US4 Administration
US1 Catalog ────────────────> US4 Administration
US4 Administration ─────────> US5 Notifications
```

- **US1**: Depends only on Foundational.
- **US2**: Depends on Foundational and the Product schema from US1's shared
  catalog boundary.
- **US3**: Depends on US1 product queries and US2 cart behavior.
- **US4**: Depends on US1 catalog actions and US3 order/status entities.
- **US5**: Depends on US3 order creation and US4 administrator authorization.

### Parallel Opportunities

- T002 and T003 can run in parallel after T001.
- T006 and T007 can run in parallel with T005; T008 can run in parallel with
  T006/T007 after the schema names are agreed.
- T011 can run in parallel with T012; T016 can begin after the shared schema
  foundation while T014 remains catalog-specific.
- T027 and T028 can run in parallel; T033 and T034 can run in parallel after
  the order snapshot contract exists.
- T037 must complete the notification delivery state and retry metadata behavior
  before T038 implements administrator-triggered retry.

## Parallel Example: User Story 1

```text
Task: T011 Implement published-product queries in tgcloud/lib/catalog.js
Task: T012 Implement the catalog endpoint in tgcloud/endpoints/catalog.js
```

## Parallel Example: User Story 5

```text
Task: T036 Implement notification rendering in tgcloud/lib/notifications.js
Task: T037 Implement Telegram delivery failure handling in the same module
```

## Implementation Strategy

### MVP First

1. Complete Setup and Foundational phases.
2. Complete T047-T049 so every subsequent module has local validation seams.
3. Implement US1 catalog and validate it independently.
4. Implement US2 cart and validate it independently.
5. Implement US3 order creation and validate idempotency and snapshots.
6. Implement US4 administration and US5 notifications.
7. Run Polish validation and `/speckit-converge`.

### Incremental Delivery

Each story must preserve the contracts and data invariants already delivered.
Do not begin payment integration, quantitative inventory, delivery pricing, or
automatic scheduler work in this MVP.

## Completion Criteria

- Every task uses the required checkbox, sequential ID, optional `[P]` marker,
  story label where required, and an exact file path.
- Every constrained field in `data-model.md` is cited by an implementing task.
- Every user story has an independent test criterion and validation task.
- The MVP remains within the approved scope and constitution gates.

## Compatibility validation

- [x] [#73](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/73) Add an SDK-free
  shared-state contract test for catalog-visible product → cart add → order
  creation, including product ID propagation, publication visibility, current
  price revalidation, quantity, immutable snapshot fields, total, and hidden
  product rejection.
