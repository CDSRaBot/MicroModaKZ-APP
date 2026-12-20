# Order Post-Processor Contract

The MVP defines this extension point without requiring a delivery provider,
analytics integration, or online payment implementation.

## Interface

```text
postProcessor.process(orderEvent) -> {
  status: "accepted" | "completed" | "failed",
  retryable: boolean,
  error_code: string|null
}
```

`orderEvent` contains an immutable order snapshot and a correlation identifier.
The processor MUST be safe to retry, MUST NOT alter the customer-facing order
contract, and MUST report categorized failures without returning sensitive
implementation details.
