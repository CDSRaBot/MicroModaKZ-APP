# Feature Specification: Shopping Flow MVP

**Feature Branch**: `001-shopping-flow`

**Created**: 2026-12-20

**Status**: Approved

**Input**: Telegram Serverless shop MVP: catalog, cart, order creation without
payment, and administrator notification, with extension points for payment and
order post-processing.

## Clarifications

### Session 2026-12-20

- Q: When should product inventory be reduced or reserved when an order is created? → A: No quantitative inventory is tracked; a published product is considered available.
- Q: Which order status transitions should administrators be allowed to perform in the MVP? → A: `created → confirmed → completed`; `created` or `confirmed` may become `cancelled`; `completed` is final.
- Q: Must product names and descriptions be stored in Kazakh, Russian, and English in the MVP? → A: Customer-facing UI and system messages support all three languages; product content uses one primary text variant and may gain translations later.
- Q: How should repeated order submissions be handled after a double click or network retry? → A: Each submission uses a required `submission_id`; repeating the same key returns the original order result, while a new key may create a new order.
- Q: Which phone format is valid for the MVP? → A: Kazakhstan numbers in international `+7XXXXXXXXXX` format; spaces, brackets, and hyphens may be normalized before storage.
- Q: Which configured administrators should receive new-order notifications? → A: The single `is_active` flag controls both administrative authorization and notification delivery; inactive administrators remain configured for history and can be reactivated later.
- Q: How should consent for sharing a phone number be recorded? → A: Accept either a verified Telegram contact-sharing event or explicit consent represented by `phone_consent.confirmed = true`; require `phone_consent.source` to be `telegram_contact` or `explicit`, and store the consent source without storing raw init data.
- Q: What public identifier format should products use? → A: Product identifiers are opaque EAN-13 codes; the default internal-use prefix is `200`, with country/company/product prefixes configurable.
- Q: How should EAN-13 product identifiers be validated? → A: Accept only 13 digits with a valid check digit; validate the prefix against protected configuration.
- Q: Should MVP validation use a fixed statistical sample for the 95% success criteria? → A: No fixed sample in MVP; validate functional outcomes now and defer statistical SLA measurement to a later load-validation stage.

### Session 2026-12-21

- Q: What should the separate “In stock” category mean in the catalog? → A: “In stock” is a separate availability status/filter; ordinary product categories are a later extension. In this MVP it means a published product available for ordering without quantitative stock tracking.
- Q: At what stage should the product-card design be fixed? → A: Define the card data/API contract now; defer visual design, UI components, and responsive layout to a separate UI specification.
- Q: Where should product photos be stored for the MVP? → A: Store photos in external object storage/CDN; keep only URL/key and metadata in Serverless storage, with an optional Telegram `file_id` for bot notifications. The Serverless SDK does not mandate a provider.

## User Scenarios & Testing

### User Story 1 - Browse and select a product (Priority: P1)

As a Telegram user, I want to browse published products and inspect a product
card so that I can decide what to buy.

**Why this priority**: Product discovery is the entry point for every purchase.

**Independent Test**: A user can open the catalog, select a published product,
review its details, and see whether it is available.

**Acceptance Scenarios**:

1. **Given** published products exist, **When** the user opens the catalog,
   **Then** the user sees published products with name, image, and price.
2. **Given** a product is published, **When** the user opens its card,
   **Then** the user sees its description, images, price, attributes, and
   availability.
3. **Given** a product is hidden, **When** the user browses the catalog,
   **Then** the product is not offered for purchase.

### User Story 2 - Build a cart (Priority: P1)

As a Telegram user, I want to add products to a cart and change quantities so
that I can prepare one order before submitting it.

**Why this priority**: A cart is required to combine products and review the
purchase before an order is created.

**Independent Test**: A user can add an available product, change its quantity,
remove it, and see the updated total.

**Acceptance Scenarios**:

1. **Given** an available product is shown, **When** the user adds it to the
   cart, **Then** the cart contains the product and the calculated total is
   updated.
2. **Given** a product is already in the cart, **When** the user changes its
   quantity, **Then** the quantity and total reflect the change.
3. **Given** a product is in the cart, **When** the user removes it, **Then**
   the product is removed and the cart total is recalculated.
4. **Given** a published product is selected, **When** the user adds or
   increases its quantity, **Then** the cart accepts the quantity because the
   MVP does not track quantitative inventory.

### User Story 3 - Create an order (Priority: P1)

As a Telegram user, I want to submit my cart with a phone number and a
fulfilment choice so that the store can process my request.

**Why this priority**: Order creation is the first business outcome of the MVP.

**Independent Test**: A user with a non-empty cart can select pickup or
delivery, provide the required contact details, and create an order.

**Acceptance Scenarios**:

1. **Given** the cart is non-empty, **When** the user selects pickup and
   confirms a valid phone number, **Then** an order is created with status
   `created`.
2. **Given** the cart is non-empty, **When** the user selects delivery,
   provides an address and optional comment, and confirms a valid phone number,
   **Then** an order is created with status `created`.
3. **Given** the cart is empty, **When** the user attempts to submit an order,
   **Then** the system refuses the submission and explains that the cart is
   empty.
4. **Given** a product was hidden before confirmation, **When** the user
   submits the order, **Then** the system refuses the hidden product and leaves
   the order uncreated.
5. **Given** an order is created, **When** the user receives confirmation,
   **Then** the response includes an order identifier, summary, total, and
   current status.

### User Story 4 - Manage catalog and orders (Priority: P1)

As an administrator identified by Telegram ID, I want to manage products and
order statuses through the Telegram bot so that I can operate the store.

**Why this priority**: The MVP must be operable without a separate back-office
system.

**Independent Test**: An authorized administrator can create, edit, publish,
hide, and update the status of a product or order; an unauthorized user cannot.

**Acceptance Scenarios**:

1. **Given** a Telegram ID is on the administrator list, **When** the
   administrator uses a supported catalog command, **Then** the bot allows the
   authorized catalog action.
2. **Given** a Telegram ID is not on the administrator list, **When** that
   user attempts an administrative command, **Then** the bot refuses the action
   without revealing administrative data.
3. **Given** an administrator confirms a product change, **When** the change
   succeeds, **Then** subsequent customer views reflect the new publication,
   attribute, price, or availability state.
4. **Given** an order exists, **When** an administrator changes its status to a
   valid next status, **Then** the order history reflects the new status.

### User Story 5 - Notify administrators (Priority: P1)

As an administrator, I want to receive the complete new-order information in
Telegram so that I can begin fulfilment without opening another system.

**Why this priority**: Notification connects customer order creation to store
operations.

**Independent Test**: Creating a valid order sends a complete notification to
each configured administrator with `is_active = true`.

**Acceptance Scenarios**:

1. **Given** an order is created successfully, **When** notification processing
   runs, **Then** each configured administrator with `is_active = true` receives
   the order identifier, items, quantities, total, customer identity, phone,
   and fulfilment details; identity uses the customer's display name, username,
   or Telegram ID, in that order.
2. **Given** an administrator notification cannot be delivered, **When** the
   order remains created, **Then** the failure is logged and the order remains
   retrievable for later processing.
3. **Given** a notification contains customer information, **When** it is
   generated, **Then** it contains only data required for fulfilment.
4. **Given** Telegram accepted a notification but its delivered state could not
   be persisted, **When** an active administrator retries after the recovery
   lease expires, **Then** delivery is attempted at least once and a duplicate
   is explicitly possible.

### Edge Cases

- A product is hidden after it was added to a cart.
- The user submits duplicate confirmations.
- The user supplies an invalid or missing phone number.
- Delivery is selected without an address.
- A price changes after an item was added to a cart.
- An administrator attempts an invalid status transition.
- Notification delivery succeeds for some administrators and fails for others.
- A product has no image, optional attributes, or an empty description.
- A user retries after a network or runtime error.

## Requirements

### Functional Requirements

- **FR-001**: The system MUST show only published products to customers and
  expose an availability filter whose MVP “in_stock” state means published and
  available for ordering without quantitative stock tracking.
- **FR-002**: A product MUST support a stable opaque EAN-13 identity, name,
  description, images, price in whole KZT, publication state, and extensible
  attributes. The catalog card contract MUST define the returned field set and
  field semantics before implementation.
- **FR-022**: Product images MUST be stored outside the Serverless database in
  external object storage or a CDN. The Product record MUST store only image
  URL/key and non-sensitive metadata, with an optional Telegram `file_id` for
  bot-side reuse.
- **FR-005**: The system MUST accept product identifiers only when they contain
  13 digits, have a valid EAN-13 check digit, and use a prefix allowed by
  protected configuration.
- **FR-003**: The system MUST allow a customer to add, update, and remove
  products in a personal cart, but MUST reject adding a product while it is
  hidden, including when that product already has a cart line.
- **FR-004**: The system MUST recalculate cart totals after every cart change
  and reject line or aggregate totals that are not safe integers.
- **FR-006**: The system MUST require a non-empty cart, a phone number obtained
  through a verified Telegram contact-sharing event or explicit consent with
  `phone_consent.confirmed = true`, and a fulfilment choice before creating an
  order. The `phone_consent.source` MUST be `telegram_contact` or `explicit`.
  The phone number MUST be a Kazakhstan number in normalized international
  `+7XXXXXXXXXX` format, and the consent source MUST be stored.
- **FR-007**: The system MUST require an address and optional comment when
  delivery is selected.
- **FR-008**: The system MUST support pickup without requiring a delivery
  address.
- **FR-009**: The system MUST create an order atomically with a stable
  identifier, item snapshot, quantities, prices, total, customer identity,
  fulfilment data, and status `created`.
- **FR-010**: The system MUST revalidate product publication and price
  immediately before order creation.
- **FR-011**: The system MUST require a client-generated `submission_id` for
  order creation, return the original order result for a repeated key, and
  prevent an unintended duplicate order for that key.
- **FR-012**: The system MUST notify every configured administrator with
  `is_active = true` through Telegram after successful order creation.
- **FR-013**: The system MUST preserve an order when notification delivery
  fails and MUST record the failure for diagnosis and retry handling. Retry
  attempts MUST recheck that the recipient administrator is active. If Telegram
  accepted a message but the delivery-state write failed, the system MUST keep
  the outcome recoverable and retry at least once after a 60-second lease;
  duplicates are possible because Telegram delivery and database persistence
  cannot be committed atomically.
- **FR-014**: The system MUST restrict catalog and order administration to
  configured Telegram administrator IDs.
- **FR-015**: The system MUST support product create, edit, publish, and hide
  actions for authorized administrators.
- **FR-016**: The system MUST allow `created → confirmed → completed`,
  allow `created` or `confirmed` to transition to `cancelled`, and reject all
  other status transitions; `completed` MUST be final. A transition MUST
  condition its write on the status previously read and report a conflict if
  another transition has already changed it.
- **FR-017**: The system MUST expose a payment-provider contract without
  requiring payment processing in this MVP.
- **FR-018**: The system MUST expose an order post-processing extension point
  so future fulfillment or payment actions do not change the customer order
  contract.
- **FR-019**: Interface text, system messages, and administrator notifications
  MUST support Kazakh, Russian, and English. Product names and descriptions MAY
  use one primary language in the MVP and MUST remain extensible for future
  translations.
- **FR-020**: Dates and times shown to users and administrators MUST use the
  `Asia/Almaty` time zone, while stored order timestamps MUST remain
  unambiguous.
- **FR-021**: Logs MUST exclude tokens, raw Telegram init data, and unnecessary
  personal data.

### Key Entities

- **Customer**: Telegram identity, optional username/display name, and
  consented normalized Kazakhstan phone number.
- **Administrator**: configured Telegram ID with administrative access.
- **Product**: published catalog item with price, media, publication state,
  availability status, and extensible attributes. Product text uses one primary
  language in the MVP. Ordinary product categories are a later extension. A
  published product is available in the MVP.
- **Cart**: customer-owned collection of product references and quantities.
- **Order**: immutable purchase snapshot with customer, fulfilment data, total,
  status, timestamps, submission id, and processing metadata.
- **Order item**: product identity, displayed attributes, quantity, and price
  captured at order creation.
- **Payment provider contract**: future extension for payment initiation,
  confirmation, failure, and reconciliation.
- **Order post-processor**: future extension for notification retry,
  fulfillment, delivery, analytics, or other post-order actions.

## Success Criteria

- **SC-001**: The MVP supports a complete first-time customer flow: browse a
  product, add it to a cart, select fulfilment, and submit a valid order. The
  under-3-minute target is deferred to post-MVP load and usability validation.
- **SC-002**: The post-MVP validation target is that at least 95% of valid order
  submissions produce one and only one retrievable order.
- **SC-003**: The post-MVP validation target is that at least 95% of
  successfully created orders produce an administrator notification within 60
  seconds.
- **SC-004**: The MVP provides a documented Telegram flow for completing a
  catalog change or order status change. The under-2-minute target is deferred
  to post-MVP load and usability validation.
- **SC-005**: Unauthorized users receive no catalog-management or order-
  management data in 100% of tested authorization cases.
- **SC-006**: At least 95% of tested invalid submissions receive an actionable
  localized explanation without creating an invalid order.
- **SC-007**: The MVP can add a payment provider and an order post-processor
  without changing the customer-facing order data already specified.
- **SC-008**: Customer and administrator flows are available in Kazakh, Russian,
  and English for all MVP actions.

## Assumptions

- Telegram identity and verified Mini App init data are the source of customer
  identity.
- The configured administrator list is maintained as protected configuration
  and is not editable by customers.
- KZT is the only currency in this MVP.
- The MVP does not track quantitative inventory; a published product is
  considered available. Inventory tracking can be added through a later
  specification.
- Payment collection, delivery pricing, and external delivery-provider
  integration are outside the MVP.
- Product translations beyond the primary text variant are outside the MVP.
- Visual product-card design, UI components, and responsive layout are outside
  this backend MVP and require a separate UI specification.
- Selection of a specific external object-storage provider and its upload
  credentials is an implementation/deployment decision; the MVP contract must
  remain provider-neutral.
- Statistical measurement of the 95% order and notification thresholds is
  deferred to a later load-validation stage; MVP validation proves functional
  correctness and failure handling.
- A failed administrator notification does not invalidate a successfully
  created order.

## Out of Scope

- Online payment collection or payment-provider implementation.
- Delivery price calculation, courier assignment, or delivery tracking.
- Customer accounts outside Telegram.
- Reviews, favorites, promotions, loyalty programs, and recommendations.
- Multi-currency pricing.
- A separate web-based administration portal.
