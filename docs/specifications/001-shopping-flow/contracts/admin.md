# Administrator Contract

## Authorization

Every administrative command checks the sender Telegram ID against active
administrator records before reading protected data or performing mutations.
Unauthorized requests return a generic localized refusal without catalog, order,
or administrator details.

## Order status command

The handler accepts an order identifier, target status, and optional reason.
Allowed transitions are:

```text
created -> confirmed
created -> cancelled
confirmed -> completed
confirmed -> cancelled
```

The handler records the actor and transition in `OrderStatusHistory`. Attempts
to modify `completed` or make any other transition are rejected without a write.

## Notification processing

Each active administrator receives the fulfilment summary needed for operation.
Delivery attempts are recorded independently; a failed send does not change
order status or delete the order. Logs contain correlation/order IDs and failure
categories, never tokens, raw init data, or unnecessary personal data.
