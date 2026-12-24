# Shopping Flow Procedure Graph

This document maps the MVP procedures, transport adapters, shared modules,
database entities, contracts, and future extension points.

```mermaid
flowchart TD
    Customer["Telegram user"]
    CatalogEndpoint["POST /api/catalog<br/>catalog contract"]
    CartEndpoint["POST /api/cart<br/>cart contract"]
    OrdersEndpoint["POST /api/orders<br/>order contract"]

    Customer --> CatalogEndpoint
    Customer --> CartEndpoint
    Customer --> OrdersEndpoint

    InitData["Verified ctx.initData.user.id"]
    Auth["auth.js<br/>identity and permissions"]
    Validation["validation.js<br/>input validation and stable errors"]
    Localization["localization.js<br/>kk / ru / en and Asia/Almaty"]
    Logging["logging.js<br/>correlation IDs and redacted logs"]

    CatalogEndpoint --> InitData
    CartEndpoint --> InitData
    OrdersEndpoint --> InitData
    InitData --> Auth

    CatalogEndpoint --> Validation
    CartEndpoint --> Validation
    OrdersEndpoint --> Validation
    CatalogEndpoint --> Localization
    CartEndpoint --> Localization
    OrdersEndpoint --> Localization
    CatalogEndpoint --> Logging
    CartEndpoint --> Logging
    OrdersEndpoint --> Logging

    Catalog["catalog.js<br/>published product queries"]
    CatalogMutation["Catalog admin procedures<br/>create / edit / publish / hide"]
    ProductDB[(Product)]
    ImageStorage["External object storage / CDN<br/>url or storage_key"]

    CatalogEndpoint --> Catalog
    Catalog --> ProductDB
    Catalog --> ImageStorage
    CatalogEndpoint -. "invalid EAN / hidden / not found" .-> CatalogError["Localized EndpointError"]

    AdminMessage["handlers/message.js<br/>admin commands"]
    CallbackHandler["handlers/callback_query.js<br/>callback routing"]
    AdminGuard{"Administrator.is_active?"}
    AdminDenied["ADMIN_NOT_AUTHORIZED"]

    AdminMessage --> Auth
    CallbackHandler --> Auth
    Auth --> AdminGuard
    AdminGuard -->|no| AdminDenied
    AdminGuard -->|yes| CatalogMutation
    CatalogMutation --> ProductDB
    CatalogMutation --> Validation
    CatalogMutation --> Logging

    Cart["cart.js<br/>get / add / update / remove"]
    CartDB[(Cart)]
    CartItemDB[(CartItem)]
    CartEndpoint --> Cart
    Cart --> CartDB
    Cart --> CartItemDB
    Cart --> ProductDB
    Cart --> Validation
    Cart --> Logging
    Cart --> CartResponse["items + total_kzt"]

    Orders["orders.js<br/>normalize / validate / create"]
    OrderDB[(Order)]
    HistoryDB[(OrderStatusHistory)]
    NotificationDB[(NotificationDelivery)]
    OrdersEndpoint --> Orders
    Orders --> Auth
    Orders --> Validation
    Orders --> Cart
    Orders --> ProductDB
    Orders --> OrderDB
    Orders --> Logging

    Consent["phone_consent<br/>confirmed + source"]
    Fulfilment["pickup or delivery<br/>address required for delivery"]
    Idempotency["submission_id<br/>customer-scoped"]
    Snapshot["items_snapshot<br/>immutable prices and quantities"]

    Orders --> Consent
    Orders --> Fulfilment
    Orders --> Idempotency
    Orders --> Snapshot
    Orders --> OrderResult["order_id + created status + total"]
    Orders -. "invalid input / empty cart / stale product" .-> OrderError["Localized EndpointError"]

    OrderDB --> NotificationDB
    Notification["notifications.js<br/>render / deliver / retry"]
    TelegramAPI["Telegram Bot API"]
    ActiveAdmins["Configured administrators<br/>is_active = true"]
    NotificationDB --> Notification
    Notification --> ActiveAdmins
    Notification --> TelegramAPI
    Notification --> Localization
    Notification --> Logging

    TelegramAPI --> DeliveryResult{"Delivery result"}
    DeliveryResult -->|success| Delivered["status = delivered"]
    DeliveryResult -->|failure| Failed["status = failed<br/>last_error + retry metadata"]

    AdminContract["admin.md<br/>admin command contract"]
    AdminMessage --> AdminContract
    CallbackHandler --> AdminContract
    AdminContract --> StatusCommand["order.status"]
    AdminContract --> RetryCommand["notification.retry"]

    StatusCommand --> StateMachine{"Allowed transition?"}
    StateMachine -->|no| InvalidTransition["INVALID_STATUS_TRANSITION"]
    StateMachine -->|yes| StatusWrite["Update Order.status"]
    StatusWrite --> HistoryWrite["Write OrderStatusHistory"]
    HistoryWrite --> Consistency{"Consistent order + history?"}
    Consistency -->|yes| StatusSuccess["history_recorded = true"]
    Consistency -->|no| Compensation["Compensating status update<br/>+ recovery log"]
    Compensation --> Recovery{"Compensation succeeded?"}
    Recovery -->|yes| StatusFailure["STATUS_PERSISTENCE_FAILED"]
    Recovery -->|no| RecoveryIncident["STATUS_PERSISTENCE_FAILED<br/>recovery incident"]

    RetryCommand --> RetrySelection["Select failed eligible deliveries"]
    RetrySelection --> Notification
    RetrySelection -. "none" .-> NoRetry["NO_RETRYABLE_DELIVERIES"]

    Created["created"] -->|confirm| Confirmed["confirmed"]
    Confirmed -->|complete| Completed["completed"]
    Created -->|cancel| Cancelled["cancelled"]
    Confirmed -->|cancel| Cancelled
    Completed -. "terminal" .-> Completed
    Cancelled -. "terminal" .-> Cancelled

    PaymentContract["payment-provider.md<br/>future extension"]
    PaymentInitiate["paymentProvider.initiate(orderSnapshot)"]
    PaymentReconcile["paymentProvider.reconcile(snapshot, reference)"]
    PostContract["post-processor.md<br/>future extension"]
    PostProcess["postProcessor.process(orderEvent)"]

    OrderDB -. "optional future integration" .-> PaymentContract
    PaymentContract --> PaymentInitiate
    PaymentInitiate --> PaymentReconcile
    OrderDB -. "immutable order event" .-> PostContract
    PostContract --> PostProcess
    PostProcess --> Logging

    classDef endpoint fill:#dbeafe,stroke:#2563eb,color:#111827
    classDef shared fill:#dcfce7,stroke:#16a34a,color:#111827
    classDef db fill:#fef3c7,stroke:#d97706,color:#111827
    classDef admin fill:#f3e8ff,stroke:#9333ea,color:#111827
    classDef error fill:#fee2e2,stroke:#dc2626,color:#111827
    classDef extension fill:#e5e7eb,stroke:#6b7280,color:#111827

    class CatalogEndpoint,CartEndpoint,OrdersEndpoint endpoint
    class Auth,Validation,Localization,Logging,Catalog,Cart,Orders,Notification shared
    class ProductDB,CartDB,CartItemDB,OrderDB,HistoryDB,NotificationDB db
    class AdminMessage,CallbackHandler,AdminContract,StatusCommand,RetryCommand admin
    class CatalogError,OrderError,AdminDenied,InvalidTransition,StatusFailure,RecoveryIncident,NoRetry error
    class PaymentContract,PaymentInitiate,PaymentReconcile,PostContract,PostProcess extension
```

## Contract map

| Procedure | Transport | Contract | Main input | Main result |
|---|---|---|---|---|
| Catalog browse | `POST /api/catalog` | [catalog.md](./contracts/catalog.md) | `product_id?`, `availability` | Product list or card |
| Cart operation | `POST /api/cart` | [cart.md](./contracts/cart.md) | `operation`, `product_id`, `quantity` | Cart items and `total_kzt` |
| Order creation | `POST /api/orders` | [order.md](./contracts/order.md) | `submission_id`, phone consent, fulfilment | Created order and immutable snapshot |
| Catalog administration | Telegram handler | [admin.md](./contracts/admin.md) | Product mutation command | Updated product |
| Order status | Telegram handler | [admin.md](./contracts/admin.md) | Order ID, target status, reason | New status and history result |
| Notification retry | Telegram handler | [admin.md](./contracts/admin.md) | Optional order ID | Selected and processed deliveries |
| Payment initiation | Future extension | [payment-provider.md](./contracts/payment-provider.md) | Immutable order snapshot | Provider status |
| Payment reconciliation | Future extension | [payment-provider.md](./contracts/payment-provider.md) | Snapshot and provider reference | Pending, paid, or failed |
| Order post-processing | Future extension | [post-processor.md](./contracts/post-processor.md) | Immutable order event | Accepted, completed, or failed |

## Invariants represented by the graph

1. Customer identity comes from verified `ctx.initData.user.id`.
2. `Administrator.is_active` controls both administrative authorization and
   new-order notification delivery.
3. In the MVP, `available` is derived from `Product.is_published`.
4. `availability_status` is a separate catalog filter.
5. `submission_id` prevents unintended duplicate orders per customer.
6. Notification failure does not invalidate an already-created order.
7. `completed` and `cancelled` are terminal order states.
8. Status/history persistence uses awaited writes, compensation, and recovery
   logging because no transaction API is assumed.
9. Payment and post-processing extensions do not change the customer-facing
   order contract.
10. Sensitive values are excluded from structured logs.
