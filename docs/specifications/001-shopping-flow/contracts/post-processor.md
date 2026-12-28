# Order post-processor contract (v1)

This contract describes a future adapter for notifications, analytics, or
fulfillment hand-off. It does not implement any such integration.

## Versioned interface

```text
postProcessor.process(v1: OrderProcessInput)
  -> Promise<OrderProcessResult>
```

The exact v1 input is:

```json
{
  "contract_version": "order-post-processor.v1",
  "event_id": "evt_01H...",
  "idempotency_key": "order_public_001:created",
  "event_type": "order.created",
  "order_snapshot": {
    "order_id": "order_public_001",
    "submission_id": "submission-001",
    "status": "created",
    "currency": "KZT",
    "total_kzt": 3000,
    "items": [
      {
        "product_id": "2000000000008",
        "quantity": 2,
        "unit_price_kzt": 1500,
        "line_total_kzt": 3000
      }
    ],
    "fulfilment": { "type": "pickup" }
  }
}
```

The snapshot, event type, event ID, and idempotency key are immutable. The
result is always:

```json
{
  "contract_version": "order-post-processor.v1",
  "event_id": "evt_01H...",
  "status": "accepted",
  "retryable": true,
  "error": null
}
```

`status` is `accepted`, `completed`, `failed`, or `unknown`. `error` is
`null`, or `{ "category": "...", "code": "..." }`. Categories are
`validation` (invalid event/snapshot), `authentication` (integration
credentials), `transient` (timeout, rate limit, or outage), `conflict`
(idempotency mismatch), and `permanent` (the event cannot be processed).
Codes are stable and safe to log; secrets, raw responses, and stack traces are
never part of the result. `retryable` MUST be `true` only when another attempt
with the same key can make progress.

## Invariants, transitions, and retries

* A processor MUST treat the input as read-only and MUST NOT mutate it or
  retain a mutable reference. It MUST NOT write the application database,
  change an order/cart/customer, charge a payment, or alter the
  customer-facing order contract.
* A first attempt may return `accepted` (work durably handed to the external
  system), `completed`, `failed`, or `unknown`. `accepted` may transition to
  `completed`, `failed`, or `unknown`; `unknown` may be retried and may resolve
  to `accepted`, `completed`, or `failed`. `completed` and `failed` are
  terminal. A processor MUST NOT report `completed` if delivery/hand-off was
  not confirmed.
* Timeout or connection loss is `unknown` with `retryable: true`, because the
  external side effect may have happened. It is not evidence of failure.
* Repeating an identical event and idempotency key MUST be safe and produce the
  same logical side effect/result. The processor MUST deduplicate its external
  work. Reusing a key with a different event or snapshot is `conflict` and is
  not retryable.
* The caller owns persistence, retry scheduling, and customer/admin wording.
  The processor reports an outcome; it does not directly mutate customer data.

## Compatibility examples

An already-completed notification:

```json
{
  "contract_version": "order-post-processor.v1",
  "event_id": "evt_01H",
  "status": "completed",
  "retryable": false,
  "error": null
}
```

A lost response:

```json
{
  "contract_version": "order-post-processor.v1",
  "event_id": "evt_01H",
  "status": "unknown",
  "retryable": true,
  "error": { "category": "transient", "code": "PROCESSOR_TIMEOUT" }
}
```

## Explicit non-goals

The contract does not select a vendor, define delivery pricing or tracking,
send Telegram messages, schedule retries, define webhook authentication,
provide a queue, or implement fulfillment, analytics, payment, refunds, or
database migrations. Those concerns remain outside this MVP.
