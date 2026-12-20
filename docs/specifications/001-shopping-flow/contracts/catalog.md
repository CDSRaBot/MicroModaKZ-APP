# Catalog Contract

## `catalog`

**Transport**: Mini App endpoint `POST /api/catalog`  
**Input**:

```json
{ "product_id": "optional-stable-id" }
```

Without `product_id`, return published products. With it, return one published
product or a localized not-found error. Hidden products are never disclosed.

**Output**:

```json
{
  "products": [
    {
      "id": "string",
      "name": "string",
      "description": "string|null",
      "images": [],
      "price_kzt": 0,
      "attributes": {},
      "available": true
    }
  ],
  "language": "kk|ru|en"
}
```

Administrator catalog commands authenticate the sender Telegram ID against
active administrators before parsing or executing a catalog mutation.
