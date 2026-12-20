# Payment Provider Contract

The MVP defines this extension point without implementing payment collection.

## Interface

```text
paymentProvider.initiate(orderSnapshot) -> {
  status: "not_required" | "pending" | "failed",
  provider_reference: string|null,
  error_code: string|null
}

paymentProvider.reconcile(orderSnapshot, provider_reference) -> {
  status: "pending" | "paid" | "failed",
  provider_reference: string
}
```

The provider receives an immutable order snapshot and MUST NOT mutate customer
cart or order data directly. Provider errors are categorized and MUST NOT leak
credentials or raw provider responses to customers.
