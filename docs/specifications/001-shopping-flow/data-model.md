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
- `is_active`: whether the ID can perform administrative actions.
- `created_at`, `updated_at`: timestamps.

Administrator identity is protected configuration; no customer may edit it.

## Product

- `id`: stable opaque EAN-13 product identifier; it must contain 13 digits and a
  valid check digit. The default internal-use prefix is `200`, while
  country/company/product prefixes are configurable in protected configuration.
- `name`: primary-language product name.
- `description`: primary-language optional description.
- `images`: JSON array of Telegram media references or URLs.
- `price_kzt`: non-negative integer price in whole KZT.
- `attributes`: JSON object for extensible attributes.
- `is_published`: publication state and MVP availability flag.
- `created_at`, `updated_at`: timestamps.

Products are never treated as quantitatively limited in this MVP.

## Cart and cart item

`Cart` contains `customer_id`, `updated_at`, and an active identity.
`CartItem` contains `cart_id`, `product_id`, and a positive integer `quantity`.
The logical pair `(cart_id, product_id)` is unique. Cart totals are calculated
from current published product prices and are never the source of order truth.

## Order

`Order` contains:

- stable public opaque random text `order_id`; it must not expose sequential
  database identity or order volume;
- `customer_id`;
- required unique `submission_id` scoped to the customer;
- `status`: `created`, `confirmed`, `completed`, or `cancelled`;
- `fulfilment_type`: `pickup` or `delivery`;
- normalized phone and delivery address/comment snapshot;
- `items_snapshot`: immutable JSON array containing product ID, name,
  attributes, quantity, `unit_price_kzt`, and `line_total_kzt`;
- `total_kzt` in whole KZT;
- `created_at`, `updated_at`, and optional completion/cancellation timestamps.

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
in logs.

## Invariants

- Published products are customer-visible and available; hidden products cannot
  enter a new order.
- A cart quantity is a positive integer; no stock ceiling is applied.
- Delivery requires a non-empty address; pickup does not.
- An order is created only from a non-empty cart after product publication and
  price revalidation.
- A repeated `(customer_id, submission_id)` returns the original order.
- `completed` is terminal; every other transition must match the state machine.
- Logical child records are deleted or archived explicitly because foreign keys
  are unavailable.
