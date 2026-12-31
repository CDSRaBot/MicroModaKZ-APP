# Order Contract

## `orders`

**Transport**: Mini App endpoint `POST /api/orders`  
**Input**:

```json
{
  "submission_id": "client-generated-key",
  "phone": "+77001234567",
  "phone_consent": {
    "confirmed": true,
    "source": "telegram_contact|explicit"
  },
  "fulfilment": {
    "type": "pickup|delivery",
    "address": "required for delivery",
    "comment": "optional"
  },
  "language": "kk|ru|en"
}
```

The endpoint derives customer identity from verified init data. The current
Mini App adapter accepts only explicit `phone_consent.confirmed = true` consent;
a Telegram contact-sharing source requires a separately verified transport
adapter and is rejected until that evidence is available. The endpoint stores
the `phone_consent_source`, normalizes the phone, rechecks cart contents and
current product prices, creates the immutable snapshot, and then creates durable
notification records. Failed records are retried through the administrator
retry command in the MVP.

**Success output**:

```json
{
  "order_id": "string",
  "status": "created",
  "items": [],
  "total_kzt": 0,
  "fulfilment": {},
  "submission_id": "string"
}
```

After validating a well-formed request and verified customer, the endpoint
looks up `(customer_id, submission_id)` before reading the cart. If found, it
returns the stored order result unchanged: current cart contents, product
publication, prices, and changed but valid retry payload fields do not alter
the original order, and the replay does not repeat profile writes or
notification dispatch. A lookup miss proceeds to snapshot validation and
insertion. If insertion reports the documented uniqueness conflict (including
a runtime-confirmed lost race), the endpoint looks up and returns the winning
order. Other insert failures are propagated and are not converted into a
replay. Notification records are created only after a new order row is
successfully inserted.
Invalid input uses `EndpointError` with a stable error code and localized
description; unexpected failures are logged and returned as generic platform
errors.

## Payment and post-processing extension points

Payment providers receive an order contract and return initiation, confirmation,
failure, or reconciliation results. Post-processors receive an immutable order
event and report success or a categorized failure. Neither extension is
required to create an order in this MVP.
