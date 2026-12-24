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
