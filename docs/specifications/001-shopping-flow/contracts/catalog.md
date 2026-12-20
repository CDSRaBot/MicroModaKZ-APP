# Catalog Contract

## `catalog`

**Transport**: Mini App endpoint `POST /api/catalog`  
**Input**:

```json
{ "product_id": "optional-stable-id" }
```

Without `product_id`, return published products. With it, require a 13-digit
EAN-13 value with a valid check digit and an allowed configured prefix, then
return one published product or a localized not-found error. Hidden products
are never disclosed.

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
