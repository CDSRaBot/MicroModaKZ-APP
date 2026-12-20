# Data Model: Shopping Flow MVP

## Customer

- `id`: stable internal integer identifier.
- `telegram_id`: required unique Telegram user ID.
- `username`: optional display value.
- `display_name`: optional display value.
- `phone`: nullable normalized `+7XXXXXXXXXX`, populated only after consent.
- `language`: `kk`, `ru`, or `en`.
- `created_at`, `updated_at`: unambiguous timestamps.

One customer owns one active cart and many orders.

## Administrator

- `telegram_id`: required unique configured Telegram ID.
- `is_active`: whether the ID can perform administrative actions.
- `created_at`, `updated_at`: timestamps.

Administrator identity is protected configuration; no customer may edit it.

## Product

- `id`: stable internal identifier.
- `name`: primary-language product name.
- `description`: primary-language optional description.
- `images`: JSON array of Telegram media references or URLs.
- `price_minor`: non-negative integer price in KZT minor units.
- `attributes`: JSON object for extensible attributes.
- `is_published`: publication state and MVP availability flag.
- `created_at`, `updated_at`: timestamps.

Products are never treated as quantitatively limited in this MVP.

## Cart and cart item

`Cart` contains `customer_id`, `updated_at`, and an active identity.
`CartItem` contains `cart_id`, `product_id`, and a positive integer `quantity`.
The logical pair `(cart_id, product_id)` is unique. Cart totals are calculated
from current published product prices and are never the source of order truth.

## Order and order item

`Order` contains:

- stable public `order_id`;
- `customer_id`;
- required unique `submission_id` scoped to the customer;
- `status`: `created`, `confirmed`, `completed`, or `cancelled`;
- `fulfilment_type`: `pickup` or `delivery`;
- normalized phone and delivery address/comment snapshot;
- `total_minor` in KZT;
- `created_at`, `updated_at`, and optional completion/cancellation timestamps.

`OrderItem` contains product ID, product name/attributes snapshot, quantity,
unit price, and line total. Items are immutable after order creation.

`OrderStatusHistory` contains order ID, previous status, next status, actor
Telegram ID, timestamp, and optional reason. Valid transitions are:

```text
created -> confirmed -> completed
created -> cancelled
confirmed -> cancelled
```

`NotificationDelivery` contains order ID, administrator Telegram ID, delivery
status, attempt count, next attempt time, last error category, and timestamps.
It supports partial success and retry diagnosis without exposing personal data in
logs.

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
