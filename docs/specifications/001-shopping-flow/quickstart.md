# Quickstart Validation: Shopping Flow MVP

This guide validates the serverless modules after implementation. It does not
apply migrations or deploy code automatically.

## Prerequisites

1. Node.js, npm, and the project dependency from `package.json`.
2. A configured `tgcloud` login for runtime scenarios. Until the token is
   available, perform static checks and keep runtime checks pending.
3. A test Telegram user, at least two configured administrator IDs, and test
   products.

## Module boundary checklist

Before accepting a deployed module, verify:

- relative project imports use the `.js` extension;
- runtime imports come only from `sdk`/`sdk/db` or project modules under
  `tgcloud/`;
- no runtime module imports npm packages, accesses the filesystem, or reads
  local environment files;
- every database terminal operation is awaited;
- no foreign-key declaration is used; logical relationships are enforced by
  application code;
- endpoint functions receive `(input, ctx)` and derive identity from verified
  `ctx.initData`.

## Feature validation fixture outline

Use a deterministic fixture for local contract and integration tests:

- customer `telegram_id=1001` with `language=ru` and a consented phone;
- active administrators `telegram_id=2001` and `telegram_id=2002`;
- one published `in_stock` product with valid EAN-13 ID `2000000000008`;
- one hidden product with a distinct valid EAN-13 ID;
- an empty cart, a cart containing the published product, and a cart containing
  a previously visible product that is now hidden;
- a verified context fixture containing `ctx.initData.user.id=1001` and
  malformed/missing identity variants for negative tests.

## Local test checks

Local tests do not require a Telegram Serverless token, network access,
credentials, or a configured database:

```powershell
npm test
```

The local suite is divided into unit, contract, and integration tests. It uses
only deterministic fixtures and test doubles outside `tgcloud/`. Passing it is
evidence for business rules and module contracts, not for platform-specific
SDK or database behavior.

## Static checks

From the repository root:

```powershell
npm install
node --check tgcloud/schema.js
node --test test/schema.test.mjs
Get-ChildItem tgcloud\lib,tgcloud\endpoints,tgcloud\handlers -Filter *.js -Recurse |
  ForEach-Object { node --check $_.FullName }
git diff --check
```

Expected result: every deployed JavaScript module parses successfully and
there are no whitespace errors.

The local test suite and static checks are mandatory before opening a pull
request. Runtime-only checks remain pending until Serverless access is
available.

## Runtime scenarios

Use `npx tgcloud run` with the module names from the contracts. Example:

```powershell
npx tgcloud run endpoints/catalog '{}' --ctx '{ initData: { user: { id: 1001 } } }'
```

The `--ctx` fixture represents context already verified by the Telegram
Serverless platform; it is not a client-supplied identity and must not be used
as evidence that application code can trust an arbitrary `user.id`. Runtime
validation MUST also cover missing or malformed `ctx.initData.user` and verify
the platform's freshness/replay guarantees.

Verify:

1. Published products are returned; hidden products are absent.
2. A customer can create, update, and remove cart items; totals recalculate.
3. Empty carts, invalid phone numbers, missing delivery addresses, and hidden
   products produce localized endpoint errors without creating orders.
4. Valid pickup and delivery requests create one `created` order with item and
   price snapshots.
5. Repeating the same `submission_id` returns the same order and creates no
   second order; a new key is independent.
6. Notification records cover every active administrator and preserve orders
   when one delivery fails. This is a functional check; statistical
   measurement of the 95% target is deferred to a later load-validation stage.
7. Only `created -> confirmed -> completed`, `created -> cancelled`, and
   `confirmed -> cancelled` succeed.
8. Non-administrators cannot read or mutate catalog-management or order-status
   data.

The MVP does not measure the under-3-minute customer-flow target or the
under-2-minute administrator-flow target. Both timing targets, together with
the 95% order and notification targets, require a separate post-MVP load and
usability validation stage.

## Migration and deployment gate

After schema review and approval:

```powershell
npx tgcloud status
npx tgcloud push
npx tgcloud migrate
npx tgcloud webhook
```

`push` and `migrate` are separate controlled operations. Do not run the
migration until the schema diff and rollback/recovery approach are reviewed.
