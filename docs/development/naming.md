# JavaScript Naming Rules

These rules apply before implementation starts. They prevent ambiguous names
from entering new code; they do not require a broad rename of existing code.

## Core rules

- Use `camelCase` for local variables, parameters, functions, methods, object
  properties, and JavaScript module bindings.
- Use `PascalCase` for classes, errors, domain types, and constructors.
- Use descriptive names that express the role or action:
  `sendNotificationDelivery`, `retryFailedNotificationDeliveries`,
  `NotificationDeliveryRecord`.
- Use verbs for operations and nouns for data:
  `createOrder`, `updateNotificationDelivery`, `order`.
- Avoid unexplained abbreviations, one-letter names outside very small scopes,
  and names that differ only by singular/plural or a small prefix.
- Do not use the same or nearly the same name for a database/domain record, a
  business operation, and a repository or adapter callback.
- Do not add aliases unless they preserve a documented external compatibility
  contract. Prefer one canonical name.

## External naming boundary

Keep `snake_case` when the name is part of an external contract:

- SQL table and column names;
- Telegram Bot API fields;
- endpoint request/response fields;
- persisted schema fields and migration identifiers.

Use a `camelCase` JavaScript binding when it improves local readability, for
example:

```js
import { notification_deliveries as notificationDeliveries } from '../schema.js';
```

Do not rename persisted fields or SQL tables as part of an ordinary naming
cleanup. Such a change requires a schema/migration review.

## Similar concepts must be separated

Names should make abstraction boundaries visible:

```text
NotificationDeliveryRecord       // persisted/domain record
sendNotificationDelivery         // one delivery attempt
dispatchNotificationDelivery     // repository/integration callback
retryFailedNotificationDeliveries // eligible records
```

Avoid using one generic name such as `deliverNotification` for all of these
roles.

## Pre-implementation checklist

Before introducing an identifier:

1. Search for existing names with the same stem and nearby aliases.
2. Decide whether the identifier is data, an operation, an error, or an
   adapter/repository method.
3. Confirm the name follows the casing rules and does not hide an external
   `snake_case` contract.
4. Use one canonical name unless backward compatibility explicitly requires an
   alias.

## References

- [MDN JavaScript Code Style Guide](https://developer.mozilla.org/en-US/docs/MDN/Writing_guidelines/Code_style_guide/JavaScript)
- [Google JavaScript Style Guide: Naming](https://google.github.io/styleguide/jsguide.html#naming)
- [ESLint `camelcase` rule](https://eslint.org/docs/latest/rules/camelcase)
