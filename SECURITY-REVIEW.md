# Security Review: Shopping Flow MVP

**Review date:** 2026-12-24  
**Scope:** approved planning artifacts, contracts, data model, task Issues,
and Telegram Serverless runtime/deployment assumptions  
**Status:** Findings remediated in planning artifacts; implementation and
runtime validation remain pending

## Summary

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟠 HIGH | [tasks.md](docs/specifications/001-shopping-flow/tasks.md) | 75-80 | Telegram Mini App identity verification requirements were not explicit enough; a bare `ctx.initData.user.id` fixture could encourage trusting caller-provided identity. | 8/10 |
| 2 | 🟡 MEDIUM | [research.md](docs/specifications/001-shopping-flow/research.md) | 30-43 | Lookup-before-insert idempotency was vulnerable to concurrent duplicate submissions without an explicit database-enforced composite uniqueness constraint. | 8/10 |

## Finding 1 — Telegram identity trust boundary

### Risk

If application code trusts a caller-controlled or stale identity object, an
attacker could access another customer's cart or create an order under another
Telegram identity.

### Remediation

- Added [contracts/auth.md](docs/specifications/001-shopping-flow/contracts/auth.md).
- Clarified that Telegram Serverless supplies platform-verified `ctx.initData`.
- Required rejection of missing or malformed identity.
- Prohibited client-supplied customer/admin IDs as identity substitutes.
- Assigned freshness and replay verification to the platform runtime and added
  it to runtime validation.
- Updated T008 and the quickstart fixture explanation.

### Status

**Remediated at planning level.** Runtime verification remains pending until a
Telegram Serverless token and deployed runtime are available.

## Finding 2 — Concurrent duplicate order submissions

### Risk

Two concurrent requests using the same `(customer_id, submission_id)` could
both pass a lookup-before-insert check and create duplicate orders and
notifications.

### Remediation

- Made `(customer_id, submission_id)` a database-enforced unique constraint in
  [data-model.md](docs/specifications/001-shopping-flow/data-model.md).
- Updated T004 to require the unique index.
- Updated T009 to verify SDK/index support and conflict behavior.
- Updated T023 to treat uniqueness conflicts as idempotent replays.
- Updated [research.md](docs/specifications/001-shopping-flow/research.md) to
  document the race and the constraint-based solution.

### Status

**Remediated at planning level.** Schema support and concurrent runtime
behavior must be verified during implementation and migration validation.

## Existing controls confirmed

- Active administrator checks before protected operations.
- Hidden product filtering.
- Product image URL/storage-key validation.
- Price and publication revalidation before order snapshot creation.
- Explicit order status state machine.
- Redacted structured logging.
- Separate payment and post-processing extension contracts.
- No secrets in synchronized project files.

## Review limitations

No deployed runtime, Telegram Serverless token, configured webhook, cloud
permissions, database migration, or external object-storage configuration was
available. Those controls require follow-up runtime validation and are not
treated as proven by this document.

---

## Application access and order-abuse review

**Review date:** 2026-12-31
**Scope:** endpoint authentication boundary, order/cart data flow, quantity
constraints, and administrator notification fan-out
**Status:** code review completed; runtime behavior remains unverified

### Summary

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟡 MEDIUM | [tgcloud/lib/orders.js](tgcloud/lib/orders.js) | 207-219 | No inventory limit or reservation; an authenticated user can order arbitrarily large quantities of published products. | 9/10 |
| 2 | 🟡 MEDIUM | [tgcloud/lib/orders.js](tgcloud/lib/orders.js) | 296-320 | No per-user order rate limit or cooldown; repeated unique submissions cause a new order and administrator notification fan-out each time. | 9/10 |

### Confirmed protections

- The Telegram Serverless platform documentation says endpoint calls without
  valid Mini App `initData` are rejected with HTTP 401 before application code
  runs. The application derives customer identity from this verified context;
  it does not trust a customer ID supplied in the order request.
- The order is built from the caller's server-side customer-owned cart. Product
  publication and prices are reread server-side and stored as an immutable
  order snapshot; client-submitted prices or item snapshots are not accepted as
  the order source of truth.
- Administrative commands verify the sender against active administrator
  records before protected reads or writes.
- A database uniqueness constraint on `(customer_id, submission_id)` prevents
  replaying the same submission key as multiple orders.

These are application/code and documented platform controls, not evidence from
a live deployment. The local `tgcloud run --ctx` path uses a test context and
does not prove platform signature validation, freshness checks, or request
throttling.

### Finding 1 — No inventory or quantity ceiling

The order snapshot rejects invalid or unsafe integer arithmetic, and products
must be published, but neither the product model nor order path checks stock
quantity or applies a maximum order quantity. A Telegram-authenticated user can
submit a very large quantity for a valid published product. This can create
operationally false orders and can consume scarce stock if inventory is tracked
outside this application.

**Recommended mitigation:** If the store needs stock guarantees, add an
inventory/stock source of truth and atomic reservation/decrement during order
creation. If stock remains intentionally unlimited, define configurable
per-item and per-order quantity caps and reject requests above them.

### Finding 2 — No order submission throttling

Idempotency only deduplicates the same customer/submission key. A caller can
send many distinct valid keys; each successful order is persisted and
immediately fans out notifications to every active administrator. The reviewed
code does not implement a per-user cooldown, rolling order limit, or
notification aggregation.

**Recommended mitigation:** Add server-side per-Telegram-user submission
limits/cooldowns and a configurable order-frequency policy. Consider aggregating
or digesting repeated administrator notifications and adding operational
monitoring for unusual order bursts. Do not rely on client-side controls.

### Platform boundary and limitations

Telegram Serverless documentation for Mini App endpoints states that
`ctx.initData` is platform-verified and that invalid or missing init data is
rejected before the endpoint handler executes. This supports protection from
unauthenticated direct calls when deployed on that platform. It does not mean
that a valid Telegram user is trusted to submit a genuine purchase, nor does it
provide application-level order abuse prevention. The reviewed documentation
does not establish an endpoint rate-limit guarantee.

No live Serverless token, deployment, database, webhook, or Bot API credentials
were available. Platform authentication behavior, runtime rate limiting, and
deployed endpoint exposure still require verification through the approved
runtime validation gate.
