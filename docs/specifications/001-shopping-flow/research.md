# Research: Shopping Flow MVP

## Telegram Serverless runtime boundaries

**Decision**: Keep deployed code under `tgcloud/`; import only `sdk` and
relative project modules with `.js` extensions. Use endpoints for Mini App
calls and handlers for Telegram updates.

**Rationale**: The runtime has no filesystem or npm package access. Verified
`ctx.initData` is the trust boundary for Mini App user identity, while
administrator handlers must enforce configured Telegram IDs.

**Alternatives considered**: A conventional Node server or shared frontend
imports were rejected because they are unavailable to the serverless runtime.

## Database and integrity

**Decision**: Use named tables in `tgcloud/schema.js`, JSON columns for
extensible product attributes and immutable order snapshots, indexes for user,
publication, status, and idempotency lookups, and application-level integrity.

**Rationale**: The SDK uses asynchronous SQLite operations and does not support
usable foreign-key enforcement. Explicit validation and ordered writes are
therefore required.

**Alternatives considered**: Foreign-key declarations and an external database
were rejected by platform constraints.

## Order idempotency and atomicity

**Decision**: Require a client-generated `submission_id` scoped to the
customer and enforce a unique lookup before creating an order. Re-read
published products and prices immediately before creating immutable snapshots.
Use a single transaction primitive if the SDK exposes one; otherwise verify the
supported atomic operation before implementation.

**Rationale**: Client-side button disabling cannot protect against retries,
timeouts, or duplicate requests. Client prices and cart totals are untrusted.

**Alternatives considered**: Time-window matching and client-only locking were
rejected because they can merge legitimate orders or miss retries.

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

## Platform invocation risk

**Decision**: The MVP uses an administrator-triggered retry command as the
known-supported invocation path. Automatic retries may be added only after the
platform exposes a documented scheduler or background worker.

**Rationale**: The local SDK documentation does not define a cron or background
worker API; promising an undiscoverable scheduler would violate reproducibility
and reliability.

**Alternatives considered**: Silent best-effort notification without durable
state was rejected by FR-013.
