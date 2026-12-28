# Payment-provider contract (v1)

This is a provider-neutral extension point. It specifies how a future payment
adapter may be called; it does not enable payment collection in the MVP.

## Versioned interface

The adapter MUST implement these two functions. `v1` is part of every request
and response so that an incompatible contract can be rejected before dispatch.

```text
paymentProvider.initiate(v1: PaymentInitiateInput)
  -> Promise<PaymentResult>

paymentProvider.reconcile(v1: PaymentReconcileInput)
  -> Promise<PaymentResult>
```

```json
{
  "contract_version": "payment-provider.v1",
  "operation_id": "payop_01H...",
  "idempotency_key": "order_public_001:initiate",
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

`PaymentReconcileInput` has the same fields, plus
`provider_reference: "pay_..."`. The reference is opaque, non-empty, and is
passed back exactly as returned by `initiate`; it is never parsed as an order
or customer identifier.

```json
{
  "contract_version": "payment-provider.v1",
  "operation_id": "payop_01H_reconcile",
  "idempotency_key": "order_public_001:reconcile:pay_123",
  "provider_reference": "pay_123",
  "order_snapshot": { "...": "the identical immutable snapshot" }
}
```

Every result has this shape:

```json
{
  "contract_version": "payment-provider.v1",
  "operation_id": "payop_01H...",
  "status": "pending",
  "provider_reference": "pay_123",
  "error": null
}
```

`status` is one of `not_required`, `pending`, `paid`, `failed`, or `unknown`.
`provider_reference` is required for `pending`, `paid`, and `failed` when a
provider has allocated one; it is `null` for `not_required` and may be `null`
for `unknown`. `error` is either `null` or:

```json
{
  "category": "transient",
  "code": "PROVIDER_TIMEOUT",
  "retryable": true
}
```

Error categories are `validation` (bad contract or snapshot; never retry
unchanged), `authentication` (provider credentials/configuration), `declined`
(a definitive payment refusal), `transient` (timeout, rate limit, or
temporary outage), `conflict` (idempotency/reference mismatch), and
`unknown` (the provider outcome cannot yet be determined). Codes are stable
machine-readable identifiers. Raw provider responses, credentials, card data,
and stack traces MUST NOT be returned.

## Invariants and transitions

* The caller creates the snapshot once and supplies it as an immutable,
  read-only value. The adapter MUST NOT mutate it or retain a mutable alias.
  A changed total, item, order ID, or currency is a new contract violation,
  not an instruction to update an order.
* Valid initiation transitions are `created -> not_required`, `created ->
  pending`, `created -> failed`, or `created -> unknown`. Reconciliation may
  return `pending`, `paid`, `failed`, or `unknown`. `paid` and `failed` are
  terminal; `paid -> failed` and `failed -> paid` are invalid.
* A timeout or transport failure is `unknown`, not `failed`: the charge may
  have succeeded. The caller MUST reconcile using the same reference (when
  known) and idempotency key before presenting a definitive outcome.
* Repeating an identical operation and idempotency key MUST return the same
  logical result and MUST NOT create a second charge. A retry after
  `transient` or `unknown` is therefore safe; a changed snapshot under the
  same key MUST be rejected as `conflict`.
* The adapter may call its provider, but MUST NOT write the application
  database, mutate a cart/order/customer, send customer messages, or decide
  fulfilment. The application owns persistence and customer-facing wording.

## Compatibility examples

An adapter that does not require payment returns:

```json
{
  "contract_version": "payment-provider.v1",
  "operation_id": "payop_01H",
  "status": "not_required",
  "provider_reference": null,
  "error": null
}
```

A provider timeout returns `status: "unknown"` with
`error: { "category": "unknown", "code": "PROVIDER_TIMEOUT", "retryable": true }`;
it MUST NOT return `failed` merely because no response arrived. A declined
payment returns `failed` with category `declined` and `retryable: false`.

## Explicit non-goals

This contract does not define a payment UI, card/token collection, webhooks,
provider selection, currency conversion, refunds, chargebacks, settlement,
inventory reservation, order-status mutation, or fulfillment. It does not
authorize implementation of payment collection in this MVP.
