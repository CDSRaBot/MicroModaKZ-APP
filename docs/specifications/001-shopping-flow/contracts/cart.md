# Cart Contract

## `cart`

**Transport**: Mini App endpoint `POST /api/cart`  
**Input**:

```json
{
  "operation": "get|add|update|remove",
  "product_id": "string",
  "quantity": 1
}
```

`product_id` is required for `add`, `update`, and `remove`; `quantity` is
required and positive for `add` and `update`. The endpoint derives the customer
from verified `ctx.initData.user.id`.

**Output**:

```json
{
  "items": [
    { "product_id": "string", "quantity": 1, "unit_price_kzt": 0, "line_total_kzt": 0 }
  ],
  "total_kzt": 0
}
```

Hidden products cannot be newly added. Existing hidden items remain visible to
the owner for correction but cannot be submitted as an order.

The endpoint always derives ownership from `ctx.initData.user.id`; client
identity fields are rejected. `unit_price_kzt` and `total_kzt` are calculated
from the current product rows on every response. Endpoint errors use stable
`code`, localized `description`, and optional `parameters.field` values.

Cart creation is idempotent under the unique customer/cart key. `add` must
atomically add to the persisted quantity (rather than read then write), reject
increments that exceed the safe-integer range, and preserve concurrent adds.
`update` and `remove` each use a single database mutation without a prior
read-modify-write sequence.
