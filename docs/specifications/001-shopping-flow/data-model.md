# Data Model: Shopping Flow MVP

## Customer

- `id`: stable internal integer identifier.
- `telegram_id`: required unique Telegram user ID.
- `username`: optional display value.
- `display_name`: optional display value.
- `phone`: nullable normalized `+7XXXXXXXXXX`, populated only after consent.
- `phone_consent_source`: nullable `telegram_contact` or `explicit`, required
  whenever `phone` is present.
- `language`: `kk`, `ru`, or `en`.
- `created_at`, `updated_at`: unambiguous timestamps.

One customer owns one active cart and many orders.

## Administrator

- `telegram_id`: required unique configured Telegram ID.
- `is_active`: whether the ID can perform administrative actions and receive
  new-order notifications.
- `created_at`, `updated_at`: timestamps.

Administrator identity is protected configuration; no customer may edit it.

## Product

- `id`: stable opaque EAN-13 product identifier; it must contain 13 digits and a
  valid check digit. The default internal-use prefix is `200`, while
  country/company/product prefixes are configurable in protected configuration.
- `name`: primary-language product name.
- `description`: primary-language optional description.
- `images`: JSON array of image asset objects containing an external
  exactly one of `url` or `storage_key`, MIME type, width, height, and optional
  Telegram `file_id`; image bytes are not stored in the Serverless database.
  `url` must be an absolute HTTPS URL. `storage_key` must be a non-empty
  relative key without `..` path segments. MIME type must be
  `image/jpeg`, `image/png`, or `image/webp`; width and height must be integers
  from 1 through 10,000; and `file_id`, when present, must be non-empty.
- `price_kzt`: non-negative integer price in whole KZT.
- `attributes`: JSON object for extensible attributes.
- `is_published`: publication state and the source of the MVP `available`
  output field. A published product is available for ordering.
- `availability_status`: `in_stock` in the MVP; a separate catalog filter and
  an extensible field for future availability states. It does not override
  `is_published` when calculating `available`.
- `created_at`, `updated_at`: timestamps.

Products are never treated as quantitatively limited in this MVP.

## Cart and cart item

`Cart` contains `customer_id`, `updated_at`, and an active identity.
`CartItem` contains `cart_id`, `product_id`, and a positive safe-integer
`quantity`.
The logical pair `(cart_id, product_id)` is unique. Cart totals are calculated
from current published product prices and are never the source of order truth.

## Order

`Order` contains:

- stable public opaque random text `order_id`; it must not expose sequential
  database identity or order volume;
- `customer_id`;
- required `submission_id` scoped to the customer; the pair
  `(customer_id, submission_id)` has a database-enforced unique constraint;
- `status`: `created`, `confirmed`, `completed`, or `cancelled`;
- `fulfilment_type`: `pickup` or `delivery`;
- normalized phone and delivery address/comment snapshot;
- `items_snapshot`: immutable JSON array containing product ID, name,
  attributes, quantity, `unit_price_kzt`, and `line_total_kzt`;
- `total_kzt` in whole KZT;
- `created_at` and `updated_at`.

`OrderStatusHistory` contains:

- `order_id`;
- `previous_status`;
- `next_status`;
- `actor_telegram_id`;
- `reason`;
- `created_at`.

Valid transitions are:

```text
created -> confirmed -> completed
created -> cancelled
confirmed -> cancelled
```

`NotificationDelivery` contains:

- `order_id`;
- `administrator_telegram_id`;
- `status`;
- `attempt_count`;
- `next_attempt_at`;
- `last_error`;
- `sent_at`;
- `created_at`;
- `updated_at`.

It supports partial success and retry diagnosis without exposing personal data
in logs. A pending delivery with `attempt_count = 0` is unclaimed. Before
calling Telegram, an attempt stores `DELIVERY_OUTCOME_UNKNOWN`, increments the
attempt count, and sets `next_attempt_at` to a 60-second recovery lease. If
the outcome cannot be persisted, retrying after lease expiry is at-least-once
and may deliver a duplicate.

## Invariants

- Published products are customer-visible and available; hidden products cannot
  enter a new order.
- In the MVP, `available` is derived from `is_published`; `availability_status`
  is not a second stored availability flag.
- A cart quantity is a positive safe integer; no stock ceiling is applied.
- Delivery requires a non-empty address; pickup does not.
- An order is created only from a non-empty cart after product publication and
  price revalidation.
- A repeated `(customer_id, submission_id)` returns the original order.
- `completed` is terminal; every other transition must match the state machine.
- Logical child records are deleted or archived explicitly because foreign keys
  are unavailable.
