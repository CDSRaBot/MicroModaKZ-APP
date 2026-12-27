# Implementation Plan: Shopping Flow MVP

**Branch**: `001-shopping-flow` | **Date**: 2026-12-20 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `docs/specifications/001-shopping-flow/spec.md`

## Summary

The MVP provides a Telegram Mini App shopping flow for browsing published
products, maintaining a personal cart, creating an unpaid order, and notifying
configured Telegram administrators. Transport adapters remain thin while
validation, pricing snapshots, idempotency, status transitions, and
notification orchestration live in shared `tgcloud/lib/` modules. The database
schema is defined first in `tgcloud/schema.js`; future payments and
post-processors use explicit contracts without changing the customer order
shape.

## Technical Context

**Language/Version**: JavaScript ES modules on Telegram Serverless V8 runtime

**Primary Dependencies**: Telegram Serverless SDK (`sdk`, `sdk/db`),
`@tgcloud/cli`

**Storage**: Telegram Serverless SQLite database via `tgcloud/schema.js`

**Testing**: Node.js built-in unit and contract tests, local integration tests
with deterministic adapter doubles, syntax checks, focused `npx tgcloud run`
scenarios, and local static review; cloud runtime checks require serverless
login

**Target Platform**: Telegram Serverless handlers/endpoints and Telegram Mini App

**Project Type**: Serverless Telegram bot with Mini App API

**Performance Goals**: Post-MVP validation targets are that 95% of valid orders
produce exactly one retrievable order and 95% of successfully created orders
notify administrators within 60 seconds. MVP validation covers functional
correctness and does not claim statistical performance measurement.

**Constraints**: No filesystem or npm imports at runtime; all DB calls awaited;
no foreign keys; verified `ctx.initData`; KZT; `Asia/Almaty`; no online payment
or quantitative inventory in MVP

**Scale/Scope**: One catalog, personal carts, unpaid orders, configured
administrators, external image storage references, five primary user stories,
three supported UI languages

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

### Pre-Phase 0

- **Contract-First Modules**: PASS — public endpoint and module contracts are
  planned before implementation.
- **Strict SDD Gates**: PASS — approved specification and completed checklist
  precede this plan; tasks and implementation remain gated behind this plan.
- **Platform-Boundary Architecture**: PASS — handlers, endpoints, `lib/`, and
  `schema.js` retain their prescribed roles.
- **Layered Quality**: PASS — quickstart scenarios and focused runtime checks
  are part of the design.
- **Defense in Depth**: PASS — verified init data, administrator ID checks,
  input validation, idempotency, and redacted logs are explicit.
- **Schema-First Data Design**: PASS — data model precedes schema implementation;
  logical relationships will be enforced in application code.
- **Reproducible Releases**: PASS — plan includes separate code push and
  database migration validation.
- **Structured Logging**: PASS — correlation IDs and non-sensitive event
  fields are included in the order/notification contracts.

### Post-Phase 1

PASS. Design artifacts define the schema entities, state machine, endpoint
shapes, error behavior, validation scenarios, and deployment/migration gates.
No constitution violation requires a complexity exception.

## Project Structure

### Documentation

```text
docs/specifications/001-shopping-flow/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── procedure-flow.md
├── contracts/
│   ├── catalog.md
│   ├── cart.md
│   ├── order.md
│   ├── admin.md
│   ├── auth.md
│   ├── payment-provider.md
│   └── post-processor.md
└── tasks.md              # Created by /speckit-tasks
```

`procedure-flow.md` is the procedure and contract map for the feature. It
connects transport adapters, shared modules, persistence operations, failure
paths, and the invariants that implementation and validation must preserve.
`contracts/auth.md` defines the verified identity and authorization boundary
shared by customer endpoints and administrator handlers.

## Local testing boundary

Tests under `test/` are local-only and must not import the Telegram Serverless
SDK. Unit and contract tests cover pure validation, response/error shapes,
trust-boundary inputs, state transitions, pricing snapshots, and idempotency
semantics. Integration tests use deterministic in-memory repositories and
adapter doubles for the database, Telegram API, logging, and notifications.

These tests provide design and business-logic evidence without a Serverless
token. They do not replace runtime evidence for SDK database behavior,
database-enforced uniqueness under concurrency, platform-verified init data,
Bot API delivery, migrations, or webhook behavior.

### Source Code

```text
tgcloud/
├── schema.js
├── lib/
│   ├── validation.js
│   ├── catalog.js
│   ├── cart.js
│   ├── orders.js
│   ├── notifications.js
│   ├── localization.js
│   ├── auth.js
│   └── logging.js
├── endpoints/
│   ├── catalog.js
│   ├── cart.js
│   └── orders.js
└── handlers/
    ├── message.js
    └── callback_query.js
```

**Structure Decision**: Use the existing Telegram Serverless layout. Endpoints
are Mini App transport adapters, handlers are Telegram admin transport
adapters, shared business rules live in `tgcloud/lib/`, and all tables are
named exports from `tgcloud/schema.js`. No frontend source exists in this
repository yet, so this plan defines endpoint contracts without creating a UI.

## Complexity Tracking

No constitution violations. No complexity exception is required.
