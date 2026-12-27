# Catalog Contract

## `catalog`

**Transport**: Mini App endpoint `POST /api/catalog`  
**Input**:

```json
{
  "product_id": "optional-stable-id",
  "availability": "in_stock|all"
}
```

Without `product_id`, return published products. With it, require a 13-digit
EAN-13 value with a valid check digit and an allowed configured prefix, then
return one published product or a localized not-found error. Hidden products
are never disclosed. `availability: "in_stock"` returns published products whose
`availability_status` is `in_stock`; `all` is the default and is retained for
future availability states. In the MVP, the output `available` field is
derived from `is_published` and is not a separate stored field.

**Output**:

```json
{
  "products": [
    {
      "id": "string",
      "name": "string",
      "description": "string|null",
      "images": [
        {
          "url": "https://cdn.example/item.webp",
          "mime_type": "image/webp",
          "width": 1200,
          "height": 1200
        }
      ],
      "price_kzt": 0,
      "attributes": {},
      "availability": "in_stock",
      "available": true
    }
  ],
  "language": "kk|ru|en"
}
```

Each image contains exactly one of `url` or `storage_key`. URLs must be absolute
HTTPS URLs; storage keys must be non-empty relative keys without `..` path
segments. Supported MIME types are `image/jpeg`, `image/png`, and
`image/webp`. Width and height are integers from 1 through 10,000. Telegram
`file_id` is optional and must be non-empty when present.

Administrator catalog commands authenticate the sender Telegram ID against
active administrators before parsing or executing a catalog mutation.

## Errors and trust boundary

The endpoint derives the caller only from verified `ctx.initData.user.id`; input
identity fields (`customer_id`, `telegram_id`, and `user_id`, including camel-case
variants) are rejected. Invalid `product_id` values return `INVALID_PRODUCT_ID`.
A missing, unpublished, or unavailable product returns the localized
`PRODUCT_NOT_FOUND` error and never includes product data, so hidden products
cannot be distinguished from absent products by this endpoint.
