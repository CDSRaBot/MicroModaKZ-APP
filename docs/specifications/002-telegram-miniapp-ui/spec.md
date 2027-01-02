# Feature Specification: Telegram Mini App Shopping UI

**Feature Branch**: `002-telegram-miniapp-ui`

**Created**: 2027-01-01

**Status**: Implementation complete; automated local checks pass; visual, Telegram runtime, and database migration validation pending

**Input**: User description: Build the shopping Mini App UI using Telegram-provided standard styles and a lightweight frontend stack; work interactively, starting with a UI specification.

## Clarifications

### Session 2027-01-01

- Q: Какие данные нужно пропускать в режиме переписки и отправлять администратору вместе с корзиной? → A: Не запрашивать телефон, согласие на обработку телефона, способ получения, адрес и комментарий; передавать снимок корзины и подтверждённый Telegram ID, а также имя и username, если они доступны.
- Q: Как администратор должен отвечать покупателю, чтобы переписка шла через Telegram? → A: Результат заявки появляется в исходном чате с ботом от лица покупателя; бот пересылает сообщения покупателя активным администраторам, а ответы администратора — покупателю.
- Q: Как именно должен действовать флаг, который администратор включает в панели? → A: Единый постоянный режим магазина для всех новых оформлений; переключать его могут только активные администраторы, сервер проверяет режим при создании заявки.
- Q: Откуда сервер должен брать Telegram ID покупателя для заявки и ответа? → A: Только из проверенного Telegram-контекста endpoint; Mini App не передаёт и не выбирает ID.
- Q: Должен ли режим переписки создавать запись заказа в системе или только отправлять заявку с корзиной в чат? → A: Сохранять отдельную заявку со снимком корзины и статусом ожидания ответа; уведомление администраторам отправлять отдельно, не создавая заказ на покупку.
- Q: Как связывать новые сообщения покупателя с заявками в первой версии? → A: Разрешать только один активный диалог на покупателя; новую заявку можно отправить после закрытия предыдущего диалога.
- Q: Кто должен иметь возможность закрыть активный диалог по заявке? → A: Покупатель или активный администратор; после закрытия покупатель может создать новую заявку.

## User Scenarios & Testing

### User Story 1 - Browse the catalog (Priority: P1)

As a customer, I want to browse published products and inspect product details
so that I can decide what to add to my cart.

**Why this priority**: Product discovery is the entry point to the shopping
flow.

**Independent Test**: With deterministic catalog responses, a customer can
view the catalog, open a product, and return to the catalog.

**Acceptance Scenarios**:

1. **Given** published products exist, **When** the customer opens the app,
   **Then** product cards show the product name, image when present, and price.
2. **Given** the catalog is available, **When** the customer opens a product,
   **Then** the app shows its description, images, attributes, price, and
   availability.
3. **Given** the catalog has no products, **When** the customer opens it,
   **Then** the app shows an understandable empty state and does not render a
   broken or misleading product card.
4. **Given** the catalog request fails, **When** the customer views the
   catalog, **Then** the app displays a localized error and a way to retry.
5. **Given** Telegram changes the active color theme, **When** the app remains
   open, **Then** its surfaces, text, controls, and status colors continue to
   meet readable contrast using the current Telegram theme.
6. **Given** the catalog is shown at a phone, intermediate, or desktop
   viewport width, **When** the view adapts, **Then** it displays respectively
   two, three, or four photo-led columns with product images framed at a 3:4
   width-to-height ratio.
7. **Given** the customer scrolls the catalog, **When** product cards approach
   the visible region, **Then** their images load progressively and images up
   to two viewport heights ahead are prefetched without eagerly downloading
   every catalog image.
8. **Given** the customer opens a product, **When** the detail view appears,
   **Then** it presents a two-line title area, one or more product photos,
   then description and product facts in a single column.
9. **Given** the customer selects the Telegram bottom action button labeled
   “Order” on a product detail, **When** the
   cart add succeeds, **Then** the app offers a choice to continue browsing or
   open the cart; it does not place an order directly.

### User Story 2 - Review and change the cart (Priority: P1)

As a customer, I want to add products, change quantities, remove items, and
review the current total so that I can prepare an accurate order.

**Why this priority**: Customers need to collect and verify their intended
items before submitting an order.

**Independent Test**: With deterministic catalog and cart responses, a
customer can add, update, and remove items and observe the server-calculated
cart total after every successful mutation.

**Acceptance Scenarios**:

1. **Given** a published product, **When** the customer adds it, **Then** the
   cart shows its quantity and the total returned by the service.
2. **Given** an item in the cart, **When** the customer changes its quantity
   or removes it, **Then** the cart refreshes to the returned state.
3. **Given** a cart contains an item whose product is now hidden, **When** the
   customer opens the cart, **Then** the item is visibly unavailable and can
   be removed or corrected; the app does not imply it can be ordered.
4. **Given** a cart is empty, **When** the customer opens it, **Then** the app
   shows an empty state and a clear way to return to the catalog.
5. **Given** a cart mutation fails, **When** the request completes, **Then**
   the app preserves a clear recovery path and does not present an unconfirmed
   mutation as saved.

### User Story 3 - Submit an order (Priority: P1)

As a customer, I want to review my order, provide contact and fulfilment
details, and submit it so that the store can process my request.

**Why this priority**: Order submission is the primary business outcome of the
MVP.

**Independent Test**: With deterministic cart and order responses, a customer
can validate and submit pickup and delivery requests and view the returned
order confirmation.

**Acceptance Scenarios**:

1. **Given** a non-empty cart, **When** the customer selects pickup, provides
   a valid phone number, confirms explicit phone consent, and submits,
   **Then** the app displays the returned order ID, items, total, fulfilment,
   and status.
2. **Given** a non-empty cart, **When** the customer selects delivery and
   supplies the required address, valid phone number, and explicit phone
   consent, **Then** the app displays the returned order confirmation.
3. **Given** delivery is selected without an address or the phone/consent is
   invalid, **When** the customer submits, **Then** the app identifies the
   relevant field and preserves entered values for correction.
4. **Given** the order request has an uncertain network outcome, **When** the
   customer retries the same submission, **Then** the app reuses the same
   submission ID and shows the returned order rather than creating a new
   intent.
5. **Given** the order is submitted, **When** the request is pending, **Then**
   repeated taps do not create independent submission IDs and the customer
   receives visible progress feedback.

### User Story 4 - Use the app comfortably in Telegram (Priority: P1)

As a customer, I want the app to respect Telegram's appearance, language, and
navigation controls so that it feels consistent and usable inside Telegram.

**Why this priority**: Theme, language, and host navigation are necessary for
an understandable Mini App experience.

**Independent Test**: With host fixtures for each supported language and
appearance, the app renders the customer flow in Kazakh, Russian, and English
and responds to host back/navigation controls without losing recoverable form
state.

**Acceptance Scenarios**:

1. **Given** a supported Telegram language is available, **When** the app
   opens, **Then** its customer-facing controls and messages use that
   language; unsupported or missing language falls back to Russian.
2. **Given** Telegram provides theme colors, **When** the app renders, **Then**
   it uses the host theme and does not require a separate custom theme
   selection.
3. **Given** the customer opens a detail or checkout view, **When** they use
   Telegram's back control, **Then** the app returns to the preceding view
   without accidentally submitting or discarding a pending order.

### User Story 5 - Send a cart inquiry (Priority: P1)

As a customer, I want to send my cart to the store without filling in
fulfilment and contact details so that an administrator can follow up with me.

**Why this priority**: The store needs a lightweight inquiry path when it
chooses not to require the full order form.

**Independent Test**: With the store inquiry mode enabled, a customer submits a
non-empty cart, the system stores an immutable inquiry snapshot tied to the
verified Telegram user ID, and active administrators receive a notification.

**Acceptance Scenarios**:

1. **Given** the store inquiry mode is disabled, **When** the customer opens
   checkout, **Then** the existing phone-consent and pickup/delivery order
   flow remains available.
2. **Given** the store inquiry mode is enabled, **When** the customer opens
   checkout, **Then** the app does not ask for phone, phone consent,
   fulfilment, address, or comment, and clearly labels submission as an
   inquiry rather than a confirmed order. Before submission, the app explains
   that the cart and verified Telegram identity, plus subsequent conversation
   messages, will be shared with store administrators.
3. **Given** inquiry mode is enabled and the cart contains only currently
   available products, **When** the customer submits, **Then** the server
   stores an immutable cart and price snapshot, associates it with the
   verified Telegram user ID, publishes the result in the originating bot
   chat as a customer message, and notifies active administrators.
4. **Given** an inquiry request is retried after an uncertain result, **When**
   it uses the same submission ID, **Then** the system returns the existing
   inquiry and does not create a duplicate.
5. **Given** an active administrator changes the store inquiry mode, **When**
   a new checkout is requested, **Then** the server-enforced current setting
   determines which flow is offered and whether an inquiry can be submitted.
6. **Given** an administrator receives an inquiry, **When** they review it,
   **Then** the notification contains the customer Telegram ID, any available
   public name/username, and a reply action. The bot relays administrator
   replies to the customer.
7. **Given** the store inquiry mode is enabled, **When** no active
   administrator can be notified, **Then** the inquiry remains saved, the
   customer sees that follow-up may be delayed, and the system exposes the
   failed notification for administrator retry.
8. **Given** a customer or administrator sends a message in an active inquiry
   conversation, **When** the bot receives it, **Then** the message is relayed
   to the other party with the inquiry identifier; messages after closure are
   not relayed as part of that inquiry.
9. **Given** a customer already has an active inquiry conversation, **When**
   they try to submit another cart inquiry, **Then** the app directs them to
   continue the existing conversation or close it from the bot conversation.

### Edge Cases

- Catalog image URLs are absent, broken, or fail to load.
- A catalog or cart response arrives after the customer has navigated away or
  issued a newer request.
- A product becomes hidden or its price changes after it was added to the cart.
- The cart contains an unavailable item that is not present in the published
  catalog response.
- A server response is malformed, empty, or contains an unknown error code.
- The host bridge is unavailable in a regular browser preview.
- The Mini App is opened on a narrow screen or with a long localized product
  name, address, or error message.
- A customer double-taps submit, loses connectivity, or reloads while an order
  outcome is pending.
- The store inquiry mode changes while a customer has checkout open; the
  server's current mode is authoritative when the customer submits.
- A cart inquiry is retried after its record is stored but its administrator
  notification has an uncertain delivery outcome.
- Telegram profile name or username is unavailable; the verified numeric user
  ID remains the inquiry's identity, and bot-mediated replies use the private
  bot chat established by the Mini App message.
- A Mini App launch does not provide the context needed to publish a
  customer-originated result in the bot chat; the inquiry record must not be
  lost, and the customer gets an explicit recovery path.
- The store inquiry mode is disabled by default and remains disabled until an
  active administrator explicitly enables it.
- An inquiry remains available to administrators when inquiry mode is later
  disabled; changing the setting does not delete or convert existing inquiries.

## Requirements

### Functional Requirements

- **FR-001**: The app MUST provide catalog, product-detail, cart, and order or
  cart-inquiry review/submission views for the approved shopping flow.
- **FR-002**: The app MUST display only product data returned by the catalog
  service and MUST NOT treat client-side price or total values as order truth.
- **FR-003**: The app MUST use the cart service for cart reads and mutations,
  display its returned totals, and clearly represent unavailable cart items.
- **FR-004**: In standard order mode, the app MUST collect pickup or delivery
  details, require a delivery address for delivery, collect a valid phone
  number, and require explicit phone consent before submitting an order.
- **FR-005**: The app MUST generate one submission ID for a customer order
  intent and reuse it for retries of that same intent; a new explicit order
  intent MUST receive a new submission ID.
- **FR-006**: The app MUST show progress, empty, unavailable, success, and
  recoverable error states for customer-facing requests.
- **FR-007**: The app MUST display localized customer-facing text in Kazakh,
  Russian, and English, selecting a supported Telegram language when
  available and falling back to Russian otherwise.
- **FR-008**: The app MUST adapt its readable foreground, background, and
  control colors to Telegram's current theme and appearance changes.
- **FR-009**: The app MUST support Telegram host navigation controls and
  preserve entered checkout data when a recoverable request error occurs.
- **FR-010**: The app MUST remain usable in a regular browser preview where
  Telegram host APIs are unavailable, without treating preview identity as
  authenticated.
- **FR-011**: The app MUST fit narrow mobile viewports without horizontal
  overflow and keep primary actions reachable while the on-screen keyboard is
  open.
- **FR-012**: The app MUST present unknown API failures as safe localized
  messages and MUST NOT expose raw server exception text or sensitive
  authentication data.
- **FR-013**: The catalog MUST adapt between two columns on phone-width
  viewports, three columns at intermediate widths, and four columns at desktop
  widths, based on available viewport width.
- **FR-014**: Catalog product cards MUST prioritize product imagery and
  maintain a 3:4 width-to-height image frame. Selecting a card MUST open a
  single-column detail view with a two-line title area, image gallery, and
  product description/information below the images.
- **FR-015**: The app MUST defer catalog image downloads outside the visible
  region and progressively load images up to two viewport heights ahead.
  Catalog metadata continues to use the existing full-list endpoint; this
  requirement does not add product pagination.
- **FR-016**: Product detail MUST provide a Telegram bottom action button
  with localized “Order” text to add one unit of that product to the cart.
  After success, the app MUST offer “Continue browsing” and “Open cart”
  choices; it MUST NOT create an order directly from product detail.
- **FR-017**: The store MUST provide a persistent, store-wide inquiry-mode
  setting, disabled by default, that only an active administrator can change
  through the existing authenticated Telegram bot administrator controls. The
  server MUST enforce the current setting when serving checkout configuration
  and accepting an inquiry; a client-side mode value MUST NOT authorize a flow.
- **FR-018**: When inquiry mode is enabled, checkout MUST allow submission of
  a non-empty cart without phone, phone consent, fulfilment type, address, or
  comment. The submitted inquiry MUST be stored separately from a purchase
  order as an immutable snapshot of the server-validated cart and its prices.
- **FR-019**: The server MUST associate each inquiry with the verified
  Telegram user ID from the endpoint context, never a client-supplied ID. It
  MAY include Telegram-provided public name and username when available.
- **FR-020**: The system MUST send active administrators a Telegram
  notification for a saved inquiry with its inquiry identifier, cart snapshot,
  and customer Telegram ID, and a reply action. The bot MUST relay
  administrator replies to the verified customer chat and customer messages
  to active administrators, tagged with the inquiry identifier. Before
  submission, the app MUST disclose that the cart, verified Telegram identity,
  and subsequent messages in the inquiry conversation will be shared with
  store administrators.
- **FR-021**: Inquiry submission MUST use a stable submission ID so retrying
  an uncertain result returns the same saved inquiry rather than creating a
  duplicate. Saving an inquiry and delivering its administrator notification
  MUST be treated as separate outcomes so notification failure cannot erase
  the inquiry; a failed notification MUST be available to authorized
  administrator retry.
- **FR-022**: The system MUST allow no more than one active inquiry conversation
  per customer. The customer or an active administrator MUST be able to close
  it; a new inquiry may be submitted after closure.
- **FR-023**: Inquiry checkout MUST use a supported launch context that lets
  the server publish the submitted result into the originating private bot
  chat as a customer message. If that context is unavailable, the saved
  inquiry MUST remain intact and the app MUST provide an explicit recovery
  path rather than claiming the chat message was sent.

### Key Entities

- **Product card**: Published catalog information used to browse and inspect a
  product, including its identifier, text, images, price, attributes, and
  availability.
- **Cart**: The server-owned set of product quantities and calculated prices
  displayed for the verified customer.
- **Order intent**: The customer's proposed fulfilment details and stable
  submission ID used to make retries refer to the same intended order.
- **Order confirmation**: The persisted order result returned by the service,
  including its identifier, immutable item summary, total, fulfilment, and
  status.
- **Cart inquiry**: A persisted record with an inquiry ID, stable submission
  ID, immutable server-validated cart and price snapshot, verified Telegram
  user ID, creation time, and conversation status. It is separate from a
  purchase order and is notified to active administrators for follow-up.
- **Inquiry conversation**: The single active message thread for one
  customer's current cart inquiry, where the bot relays customer and
  administrator messages and records closure state.
- **Store inquiry mode**: A persistent store-wide setting controlled by active
  administrators that selects between the standard order checkout and the
  cart inquiry flow.

## Success Criteria

### Measurable Outcomes

- **SC-001**: All catalog, cart, and checkout acceptance scenarios pass in
  deterministic local UI tests without a live Telegram Serverless token.
- **SC-002**: Each of the three supported languages renders all customer
  navigation, form labels, primary actions, and request-state messages.
- **SC-003**: At narrow mobile viewport widths, all primary shopping actions
  remain reachable and no tested view has horizontal overflow.
- **SC-004**: In a simulated uncertain order response, retrying an order intent
  sends the same submission ID and produces no second client-side intent.
- **SC-005**: With each supported Telegram theme fixture, essential text and
  controls remain distinguishable and the app updates when the theme changes.
- **SC-006**: Viewport tests at phone, intermediate, and desktop widths show
  two, three, and four catalog columns respectively, preserve the 3:4 image
  frame, and produce no horizontal overflow.
- **SC-007**: Image-loading tests confirm that images outside the visible and
  two-viewport prefetch range are not requested until the customer scrolls
  toward them.
- **SC-008**: The product-detail action adds exactly one unit through the cart
  endpoint and offers the two agreed next-step choices after a successful
  response.
- **SC-009**: With inquiry mode enabled, all checkout fields omitted by the
  agreed flow are absent, and a valid cart submission creates exactly one
  inquiry with server-returned product prices and the verified Telegram user
  ID.
- **SC-010**: An active administrator can change the persistent store inquiry
  mode; automated tests verify that the server applies the current value and
  rejects a client attempt to submit an inquiry while the mode is disabled.
- **SC-011**: Simulated notification failure after inquiry persistence leaves
  the inquiry retrievable and eligible for notification retry without
  creating a duplicate inquiry.
- **SC-012**: When inquiry mode is enabled, the customer sees the identity and
  cart-sharing disclosure before submitting; no customer-supplied Telegram ID
  is accepted as the inquiry identity.
- **SC-013**: With a supported bot-chat launch context, submitting an inquiry
  stores it once, publishes the result in the originating bot chat as a
  customer message, and sends an administrator notification with the inquiry
  identifier and reply action.
- **SC-014**: In an active inquiry conversation, customer and administrator
  messages are relayed to the other side and tagged with the same inquiry ID;
  after closure, no additional messages are relayed under that inquiry.
- **SC-015**: Automated tests verify that a customer with an active inquiry
  cannot create a second active conversation and can submit a new inquiry
  after either the customer or an administrator closes the current one.

### Current Evidence and Release Readiness

The local automated suite passed 180/180 tests, and `npm run build` passed,
including TypeScript checking. This is not a production-readiness claim.
`#123` and `#125` track test-bot/Telegram runtime validation; `#124` tracks
authorized test-database migration. Local acceptance evidence gaps for
SC-002–SC-006 are tracked in `#126`.

| Criterion | Local automated evidence | Current state / remaining evidence |
|---|---|---|
| SC-001 | `test/integration/shopping-flow.integration.test.mjs`, `test/contracts/catalog-cart-order.contract.test.mjs`, and UI catalog/cart/checkout tests | Local automated coverage present; full suite passed |
| SC-002 | `test/unit/localization.test.mjs`, `test/ui/localization.test.mjs` | Partial: supported locales and inquiry copy are checked, but not every customer-facing navigation/form/request-state string; tracked in `#126` |
| SC-003 | `test/ui/catalog.test.mjs` | Partial: responsive breakpoints are checked as data/CSS; actual control reachability and horizontal overflow need browser validation; tracked in `#126` |
| SC-004 | `test/ui/submission.test.mjs`, `test/ui/order-fixtures.test.mjs` | Partial: stable ID persistence and fixture replay are covered, but uncertain order-response retry behavior is not exercised end-to-end in the UI; tracked in `#126` |
| SC-005 | `test/ui/host.test.mjs` | Partial: theme-change CSS-variable updates are checked; rendered text/control contrast across theme fixtures needs visual validation; tracked in `#126` |
| SC-006 | `test/ui/catalog.test.mjs` | Partial: column breakpoints and 3:4 frame declarations are checked; rendered overflow at phone/intermediate/desktop widths needs browser validation; tracked in `#126` |
| SC-007 | `test/ui/catalog.test.mjs`, `test/ui/lazy-images.test.mjs` | Local automated prefetch-range and lazy-load behavior covered |
| SC-008 | `test/ui/product-cart.test.mjs` | Local automated single-unit add and next-step choices covered |
| SC-009 | `test/unit/inquiries.test.mjs`, `test/unit/inquiry-endpoints.test.mjs`, `test/ui/inquiries.test.mjs` | Local automated server pricing, verified identity, omitted order fields, and inquiry submission covered |
| SC-010 | `test/unit/inquiry-callbacks.test.mjs`, `test/unit/inquiries.test.mjs` | Local automated setting authorization, persistence, and disabled-mode enforcement covered |
| SC-011 | `test/unit/inquiry-delivery.test.mjs`, `test/unit/inquiry-callbacks.test.mjs` | Local fake-adapter failure/retry and idempotency behavior covered; live delivery remains part of `#125` |
| SC-012 | `test/ui/inquiries.test.mjs`, `test/unit/inquiry-endpoints.test.mjs` | Local automated disclosure and rejection of caller-supplied identity covered |
| SC-013 | `test/unit/message-start.test.mjs`, `test/unit/inquiry-endpoints.test.mjs`, `test/unit/inquiry-delivery.test.mjs` | Fake-adapter coverage only; real launch/query context is `#123`, and Telegram publication is `#125` |
| SC-014 | `test/unit/inquiry-relay.test.mjs` | Local fake-adapter relay/closure coverage; real Telegram relay remains `#125` |
| SC-015 | `test/unit/inquiries.test.mjs`, `test/ui/inquiries.test.mjs` | Local automated one-active-thread, close, and reopen behavior covered |

`npm test` and local fixtures do not verify Telegram authentication, SDK
execution, Bot API delivery, the public Mini App URL, or database migration.
Release remains blocked until `#123`–`#125` pass; SC-002–SC-006 also remain
partially evidenced until `#126` is complete.

## Assumptions

- The first UI release covers the customer shopping flow only; administrator
  catalog and order management remain in authenticated Telegram bot controls.
- Existing `catalog`, `cart`, and `orders` endpoint contracts remain the
  source of truth for the standard order path. Cart inquiry mode adds a
  separate administrator-managed setting, inquiry record, and notification
  behavior.
- Phone consent uses the currently supported explicit-consent input. Telegram
  contact-sharing integration is out of this UI scope until a verified
  transport path is available.
- The app uses Telegram's theme and host controls where available and does not
  introduce a separate visual design system for the MVP.
- Local development and automated tests may use deterministic API fixtures;
  fixture data and browser preview identity are never considered authenticated
  production data.
- Inquiries are requests for administrator follow-up, not accepted or confirmed
  purchase orders. Telegram's Bot API mediates the inquiry conversation; it
  does not expose a direct administrator-to-customer private chat.
- Frontend framework and package choices are decided in the implementation
  plan; the MVP prioritizes a small runtime and dependency footprint.

### Future Roadmap (Not in Current Scope)

- **Shareable cart link**: A customer can share a store/Mini App link that
  encodes cart lines as `product_id:quantity` pairs separated by semicolons
  (for example, `product_id_1:quantity;product_id_2:quantity`). Opening the
  link opens the catalog and populates the recipient's cart for review and
  checkout. A future specification must define the canonical Telegram deep
  link/URL representation, validation and size limits, and behavior for
  unavailable or changed products. The link carries identifiers and
  quantities only; server-side catalog prices and availability remain
  authoritative.
- **Customer order history**: A signed-in customer can view their previously
  submitted orders and open an order's current details/status. A future
  specification must define list/detail fields, ordering, pagination, status
  refresh, and retention. Access must be restricted to orders belonging to
  the verified Telegram user. Existing administrator order-status history is
  not a customer-facing order-history screen.

These are roadmap items only: they add no current acceptance criteria, API
contract, or implementation task to this release.
