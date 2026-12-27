# Research: Shopping Flow MVP

## Telegram Serverless runtime boundaries

**Decision**: Keep deployed code under `tgcloud/`; import only `sdk` and
relative project modules with `.js` extensions. Use endpoints for Mini App
calls and handlers for Telegram updates.

**Rationale**: The runtime has no filesystem or npm package access. The
platform supplies `ctx.initData` only after verifying Telegram Mini App init
data; application code must treat it as a trusted platform boundary, reject
missing or malformed identity, and never accept a client-supplied user ID.
Freshness and replay handling are platform responsibilities and must be
verified during runtime validation. Administrator handlers must additionally
enforce configured Telegram IDs.

**Alternatives considered**: A conventional Node server or shared frontend
imports were rejected because they are unavailable to the serverless runtime.

## Database and integrity

**Decision**: Use named tables in `tgcloud/schema.js`, JSON columns for
extensible product attributes and immutable order snapshots, whole-KZT integer
price fields, indexes for user, publication, status, and idempotency lookups,
and application-level integrity.

**Rationale**: The SDK uses asynchronous SQLite operations and does not support
usable foreign-key enforcement. Explicit validation and ordered writes are
therefore required.

**Alternatives considered**: Foreign-key declarations and an external database
were rejected by platform constraints.

## Order idempotency and atomicity

**Decision**: Require a client-generated `submission_id` scoped to the
customer and enforce a database-level composite unique constraint on
`(customer_id, submission_id)`. A duplicate submission may be replayed only
when a documented conflict-specific signal or a runtime-confirmed lost
uniqueness race proves that the insert failed for that exact conflict.
Otherwise preserve and propagate the original database error; replay behavior
remains pending. Re-read published products and prices immediately before
creating an immutable JSON items snapshot stored in the single Order row.
Create notification records only after the order insert succeeds.

**Rationale**: Client-side button disabling cannot protect against retries,
timeouts, duplicate requests, or concurrent submissions. The composite
constraint closes the lookup-before-insert race. Client prices and cart totals
are untrusted.

**Alternatives considered**: Time-window matching and client-only locking were
rejected because they can merge legitimate orders or miss retries. Separate
Order and OrderItem writes were rejected because the documented SDK exposes no
transaction API.

## Notification reliability

**Decision**: Persist the order before sending administrator notifications,
create one durable notification job per administrator, record delivery results,
and expose an administrator-triggered retry path until a supported scheduler is
verified. Honor Telegram retry metadata where available.

**Rationale**: Notification failure must not roll back a valid customer order.
Per-recipient results preserve partial-success diagnosis.

**Alternatives considered**: Making Telegram delivery part of the order
transaction was rejected because it is an external side effect.

## Localization and time

**Decision**: Store one primary product text variant in the MVP, localize
interface/system messages and notifications in Kazakh, Russian, and English,
and format displayed times in `Asia/Almaty`.

**Rationale**: This satisfies the approved scope while leaving product
translations extensible without changing the order snapshot contract.

**Alternatives considered**: Requiring three product translations at launch was
rejected as unnecessary MVP scope.

## Public identifiers

**Decision**: Use opaque EAN-13 strings for public product identifiers, with
`200` as the default internal-use prefix and configurable country/company/product
prefixes. Keep database implementation identifiers private.

**Rationale**: This supports the product-code requirement without exposing
sequential database IDs.

**Alternatives considered**: Direct integer IDs were rejected for public
contracts; replacing the business code with UUIDs would discard the requested
EAN-13 workflow.

Order identifiers use opaque random text values and are independent of product
EAN-13 identifiers.

## Product image storage

**Decision**: Store product image bytes in provider-neutral external object
storage or a CDN. Store only URL/key and image metadata in the Serverless
database, with an optional Telegram `file_id` for bot-side reuse.

**Rationale**: The official Serverless SDK supports retrieving Telegram file
bytes by `file_id`, but Mini App endpoints return JSON rather than arbitrary
binary responses. The SDK does not mandate an object-storage provider, so the
provider remains a deployment decision.

**Alternatives considered**: A Serverless JSON/base64 proxy is unsuitable for
catalog image delivery; static Mini App files are unsuitable for a growing
catalog; Telegram-only storage is insufficient as the browser-facing image
source.

## Platform invocation risk

**Decision**: The MVP uses an administrator-triggered retry command as the
known-supported invocation path. Automatic retries may be added only after the
platform exposes a documented scheduler or background worker.

**Rationale**: The local SDK documentation does not define a cron or background
worker API; promising an undiscoverable scheduler would violate reproducibility
and reliability.

**Alternatives considered**: Silent best-effort notification without durable
state was rejected by FR-013.

## Order insert and idempotency verification (T009)

The current local SDK reference supports the order write shape needed by the
contract, with important boundaries:

| Requirement | Supported/documented semantics | Evidence and limitation |
|---|---|---|
| Single-row order insert | `db.insert(orders).values(row).run()` inserts one row; database terminal operations are asynchronous and must be awaited. | `docs/tgcloud-sdk.md`, `db.insert()` and query-builder sections. This is one database statement, not a transaction covering later writes. |
| `(customer_id, submission_id)` uniqueness | A table callback may declare `uniqueIndex(name).on(t.customer_id, t.submission_id)`. The deployed schema declares `uidx_orders_customer_submission`. | `docs/tgcloud-sdk.md`, "Table-level constraints & indexes"; `tgcloud/schema.js`. The constraint is database-enforced after migration; local source inspection alone does not prove it exists in the live database. |
| Uniqueness-conflict replay | The documented insert API supports an explicit conflict action, but the local reference does not document a uniqueness-specific error class or code. Until such an operation/error is documented, preserve the original insert error; do not treat a later row lookup as proof that the error was a uniqueness conflict. | A replay may return the existing row only when a documented conflict-specific signal, or a runtime-confirmed lost uniqueness race, proves that exact cause. The concurrent duplicate/replay test is pending a Serverless token. |
| Multi-row atomicity | No transaction API is documented in the local SDK reference. | Do not assume that order insert, status history, or notification-delivery inserts commit or roll back together. Persist the Order first; perform dependent writes as recoverable follow-up work and record/reconcile partial failure. |

The SDK reference also documents `onConflictDoUpdate`, but that is not used for
order creation: silently updating an existing order could overwrite its
immutable snapshot. A future proven replay path must return the existing row unchanged and must
not create a second order or dependent notification set. This verification
is documentation/static evidence only; no `tgcloud run`, `tgcloud migrate`, or
`tgcloud push` result is claimed without a Serverless token.
