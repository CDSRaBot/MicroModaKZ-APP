# Order Contract

## `orders`

**Transport**: Mini App endpoint `POST /api/orders`  
**Input**:

```json
{
  "submission_id": "client-generated-key",
  "phone": "+77001234567",
  "fulfilment": {
    "type": "pickup|delivery",
    "address": "required for delivery",
    "comment": "optional"
  },
  "language": "kk|ru|en"
}
```

The endpoint derives customer identity from verified init data. It validates
consent, normalizes the phone, rechecks cart contents and current product
prices, creates the immutable snapshot, and then schedules notification
processing by creating durable notification records. Failed records are retried
through the administrator retry command in the MVP.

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

The same customer and `submission_id` return the original success output.
Invalid input uses `EndpointError` with a stable error code and localized
description; unexpected failures are logged and returned as generic platform
errors.

## Payment and post-processing extension points

Payment providers receive an order contract and return initiation, confirmation,
failure, or reconciliation results. Post-processors receive an immutable order
event and report success or a categorized failure. Neither extension is
required to create an order in this MVP.
