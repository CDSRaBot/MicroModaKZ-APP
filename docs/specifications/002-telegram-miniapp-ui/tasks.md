# Tasks: Telegram Mini App Shopping UI

**Input**: Design documents from
`docs/specifications/002-telegram-miniapp-ui/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`,
`contracts/ui.md`, and `quickstart.md`

**Execution tracking**: Tasks are grouped by user story so the catalog/detail
example can be implemented and reviewed as the first independently visible
slice. Local fixture behavior must never be used as production authentication
or as a production fallback. Every unchecked task is tracked in the
`MicroModaKZ Development` GitHub Project; issue links and area assignments are
listed below. Completed tasks remain checked as delivery history.

## Phase 1: Setup

**Purpose**: Add the smallest reproducible build and static hosting path.

- [X] T001 Add Vite and TypeScript development dependencies and scripts for `dev`, `typecheck`, `build`, `preview`, and build-before-push `deploy` in `package.json`; update `package-lock.json`
- [X] T002 Create the root `index.html` and Vite config so the Mini App builds to `dist/` with the Telegram Web App script loaded before the frontend module
- [X] T003 Configure `tgcloud.jsonc` to serve `dist/` as the static Mini App while preserving the existing Serverless configuration
- [X] T004 Add a strict frontend TypeScript configuration in `tsconfig.json` targeting the supported browser runtime

## Phase 2: Foundational UI Boundaries

**Purpose**: Establish the endpoint, host, localization, and safe-preview seams
needed by all user stories.

- [X] T005 Define typed catalog, cart, order, and normalized endpoint-error contracts in `src/api/types.ts` from `contracts/ui.md` and `data-model.md`
- [X] T006 Implement the injected `ApiClient` interface and endpoint input mapping in `src/api/client.ts`; cover endpoint names, payload shapes, and safe error normalization in `test/ui/api-client.test.mjs`
- [X] T007 Implement the Telegram Serverless host adapter and explicit unavailable-host state in `src/api/serverless.ts` and `src/host/telegram.ts`; do not send raw init data or fabricate browser identity
- [X] T008 Implement supported locale selection and customer-facing message dictionaries in `src/i18n/messages.ts`, falling back to Russian for unsupported or missing Telegram language
- [X] T009 Implement shared screen/navigation and request-state primitives in `src/state/navigation.ts` and `src/app.ts` without introducing a framework runtime

## Phase 3: User Story 1 - Browse Catalog and Product Details (Priority: P1)

**Goal**: Customers can browse a photo-first catalog and inspect a product.

**Independent Test**: With injected catalog fixtures, the app shows empty,
loading, error, and populated states; viewport fixtures verify two, three, and
four columns with 3:4 imagery; opening a card shows the specified
single-column product detail without requiring a live Telegram token.

### Tests

- [X] T010 [P] [US1] Add catalog/detail render-state and responsive-layout tests in `test/ui/catalog.test.mjs`, covering 2/3/4 columns, 3:4 image framing, two-line title, empty/error states, and plain-text product content
- [X] T011 [P] [US1] Add image-loading tests in `test/ui/lazy-images.test.mjs` for visible images, a two-viewport prefetch margin, and deferred requests outside that range

### Implementation

- [X] T012 [US1] Implement catalog loading, empty, error, and populated views plus product-card selection in `src/app.ts` using `CatalogProduct` fields from `data-model.md` (`CatalogProduct.id`, `CatalogProduct.name`, `CatalogProduct.images`, `CatalogProduct.price_kzt`, `CatalogProduct.available`)
- [X] T013 [US1] Implement responsive photo-first catalog cards in `src/styles.css` with two phone columns, three intermediate columns, four desktop columns, and a 3:4 image frame
- [X] T014 [US1] Implement progressive product-image loading in `src/ui/lazy-images.ts` so visible images and images up to two viewport heights ahead load without requesting all catalog images at initial render
- [X] T015 [US1] Implement the single-column product detail in `src/app.ts` and `src/styles.css` with a two-line title area, image gallery, description, price, availability, and safe image fallback using `CatalogProduct.description`, `CatalogProduct.images`, `CatalogProduct.attributes`, and `CatalogProduct.price_kzt` from `data-model.md`

**Checkpoint**: Catalog and product detail are demonstrable with fixtures;
images load progressively and respect Telegram theme variables.

## Phase 4: User Story 2 - Review and Change the Cart (Priority: P1)

**Goal**: Customers can add a product, manage cart quantities, and review the
server-calculated total.

**Independent Test**: With injected cart fixtures and endpoint results,
add/update/remove refresh the displayed cart, unavailable items are marked,
and failed mutations are not shown as saved.

### Tests

- [X] T016 [P] [US2] Add cart state and action tests in `test/ui/cart.test.mjs` for empty, populated, unavailable, pending, successful, and failed mutations using `CartView.items` and `CartView.total_kzt` from `data-model.md`
- [X] T017 [P] [US2] Add product-detail add-to-cart interaction tests in `test/ui/product-cart.test.mjs` verifying quantity one and explicit continue-browsing/open-cart choices after success

### Implementation

- [X] T018 [US2] Implement cart read, add, update, and remove actions in `src/app.ts` through `ApiClient`, rendering only confirmed API-returned `CartView.items` and `CartView.total_kzt` from `data-model.md`
- [X] T019 [US2] Implement cart rows, quantity controls, empty and unavailable-item states, and mutation progress/error styling in `src/styles.css`
- [X] T020 [US2] Wire the Telegram bottom action button on product detail to add exactly one unit, show progress, block duplicate taps, and offer localized “Continue browsing” / “Open cart” choices in `src/host/telegram.ts` and `src/app.ts`

**Checkpoint**: Cart actions use existing endpoints only; server-returned totals
remain authoritative.

## Phase 5: User Story 3 - Submit an Order (Priority: P1)

**Goal**: Customers can submit pickup or delivery orders and recover from
uncertain outcomes without creating a new intent.

**Independent Test**: Fixture scenarios submit valid pickup and delivery,
preserve entered values after validation errors, reuse a stable ID after an
uncertain response, and render only the returned confirmation.

### Tests

- [X] T021 [P] [US3] Add checkout validation tests in `test/ui/checkout.test.mjs` for fulfilment, delivery address, phone consent, localized field errors, and preservation of entered draft values
- [X] T022 [P] [US3] Add submission-state tests in `test/ui/submission.test.mjs` for pending duplicate prevention, uncertain retry key reuse, reload recovery, and clearing the key after confirmation

### Implementation

- [X] T023 [US3] Implement checkout draft and pickup/delivery form in `src/app.ts` using `OrderDraft.phone`, `OrderDraft.phoneConsentConfirmed`, `OrderDraft.fulfilment.type`, `OrderDraft.fulfilment.address`, `OrderDraft.fulfilment.comment`, and `OrderDraft.language` from `data-model.md`
- [X] T024 [US3] Implement order submission ID lifecycle in `src/state/submission.ts`, storing only `SubmissionAttempt.submission_id` and state from `data-model.md` in session storage and reusing the key after uncertain outcomes
- [X] T025 [US3] Implement order confirmation and recoverable error states in `src/app.ts` using returned `OrderConfirmation.order_id`, `OrderConfirmation.status`, `OrderConfirmation.items`, `OrderConfirmation.total_kzt`, `OrderConfirmation.fulfilment`, and `OrderConfirmation.submission_id` from `data-model.md`
- [X] T026 [US3] Implement checkout form layout, keyboard-safe actions, and narrow-screen behavior in `src/styles.css`

**Checkpoint**: Pickup and delivery are demonstrable with fixtures; retries
reuse the same idempotency key and sensitive form data is not persisted.

## Phase 6: User Story 4 - Use Telegram Theme, Language, and Navigation (Priority: P1)

**Goal**: The app follows Telegram appearance and navigation while remaining
safe in browser preview.

**Independent Test**: Host fixtures verify `kk`, `ru`, and `en`, theme changes,
BackButton and bottom-button behavior; browser preview without the host shows
the safe open-in-Telegram state unless an explicit fixture client is injected.

### Tests

- [X] T027 [P] [US4] Add host behavior tests in `test/ui/host.test.mjs` for language fallback, Telegram theme-change events, BackButton navigation, MainButton progress/cleanup, and safe host-unavailable behavior

### Implementation

- [X] T028 [US4] Implement Telegram theme-change binding and cleanup in `src/host/telegram.ts` and `src/app.ts` so current theme parameters update while the app remains open, preserving the existing readiness and BackButton behavior
- [X] T029 [US4] Apply Telegram theme CSS variables, readable fallback styling, safe-area insets, and responsive viewport rules in `src/styles.css`
- [X] T030 [US4] Wire all catalog, cart, checkout, and error strings through `src/i18n/messages.ts` in Kazakh, Russian, and English; keep unknown error text safe
- [X] T031 [US4] Implement production host absence and explicit fixture-client handling in `src/app.ts` so no browser preview can submit through a fake identity

**Checkpoint**: Theme, localization, navigation, and preview boundaries pass
host-fixture checks.

## Phase 7: Polish and Cross-Cutting Validation

**Purpose**: Verify the complete customer flow and prepare the static build for
controlled deployment.

- [X] T032 Run all local UI and backend tests, `npm run typecheck`, `npm run build`, and verify the production preview against `quickstart.md`
- [X] T033 Verify image credits/licenses and ensure example images are replaceable product fixtures; document attribution in `docs/specifications/002-telegram-miniapp-ui/quickstart.md`
- [X] T034 Verify `dist/` is selected by `tgcloud.jsonc`, `npm run deploy` builds before push, no credentials or personal data are persisted/logged, and document live Telegram checks still pending Serverless access in `docs/specifications/002-telegram-miniapp-ui/quickstart.md`

## Phase 8: User Story 5 - Cart Inquiry and Bot-Mediated Conversation (Priority: P1)

**Goal**: When inquiry mode is enabled, customers can submit a separately
persisted cart inquiry, see its result in the private bot chat, and exchange
messages with active administrators through the bot. Either party can close
the single active inquiry for that customer.

**Independent Test**: With injected database and Bot API adapters, verify
server-authoritative mode and identity, immutable cart snapshot and
idempotency, one-active-thread enforcement, authorized close/reopen, both
relay directions, and explicit handling of partial or failed Telegram
delivery. On a test bot, verify the actual inline Mini App launch and
`answerWebAppQuery` behavior.

### Tests

- [X] T035 [P] [US5] Add inquiry setting and administrator callback tests in `test/unit/inquiry-callbacks.test.mjs` and `test/unit/inquiries.test.mjs` for default-disabled mode, active-admin authorization, persistent changes, and refusal of inactive or unknown administrators
- [X] T036 [P] [US5] Add inquiry endpoint contract tests in `test/unit/inquiry-endpoints.test.mjs` and `test/unit/inquiries.test.mjs` for verified caller identity, current-mode enforcement, server cart/price snapshot, stable `customer_id` plus `submission_id` replay, one active inquiry, and recovery after closure
- [X] T037 [P] [US5] Add relay and delivery tests in `test/unit/inquiry-relay.test.mjs` for owner/admin authorization, message routing, duplicate update handling, close actions, unsupported message types, and independent Telegram delivery failures
- [X] T038 [P] [US5] Add inquiry checkout UI tests in `test/ui/inquiries.test.mjs` for mode selection, omitted order fields, sharing disclosure, blocked second inquiry, saved-but-not-delivered state, and stable retry behavior

### Implementation

- [X] T039 [US5] Add `store_settings`, `cart_inquiries`, `inquiry_threads`, and `inquiry_deliveries` tables, validation checks, unique indexes, and retry indexes in `tgcloud/schema.js`; define every field from `data-model.md` (`StoreSetting.key`, `.value`, `.updated_by_telegram_id`, `.updated_at`; `CartInquiry.inquiry_id`, `.customer_id`, `.submission_id`, `.items_snapshot`, `.total_kzt`, `.status`, `.created_at`, `.closed_at`, `.closed_by_telegram_id`; `ActiveInquiryThread.customer_id`, `.inquiry_id`, `.status`, `.updated_at`; `InquiryDelivery.inquiry_id`, `.delivery_key`, `.kind`, `.recipient_telegram_id`, `.source_chat_id`, `.source_message_id`, `.telegram_message_id`, `.status`, `.attempt_count`, `.last_error`, `.updated_at`)
- [X] T040 [US5] Implement inquiry repositories and domain operations in `tgcloud/lib/inquiries.js` for default-off setting, verified customer resolution, server-validated immutable cart snapshots, `(customer_id, submission_id)` idempotency, atomic single-thread claim/release, and customer/admin closure using `CartInquiry.customer_id`, `.submission_id`, `.items_snapshot`, `.total_kzt`, `.status`, `.closed_at`, `.closed_by_telegram_id`, and `ActiveInquiryThread.customer_id`, `.inquiry_id`, `.status` from `data-model.md`; explicitly handle uniqueness races without foreign keys
- [X] T041 [US5] Add checkout configuration and inquiry submission endpoints in `tgcloud/endpoints/checkoutConfig.js` and `tgcloud/endpoints/inquiries.js`; read customer ID and optional `query_id` only from verified `ctx.initData`, recheck current mode at submit, return the existing inquiry for a matching retry, and reject disabled mode, empty cart, unavailable products, or an active inquiry
- [X] T042 [US5] Implement separate inquiry-delivery recording and Bot API side effects in `tgcloud/lib/inquiries.js`; publish the customer-originated result with `api.answerWebAppQuery`, send administrator notices with inquiry ID and reply/close actions, record each `InquiryDelivery.delivery_key`, `.kind`, `.recipient_telegram_id`, `.status`, `.attempt_count`, `.last_error`, and never blindly retry an `unknown` one-shot result
- [ ] T043 [US5] Add an inline `web_app` Mini App launch button to the private-chat `/start` flow in `tgcloud/handlers/message.js` using the configured deployed Mini App URL, and verify that the launch context supplies the required verified `query_id` on a test bot
- [X] T044 [US5] Extend `tgcloud/handlers/callback_query.js` with persistent inquiry-mode toggle, authorized close actions, and administrator retry for eligible failed notifications; authorize mode changes/admin close/retry against the active administrator record and customer close only when the verified sender owns the inquiry
- [X] T045 [US5] Extend `tgcloud/handlers/message.js` to route customer messages to active administrators and administrator replies-to-inquiry-notifications to the verified customer; map reply message IDs through `InquiryDelivery.telegram_message_id`, `.recipient_telegram_id`, and `.inquiry_id` from `data-model.md`, deduplicate source updates, and never log or persist message bodies
- [X] T046 [US5] Extend `ApiClient` contracts and endpoint mappings in `src/api/types.ts`, `src/api/client.ts`, and `src/api/fixtures.ts` for checkout mode and inquiry submit outcomes; test payloads and safe partial-delivery errors in `test/ui/api-client.test.mjs`
- [X] T047 [US5] Implement mode-aware checkout, privacy disclosure, inquiry progress/recovery, and active-thread blocking in `src/app.ts` and inquiry submission-key handling in `src/state/submission.ts`; do not present inquiry success until the endpoint confirms its persisted state and chat-publication outcome
- [X] T048 [US5] Add localized inquiry, conversation, authorization, delivery-failure, and close-state messages to `src/i18n/messages.ts` in Kazakh, Russian, and English
- [X] T049 [US5] Update local and test-bot inquiry scenarios in `docs/specifications/002-telegram-miniapp-ui/quickstart.md`, including schema migration, inline launch, `answerWebAppQuery`, both relay directions, close/reopen, failure recovery, and explicit live-runtime release gates
- [X] T052 [US5] Retry only definite rate-limit/forbidden failures for stored inquiry relay messages through active-administrator controls; preserve delivery deduplication and never retry unknown outcomes

## Phase 9: Local Validation and Live Runtime Gates

**Purpose**: Complete deterministic local checks separately from the Telegram
runtime and authorized database checks that require external access.

- [X] T043 [US5] Add an inline `web_app` Mini App launch button to the private-chat `/start` flow in `tgcloud/handlers/message.js` using the configured deployed Mini App URL; cover the local launch payload in `test/unit/message-start.test.mjs`
- [X] T050 Extend `test/schema.test.mjs` to assert inquiry table fields, uniqueness/check constraints, and compatibility with existing shopping tables; keep assertions explicitly separate from applying a database migration
- [X] T051 Run `npm test`, `npm run typecheck`, and `npm run build`; verify deterministic local and fake-adapter scenarios from `docs/specifications/002-telegram-miniapp-ui/quickstart.md` without treating them as proof of Telegram runtime behavior

## Phase 10: Audit Follow-ups

**Purpose**: Tighten the inquiry contract, verify partial-failure recovery, add
deterministic adapter coverage, separate local checks from live gates, and
document evidence without overstating runtime readiness.

- [X] T053 Narrow `InquiryOutcome.status` to `open | closed` in `src/api/types.ts` and align the malformed-status contract test in `test/ui/inquiry.test.mjs`
- [X] T054 Test inquiry-close recovery after active-thread release failure in `test/unit/inquiries.test.mjs`; verify retry and stale-pointer cleanup do not allow a second active inquiry
- [X] T055 Exercise the inquiry endpoint-to-delivery boundary with injected repository and Telegram API fakes in `test/unit/inquiry-endpoints.test.mjs`; verify verified context and idempotent replay
- [X] T056 Separate completed local checks from remaining test-bot, public Mini App, and authorized migration gates in this file and the corresponding Issues
- [X] T057 Update the implementation status and add an SC-001–SC-015 evidence matrix to `docs/specifications/002-telegram-miniapp-ui/spec.md`
- [ ] T061 Close the local SC-002–SC-006 evidence gaps for exhaustive localization, rendered viewport/overflow and theme checks, and uncertain order-response retry behavior

## Phase 11: External Runtime Gates

**Purpose**: Validate the platform-dependent launch, migration, and end-to-end
behavior only when the corresponding authorized environments are available.

- [ ] T058 Verify the private `/start` Mini App launch on a test bot and confirm the inquiry endpoint receives a usable platform-verified `query_id`
- [ ] T059 Review `npx tgcloud status`, apply `npx tgcloud migrate` only in the authorized test database, and verify the resulting inquiry schema
- [ ] T060 Run the inquiry and standard checkout release scenarios on Telegram Serverless; record `answerWebAppQuery`, notifications, both relay directions, closure/reopen, error recovery, localization, and host-control results

## GitHub Issue Mapping

Every unchecked task below has an open Issue in the
[MicroModaKZ Development project](https://github.com/users/CDSRaBot/projects/2);
completed task mappings are retained for traceability. The Project `Spec ID` is
`002-telegram-miniapp-ui`, and Area values are the corresponding Project fields.

| Task | Issue | Project area |
|---|---|---|
| T016 | [#95](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/95) | Mini App |
| T017 | [#96](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/96) | Mini App |
| T027 | [#97](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/97) | Mini App |
| T028 | [#98](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/98) | Mini App |
| T035 | [#99](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/99) | Admin |
| T036 | [#100](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/100) | Integration |
| T037 | [#101](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/101) | Bot |
| T038 | [#102](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/102) | Mini App |
| T039 | [#103](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/103) | Database |
| T040 | [#104](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/104) | Database |
| T041 | [#105](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/105) | Integration |
| T042 | [#106](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/106) | Bot |
| T043 | [#107](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/107) | Bot |
| T044 | [#108](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/108) | Admin |
| T045 | [#109](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/109) | Bot |
| T046 | [#110](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/110) | Mini App |
| T047 | [#112](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/112) | Mini App |
| T048 | [#111](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/111) | Mini App |
| T049 | [#113](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/113) | Documentation |
| T050 | [#114](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/114) | Database |
| T051 | [#115](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/115) | Integration |
| T052 | [#116](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/116) | Bot |
| T053 | [#121](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/121) | Mini App |
| T054 | [#122](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/122) | Database |
| T055 | [#120](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/120) | Integration |
| T056 | [#118](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/118) | Documentation |
| T057 | [#119](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/119) | Documentation |
| T058 | [#123](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/123) | Bot |
| T059 | [#124](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/124) | Database |
| T060 | [#125](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/125) | Integration |
| T061 | [#126](https://github.com/CDSRaBot/MicroModaKZ-APP/issues/126) | Mini App |

## Dependencies and Execution Order

### Phase Dependencies

- Setup (Phase 1) has no prerequisites.
- Foundational (Phase 2) depends on Setup and blocks all user stories.
- User stories depend on Foundational and are ordered by the approved customer
  journey: catalog/detail → cart → order submission; host/theme behavior can be
  validated in parallel after the host boundary exists.
- US5 inquiry work depends on the existing customer, cart, and administrator
  infrastructure. Schema and core inquiry persistence precede its endpoints
  and Bot API handlers; client mode/submission work can proceed after endpoint
  contracts are fixed.
- Polish depends on the user-story implementation and local checks.
- Live endpoint, platform authentication, and deployment checks remain pending
  until Serverless access is available.

### User Story Dependency Graph

```text
Setup -> Foundational
             ├──> US1 Catalog/detail
             │         └──> US2 Cart
             │                  └──> US3 Order
             ├──> US4 Host/theme/localization
             └──> US5 Inquiry mode and bot relay
US1, US2, US3, US4, US5 -> Polish
```

### Parallel Opportunities

- T010 and T011 can be written in parallel; they touch separate test files.
- T012/T013/T014/T015 have sequencing constraints: catalog state and markup
  precede responsive styling, image loading, and detail integration.
- T016 and T017 can be written in parallel; cart UI and product add interaction
  have separate test files.
- T021 and T022 can be written in parallel; checkout validation and submission
  lifecycle are independent test units.
- T027 can be developed after the foundational host adapter; localization
  dictionaries may be authored independently from checkout screens.
- T035-T038 are independent test files. After T039-T041 establish schema and
  service contracts, T043-T045 are separable handler integrations; T046-T048
  can proceed in parallel once the endpoint response shape is fixed.

## Implementation Strategy

### MVP First

1. Complete Setup and Foundational boundaries.
2. Implement US1 first as the initial visible example page: catalog grid and
   product detail with deterministic fixtures.
3. Review the visual direction before proceeding to cart and checkout.
4. Complete US2 cart, then US3 order submission.
5. Complete US4 theme, navigation, localization, and preview behavior.
6. Complete US5 inquiry persistence, admin setting, result publication, and
   bot-mediated conversation; run its local tests before schema migration.
7. Run local checks; keep live runtime deployment, migration, and Telegram
   validation as explicit gates until test-bot/Serverless access is available.

## Format Validation

- Tasks use checkbox markers with sequential IDs, optional `[P]`, `[USn]`
  labels only within story phases, precise actions, and explicit file paths.
- Story-specific tests are listed before their implementation tasks.
- Every unchecked task is mapped to exactly one open GitHub Issue in the
  project; completed tasks remain checked and are not recreated as Issues.
