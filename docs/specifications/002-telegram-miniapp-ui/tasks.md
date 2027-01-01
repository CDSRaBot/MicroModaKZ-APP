# Tasks: Telegram Mini App Shopping UI

**Input**: Design documents from
`docs/specifications/002-telegram-miniapp-ui/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`,
`contracts/ui.md`, and `quickstart.md`

**Execution tracking**: Tasks are grouped by user story so the catalog/detail
example can be implemented and reviewed as the first independently visible
slice. Local fixture behavior must never be used as production authentication
or as a production fallback.

## Phase 1: Setup

**Purpose**: Add the smallest reproducible build and static hosting path.

- [X] T001 Add Vite and TypeScript development dependencies and scripts for `dev`, `typecheck`, `build`, `preview`, and build-before-push `deploy` in `package.json`; update `package-lock.json`
- [X] T002 Create the root `index.html` and Vite config so the Mini App builds to `dist/` with the Telegram Web App script loaded before the frontend module
- [X] T003 Configure `tgcloud.jsonc` to serve `dist/` as the static Mini App while preserving the existing Serverless configuration
- [X] T004 Add a strict frontend TypeScript configuration in `tsconfig.json` targeting the supported browser runtime

## Phase 2: Foundational UI Boundaries

**Purpose**: Establish the endpoint, host, localization, and safe-preview seams
needed by all user stories.

- [ ] T005 Define typed catalog, cart, order, and normalized endpoint-error contracts in `src/api/types.ts` from `contracts/ui.md` and `data-model.md`
- [ ] T006 Implement the injected `ApiClient` interface and endpoint input mapping in `src/api/client.ts`; cover endpoint names, payload shapes, and safe error normalization in `test/ui/api-client.test.mjs`
- [X] T007 Implement the Telegram Serverless host adapter and explicit unavailable-host state in `src/api/serverless.ts` and `src/host/telegram.ts`; do not send raw init data or fabricate browser identity
- [ ] T008 Implement supported locale selection and customer-facing message dictionaries in `src/i18n/messages.ts`, falling back to Russian for unsupported or missing Telegram language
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

- [ ] T016 [P] [US2] Add cart state and action tests in `test/ui/cart.test.mjs` for empty, populated, unavailable, pending, successful, and failed mutations using `CartView.items` and `CartView.total_kzt` from `data-model.md`
- [ ] T017 [P] [US2] Add product-detail add-to-cart interaction tests in `test/ui/product-cart.test.mjs` verifying quantity one and explicit continue-browsing/open-cart choices after success

### Implementation

- [X] T018 [US2] Implement cart read, add, update, and remove actions in `src/app.ts` through `ApiClient`, rendering only confirmed API-returned `CartView.items` and `CartView.total_kzt` from `data-model.md`
- [X] T019 [US2] Implement cart rows, quantity controls, empty and unavailable-item states, and mutation progress/error styling in `src/styles.css`
- [ ] T020 [US2] Wire the Telegram bottom action button on product detail to add exactly one unit, show progress, block duplicate taps, and offer localized “Continue browsing” / “Open cart” choices in `src/host/telegram.ts` and `src/app.ts`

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

- [ ] T027 [P] [US4] Add host and localization tests in `test/ui/host.test.mjs` for language fallback, theme updates, navigation events, unavailable host, and MainButton progress/cleanup behavior

### Implementation

- [ ] T028 [US4] Implement Telegram readiness, theme binding, theme-change handling, and BackButton lifecycle in `src/host/telegram.ts` using Telegram theme variables
- [ ] T029 [US4] Apply Telegram theme CSS variables, readable fallback styling, safe-area insets, and responsive viewport rules in `src/styles.css`
- [ ] T030 [US4] Wire all catalog, cart, checkout, and error strings through `src/i18n/messages.ts` in Kazakh, Russian, and English; keep unknown error text safe
- [ ] T031 [US4] Implement production host absence and explicit fixture-client handling in `src/app.ts` so no browser preview can submit through a fake identity

**Checkpoint**: Theme, localization, navigation, and preview boundaries pass
host-fixture checks.

## Phase 7: Polish and Cross-Cutting Validation

**Purpose**: Verify the complete customer flow and prepare the static build for
controlled deployment.

- [X] T032 Run all local UI and backend tests, `npm run typecheck`, `npm run build`, and verify the production preview against `quickstart.md`
- [X] T033 Verify image credits/licenses and ensure example images are replaceable product fixtures; document attribution in `docs/specifications/002-telegram-miniapp-ui/quickstart.md`
- [X] T034 Verify `dist/` is selected by `tgcloud.jsonc`, `npm run deploy` builds before push, no credentials or personal data are persisted/logged, and document live Telegram checks still pending Serverless access in `docs/specifications/002-telegram-miniapp-ui/quickstart.md`

## Dependencies and Execution Order

### Phase Dependencies

- Setup (Phase 1) has no prerequisites.
- Foundational (Phase 2) depends on Setup and blocks all user stories.
- User stories depend on Foundational and are ordered by the approved customer
  journey: catalog/detail → cart → order submission; host/theme behavior can be
  validated in parallel after the host boundary exists.
- Polish depends on the user-story implementation and local checks.
- Live endpoint, platform authentication, and deployment checks remain pending
  until Serverless access is available.

### User Story Dependency Graph

```text
Setup -> Foundational
             ├──> US1 Catalog/detail
             │         └──> US2 Cart
             │                  └──> US3 Order
             └──> US4 Host/theme/localization
US1, US2, US3, US4 -> Polish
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

## Implementation Strategy

### MVP First

1. Complete Setup and Foundational boundaries.
2. Implement US1 first as the initial visible example page: catalog grid and
   product detail with deterministic fixtures.
3. Review the visual direction before proceeding to cart and checkout.
4. Complete US2 cart, then US3 order submission.
5. Complete US4 theme, navigation, localization, and preview behavior.
6. Run local checks; leave live runtime validation explicitly pending until
   Serverless access is available.

## Format Validation

- Tasks use unchecked checklist markers, sequential IDs, optional `[P]`,
  `[USn]` labels only within story phases, precise actions, and explicit file
  paths.
- Story-specific tests are listed before their implementation tasks.
