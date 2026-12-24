# Authentication and Authorization Contract

## Platform identity boundary

Telegram Serverless supplies `ctx.initData` after verifying the Mini App init
data. Application modules MUST use `ctx.initData.user.id` only from that
platform-verified context.

Application code MUST:

- reject a missing or malformed `ctx.initData.user.id`;
- never accept a client-supplied customer or administrator Telegram ID as an
  identity substitute;
- normalize the verified ID before customer lookup or administrator checks;
- treat platform freshness and replay enforcement as runtime guarantees to be
  verified during deployment validation;
- avoid logging raw init data or authentication material.

The local `tgcloud run --ctx` fixture represents already-verified platform
context. It is not a replacement for production platform verification.

## Customer resolution

Customer-facing endpoints derive the customer from the verified context and
must not accept `customer_id` as an authorization input. A missing identity
fails before protected reads or writes.

## Administrator authorization

Administrative handlers resolve the verified sender Telegram ID and require a
matching `Administrator.telegram_id` with `is_active = true`. Authorization
fails before protected catalog, order, or notification operations.

## Failure and logging behavior

Authentication and authorization failures use the stable localized refusal
behavior defined by the consuming contract. Errors do not disclose whether
another Telegram account or administrator exists. Structured logs may include a
correlation ID and redacted actor category, but never raw init data, tokens, or
unnecessary personal data.
