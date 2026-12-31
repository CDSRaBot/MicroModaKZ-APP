# Administrator Contract

## Authorization

Every administrative command checks the sender Telegram ID against active
administrator records before reading protected data or performing mutations.
The same `is_active` flag determines whether the administrator is included in
new-order notification delivery.
Unauthorized requests return a generic localized refusal without catalog, order,
or administrator details.

The normalized command context contains:

```json
{
  "actor_telegram_id": 1001,
  "language": "kk|ru|en"
}
```

The raw Telegram update and raw init data are transport concerns and are not
passed to shared business logic.

Unauthorized requests fail with:

```json
{
  "code": "ADMIN_NOT_AUTHORIZED",
  "description": "localized refusal"
}
```

No protected read or write occurs after an authorization failure.

## Callback actions

Catalog action buttons use the transport-only callback data formats
`catalog.publish:<13-digit-product-id>` and
`catalog.hide:<13-digit-product-id>`. The callback handler acknowledges every
query, validates the action, authenticates the sender as an active
administrator, and delegates the mutation to the catalog service. Malformed
or unauthorized callbacks are acknowledged but do not perform a protected
read or write.

## Catalog commands

Catalog commands use the following normalized inputs:

### Create product

```json
{
  "command": "catalog.create",
  "product": {
    "id": "2001234567893",
    "name": "string",
    "description": "string|null",
    "images": [],
    "price_kzt": 0,
    "attributes": {},
    "is_published": false,
    "availability_status": "in_stock"
  }
}
```

The product identifier, price, image assets, availability state, and text
fields are validated according to `data-model.md`. Each image must contain
exactly one of `url` or `storage_key`, use a supported image MIME type, and
contain valid dimensions. The identifier is immutable after creation.

### Edit product

```json
{
  "command": "catalog.edit",
  "product_id": "2001234567893",
  "changes": {
    "name": "string",
    "description": "string|null",
    "images": [],
    "price_kzt": 0,
    "attributes": {},
    "availability_status": "in_stock"
  }
}
```

Only supplied mutable fields are changed. `product_id` cannot be changed by
the edit command.

### Publish or hide product

```json
{
  "command": "catalog.publish|catalog.hide",
  "product_id": "2001234567893"
}
```

Publishing sets `is_published` to `true`; hiding sets it to `false`.
Availability and publication are kept as separate fields.

Successful catalog mutations return:

```json
{
  "ok": true,
  "command": "catalog.create|catalog.edit|catalog.publish|catalog.hide",
  "product_id": "2001234567893",
  "updated_at": "timestamp"
}
```

Catalog command failures use stable codes:

- `INVALID_PRODUCT_ID`
- `INVALID_PRODUCT_DATA`
- `PRODUCT_NOT_FOUND`
- `PRODUCT_ALREADY_EXISTS`
- `PRODUCT_CONFLICT`

Failures do not perform a partial product write.

## Order status command

The handler accepts an order identifier, target status, and optional reason.
The normalized input is:

```json
{
  "command": "order.status",
  "order_id": "opaque-order-id",
  "target_status": "confirmed|completed|cancelled",
  "reason": "optional string"
}
```

The message transport accepts the equivalent command
`/order status <order-id> <target-status> [reason]` and a JSON object with the
same fields. Parsing is performed before authorization; malformed commands are
refused without reading or writing protected order data.

Allowed transitions are:

```text
created -> confirmed
created -> cancelled
confirmed -> completed
confirmed -> cancelled
```

The successful result is:

```json
{
  "ok": true,
  "command": "order.status",
  "order_id": "opaque-order-id",
  "status": "confirmed|completed|cancelled",
  "history_recorded": true
}
```

The handler records the actor and transition in `OrderStatusHistory` and
updates the order status with a compare-and-set condition on the previously
read status. If the condition matches no row, the handler returns
`ORDER_STATUS_CONFLICT` and records no history. If history persistence fails,
the implementation attempts a compensating update only while the order still
has the transition's target status; it must not overwrite a newer transition.
If compensation also fails, it returns `STATUS_PERSISTENCE_FAILED`, logs a
recovery failure, and requires operator reconciliation; it must not report
success. Attempts to modify `completed` or make any other transition are
rejected without a write.

Order command failures use stable codes:

- `ORDER_NOT_FOUND`
- `INVALID_STATUS`
- `INVALID_STATUS_TRANSITION`
- `ORDER_STATUS_CONFLICT`
- `STATUS_PERSISTENCE_FAILED`

## Notification retry command

An active administrator may retry eligible failed deliveries and pending
deliveries whose earlier attempt is unclaimed or whose 60-second recovery lease
has expired:

```json
{
  "command": "notification.retry",
  "order_id": "optional-opaque-order-id"
}
```

With `order_id`, only eligible deliveries for that order are selected. Without
it, the handler selects eligible deliveries according to their state and retry
metadata. Already delivered records are not sent again. Before dispatching each
delivery, the handler checks the recipient's current `Administrator.is_active`;
inactive administrators are not retried.

Candidate reads use ascending notification IDs and bounded pages. One retry
invocation processes no more than 100 eligible deliveries, so it does not
materialize the full notification table in memory.

Each attempt is claimed with a conditional write using the notification ID,
state, and prior attempt count. The claim stores `DELIVERY_OUTCOME_UNKNOWN` and
a 60-second lease before calling Telegram. If the final database update fails
after Telegram accepts the message, the record remains recoverable and can be
retried after the lease. Delivery is at-least-once in this case, so a duplicate
Telegram message is possible; the failure is logged with the order ID and a
non-sensitive failure code, never the message body or customer details.
Outcome updates are also conditional on the claimed attempt count; a late
attempt cannot overwrite the result of a newer attempt.

The successful result is:

```json
{
  "ok": true,
  "command": "notification.retry",
  "order_id": "optional-opaque-order-id",
  "selected_count": 1,
  "processed_count": 1
}
```

Retry failures use stable codes:

- `ORDER_NOT_FOUND`
- `NO_RETRYABLE_DELIVERIES`
- `RETRY_NOT_ALLOWED`

## Notification processing

Each active administrator receives the fulfilment summary needed for operation.
Delivery attempts are recorded independently; a failed send does not change
order status or delete the order. Logs contain correlation/order IDs and failure
categories, never tokens, raw init data, or unnecessary personal data.

All commands record structured audit information with the actor ID, command,
correlation ID, target entity ID, result category, and non-sensitive failure
code. Customer phone numbers, raw init data, tokens, and credentials are not
written to logs.
