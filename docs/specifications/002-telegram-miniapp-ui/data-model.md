# Data Model: Telegram Mini App Shopping UI

Existing catalog, cart, and order entities remain authoritative for shopping.
The inquiry mode adds server-side settings, cart inquiry, conversation, and
delivery records in `tgcloud/schema.js`. Relationships are application-enforced
because this runtime does not support foreign keys.

## Catalog Product

**Source**: `POST /api/catalog`, defined by the shopping-flow catalog contract.

| Field | Type | Rule |
|---|---|---|
| `id` | string | Opaque product identifier returned by the service |
| `name` | string | Display as plain text |
| `description` | string or null | May be absent |
| `images` | array of image metadata | Use the returned URL where present; show a safe placeholder on load failure |
| `price_kzt` | non-negative integer | Format for display; never use as order authority |
| `attributes` | object | Render supported values as plain text |
| `availability` | string | Display returned availability |
| `available` | boolean | Only available products may be newly added |

Catalog metadata is returned as the existing full-list response. Image
downloads are progressive: fetch images visible in the viewport and those
approaching up to two viewport heights ahead; defer other image assets until
they approach the viewport. This UI requirement does not imply backend catalog
pagination.

Catalog cards use a 3:4 image frame and a responsive two-to-four-column grid.
The product detail joins all returned product fields and presents them in one
column beneath a two-line title area and image gallery.

## Cart View

**Source**: `POST /api/cart`.

| Field | Type | Rule |
|---|---|---|
| `items` | array of cart lines | Each line has `product_id`, `quantity`, `unit_price_kzt`, and `line_total_kzt` |
| `total_kzt` | non-negative integer | Render the server-returned total |

The cart endpoint does not return product name or images. The UI may join a
line with a product from the current published catalog by `product_id`. If no
published product matches, display an unavailable-item fallback using the ID,
permit removal/correction, and do not offer order submission while the server
rejects the hidden item.

## Order Draft

**Lifetime**: In-memory form state until a successful order or app session end;
fields remain available after recoverable validation/network errors and
back-navigation during the current app session.

| Field | Type | Rule |
|---|---|---|
| `phone` | string | Sent to backend normalization and validation |
| `phoneConsentConfirmed` | boolean | Must be `true` before submit |
| `fulfilment.type` | `pickup` or `delivery` | Required |
| `fulfilment.address` | string or empty | Required for delivery only |
| `fulfilment.comment` | string or empty | Optional |
| `language` | `kk`, `ru`, or `en` | Selected from supported Telegram language; fallback `ru` |

## Submission Attempt

| Field | Type | Rule |
|---|---|---|
| `submission_id` | opaque string | One key per order intent; reuse for uncertain retries |
| `state` | `idle`, `pending`, `uncertain`, or `confirmed` | Pending blocks repeated submit; uncertain retains its key; confirmed clears pending key |

Only the submission ID may be stored in `sessionStorage`. Do not persist the
phone, address, consent payload, or raw Telegram init data. When an unresolved
key exists after reload, let the customer re-enter the required order fields
and present a recovery path that retries with that same key before allowing
an unrelated order intent; the backend checks the key before reading the cart.

## Order Confirmation

**Source**: `POST /api/orders` success response.

The confirmation contains `order_id`, `status`, immutable `items`,
`total_kzt`, `fulfilment`, and `submission_id`. Render the returned values;
do not reconstruct confirmation truth from the current cart or product data.

Adding a product from detail changes only the cart. It is not an order
submission and does not create an order confirmation.

## Store Setting

| Field | Type | Rule |
|---|---|---|
| `key` | string | Primary key; MVP setting key is `inquiry_mode` |
| `value` | JSON/boolean | `false` by default; only an active administrator may update it |
| `updated_by_telegram_id` | integer | Verified administrator identity |
| `updated_at` | timestamp | Updated with the setting |

The endpoint returns the current server setting to select the checkout flow.
The submit endpoint reads the setting again; a client-provided mode is never
authoritative.

## Cart Inquiry

| Field | Type | Rule |
|---|---|---|
| `inquiry_id` | opaque string | Public correlation ID for bot messages |
| `customer_id` | integer | Internal customer record resolved from verified `ctx.initData.user.id` |
| `submission_id` | opaque string | Stable client key, unique with `customer_id` |
| `items_snapshot` | JSON array | Server-validated product identifiers, names, quantities and unit/line prices |
| `total_kzt` | non-negative integer | Calculated by the server |
| `status` | enum | `open` or `closed` |
| `created_at` | timestamp | Server time |
| `closed_at` | timestamp or null | Set once by an authorized customer or active administrator |
| `closed_by_telegram_id` | integer or null | Verified actor; customer or active administrator |

An inquiry is not an order and does not acquire order fulfillment or phone
fields. A unique index on `(customer_id, submission_id)` makes submission
retries return the original inquiry. The immutable snapshot survives later cart
or catalog changes.

## Active Inquiry Thread

| Field | Type | Rule |
|---|---|---|
| `customer_id` | integer | Primary/unique key; at most one thread row per customer |
| `inquiry_id` | opaque string or null | Current inquiry when status is `open` |
| `status` | enum | `open` or `closed` |
| `updated_at` | timestamp | Changed on open/close |

The row is a concurrency guard and routing pointer, not a second inquiry
record. Claiming or releasing it must use an atomic conditional database
operation. The implementation must test the SDK/runtime's uniqueness and
affected-row behavior before relying on it; if a claim loses a race, return the
existing open inquiry instead of exposing a second active thread. No foreign
key is assumed.

## Inquiry Delivery

Delivery records track external side effects separately from inquiry
persistence. Keep enough metadata to route, deduplicate, retry safe work, and
surface failures, but do not store relayed message bodies.

| Field | Type | Rule |
|---|---|---|
| `inquiry_id` | opaque string | Associated inquiry |
| `delivery_key` | string | Unique per inquiry, destination, delivery kind, and source update where applicable |
| `kind` | enum | `web_app_result`, `admin_notification`, `customer_control`, or `relayed_message` |
| `recipient_telegram_id` | integer | Verified user/admin destination |
| `source_chat_id` / `source_message_id` | integer or null | Reference for `copyMessage` relay; no message content |
| `telegram_message_id` | integer or null | Sent admin notification ID for reply routing |
| `status` | enum | `pending`, `in_flight`, `delivered`, `failed`, or `unknown` |
| `attempt_count` | non-negative integer | Increment per delivery attempt |
| `last_error` | safe text or null | Sanitized operational detail; no credentials or message body |
| `updated_at` | timestamp | Last state transition |

`answerWebAppQuery` is one-shot. If its result is uncertain, mark delivery
`unknown` and do not blindly repeat it. Regular message copies and admin
notifications can retry according to Bot API error class and stored source
message reference. An administrator reply is associated with its inquiry by
replying to that inquiry's bot notification; validate the mapped notification
and active administrator before relaying.

The customer and administrator receive close controls. A customer callback is
authorized only when its verified Telegram sender matches the inquiry owner;
an administrator callback requires an active administrator record. Closure
releases the customer's thread pointer. Late messages are not relayed as part
of a closed inquiry.

## UI Request State

Each screen request is one of `idle`, `loading`, `success`, or `error`.
Mutation state remains pending until the endpoint confirms it. Errors retain
the endpoint's safe localized description when available and otherwise map to
a generic localized message; raw exception text is not rendered.
