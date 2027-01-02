# UI Contract: Telegram Mini App Shopping UI

## Host boundary

- Production runs inside Telegram and loads the official Telegram Web App
  script before the frontend module.
- The frontend calls `Telegram.WebApp.ready()` after its initial UI is ready.
- Telegram theme variables are used for page background, text, secondary
  surfaces, links, primary actions, and destructive states. Theme changes are
  reflected without requiring a manual reload.
- Telegram BackButton is shown for nested product/detail/checkout views and
  returns to the preceding UI state. The main purchase action may use Telegram
  MainButton when appropriate; its click handler and progress state must match
  the current screen.
- Product detail uses Telegram MainButton with localized “Order” text; the
  action adds one unit to the cart and never creates an order directly.
- The app does not read client identity as proof of authentication and does
  not send raw `initData` itself.
- Inquiry launch uses an inline `web_app` button in the private bot chat.
  The inquiry endpoint reads verified `ctx.initData.user` and `query_id`;
  neither value is accepted from the Mini App request body.
- The endpoint persists the inquiry before calling `answerWebAppQuery`. A
  missing/expired `query_id` or uncertain Bot API result must be represented
  as an explicit partial-delivery state; it must not erase the inquiry or
  claim that the customer-originated message appeared in chat.
- When possible, send a separate bot-authored control/recovery message to the
  verified customer chat. It must not be presented as a customer-originated
  post. If neither chat delivery succeeds, keep the inquiry and show a
  saved-but-not-delivered state in the app and to authorized administrators.
- Telegram may close the Mini App after `answerWebAppQuery` succeeds. The
  customer-originated chat result and a bot-authored control message are the
  primary confirmation/recovery surfaces; do not require the Mini App to stay
  open to complete the inquiry.
- The production client is available only when Telegram supplies non-empty
  `initData` and the Serverless bridge; this is a host-availability check, not
  authentication. The host bridge remains responsible for transmitting and
  verifying its initialization data.
- Without the host bridge, production displays a safe “open in Telegram”
  state. Local tests may inject a fixture client; fixture mode cannot claim a
  real authenticated user or submit a production order.

## Typed endpoint client

The UI depends on an injected interface with operations equivalent to:

```text
getCatalog(language) -> { products, language }
getCart(language) -> { items, total_kzt }
addToCart(product_id, quantity, language) -> cart response
updateCart(product_id, quantity, language) -> cart response
removeFromCart(product_id, language) -> cart response
getCheckoutMode(language) -> { mode: "order" | "inquiry" }
createOrder(input) -> order confirmation
createInquiry({ submission_id, language }) -> inquiry outcome
```

The production client maps operations to the existing same-host endpoints:

| UI operation | Endpoint input |
|---|---|
| Catalog | `catalog`: `{ availability: "all", language }` |
| Cart read | `cart`: `{ operation: "get", language }` |
| Add line | `cart`: `{ operation: "add", product_id, quantity, language }` |
| Set quantity | `cart`: `{ operation: "update", product_id, quantity, language }` |
| Remove line | `cart`: `{ operation: "remove", product_id, language }` |
| Checkout configuration | New `checkoutConfig` endpoint: `{ language }` |
| Submit order | `orders`: `{ submission_id, phone, phone_consent: { confirmed: true, source: "explicit" }, fulfilment, language }` |
| Submit inquiry | New `inquiries` endpoint: `{ operation: "submit", submission_id, language }` |

Requests use `Telegram.WebApp.Serverless.call(name, input, callback)` from the
official host script. Callback failures are normalized to a typed UI error
containing a stable code when provided, safe description, and optional field
identifier. Unknown errors map to a localized generic message. Do not render
raw stack traces, raw platform errors, or request credentials.

The inquiry endpoint reads the server cart and current mode; it does not accept
client item prices, cart totals, mode, Telegram user ID, or `query_id`. Return
an inquiry ID, persisted status, duplicate/replay indicator, and an explicit
chat-publication state (`delivered`, `failed`, or `unknown`). A persisted
inquiry with uncertain Telegram delivery is a partial outcome: tell the
customer it was saved but do not claim a bot-chat post was sent. A retry with
the same submission ID returns the same inquiry and must not blindly retry a
one-shot `answerWebAppQuery`.

The backend contracts remain authoritative:

- [catalog.md](../../001-shopping-flow/contracts/catalog.md)
- [cart.md](../../001-shopping-flow/contracts/cart.md)
- [order.md](../../001-shopping-flow/contracts/order.md)

## UI states

- **Catalog**: loading, populated, empty, retryable error.
- **Product detail**: loaded product, unavailable/not found, add pending,
  add confirmed/error.
- **Cart**: loading, empty, populated, unavailable line, mutation pending,
  mutation confirmed/error.
- **Checkout**: editable draft, field validation error, submitting, uncertain
  outcome with retry using the same submission ID, confirmed order.

Do not optimistically persist a cart mutation as confirmed. Refresh or use the
returned cart response after each successful mutation.

The cart exposes one-unit decrement/increment controls and an explicit remove
action. Decrement is disabled at quantity one; it never silently removes an
item. While a cart mutation is pending, all cart mutation controls are disabled
and the previous confirmed cart remains visible. A failed mutation keeps that
confirmed cart and shows a localized recovery message. A “Continue shopping”
action returns to the catalog from both empty and populated carts.

A populated cart offers “Checkout” only when every line maps to an available
catalog product. Checkout collects a Kazakhstan phone number, explicit phone
consent, pickup or delivery, a required delivery address, and an optional
comment. The form values stay in memory and survive recoverable errors and
back-navigation during the current app session; they are not persisted.
Submission sends only the order contract fields and uses the existing `orders`
endpoint. The server-returned confirmation is displayed as the authoritative
order snapshot.

An unresolved submission retains only its `submission_id` in session storage.
After reload, the customer re-enters the form and can safely retry using that
same ID; the backend returns an existing order before checking the current cart.
A successful confirmation clears the stored ID and the in-memory form values.
If session storage is unavailable or cannot persist the ID, the UI reports the
problem and does not send the order without retry protection.

When checkout mode is `inquiry`, omit the phone, consent, fulfilment, address,
and comment fields. Explain before submit that the cart and verified Telegram
identity will go to store administrators and that later messages in the bot
conversation are relayed. Reject an empty cart, stale/unavailable products, a
disabled server mode, or an existing active customer conversation. The
customer can close the active inquiry using the close control in the bot chat;
the checkout UI must explain that a second inquiry is blocked until closure.

In the bot:

- `/start` provides the inline Mini App launch button; inquiry checkout must
  be tested from that launch so `query_id` is available to the backend.
- An active administrator changes the store-wide mode with a persistent
  inline toggle. The callback handler checks the sender against the active
  administrator table and stores the mode; the UI is never an authority.
- Each admin inquiry notice includes its ID and reply/close actions. An admin
  replies to that notice with Telegram's reply-to-message interaction; the
  handler resolves the original notice to an inquiry and verifies that the
  sender is still active before relaying.
- The bot sends the customer a control message with a close action. A customer
  close callback is valid only when the verified sender matches the inquiry
  owner. Closing releases the single active-thread slot; a new inquiry can
  then be created.
- Customer messages in the private bot chat route to the customer's active
  inquiry. Supported message types are copied to active administrators with
  the inquiry ID; unsupported types receive an explicit explanation. Admin
  replies are copied to the customer and tagged with the same ID. Messages
  without an active thread and non-reply admin messages keep their existing
  handler behavior.
- Do not persist message bodies. Store delivery metadata and source message
  references only as needed for idempotent retry; redact message content from
  logs. Failed Bot API delivery is visible to an authorized administrator and
  does not close or delete the inquiry.

## Screen layout and image loading

### Catalog

- Use a photo-led responsive grid with two columns at phone widths, three at
  intermediate widths, and four at desktop widths. Column selection follows
  the available WebView viewport width. Implementation breakpoints must keep
  each card legible and must not create horizontal overflow.
- Product image frames use a fixed 3:4 width-to-height ratio and crop/contain
  behavior appropriate to the returned product image without changing the
  card frame.
- The name and price remain legible below or over the image using current
  Telegram theme colors. Long names must not force cards wider than their grid
  cells.
- Catalog metadata is loaded from the existing endpoint response. This MVP
  does not add catalog pagination.
- Defer image requests for cards outside the current visible area. Progressive
  preloading may request images as they approach, up to two viewport heights
  ahead in the scroll direction. Do not eagerly request every image on initial
  render.

### Product detail

Use a single-column view in this order:

1. A title/header area capped at two lines.
2. The product image or swipeable/scrollable gallery when multiple images
   exist; retain a 3:4 image frame and show a safe placeholder on failures.
3. Product description and plain-text product information, including price
   and availability.
4. Telegram MainButton labelled “Order” in the selected language.

The MainButton action adds quantity one to the cart. During the request it
shows progress and blocks duplicate taps. On success, present an accessible
choice to continue browsing or open the cart; selecting either is explicit.
On failure, keep the customer on the detail view and show a localized
recoverable error.

## Navigation

Views are catalog, product detail, cart, checkout, and order confirmation.
Back navigation must not cause a submit. While an order request is pending,
disable duplicate submission and show progress. An uncertain result retains
the submission key and offers retry; it must not silently generate a new key.

## Localization and formatting

Supported locales are Kazakh (`kk`), Russian (`ru`), and English (`en`).
Unsupported or missing Telegram language falls back to Russian. Prices are
formatted as whole KZT amounts. User and product content is rendered as text,
not injected HTML.

## Browser-preview behavior

Browser preview is for layout and deterministic fixtures only. If the
production host bridge is absent, do not call production endpoints with a
fabricated identity. Fixture responses are isolated behind an injected client
and cannot be confused with real orders.
