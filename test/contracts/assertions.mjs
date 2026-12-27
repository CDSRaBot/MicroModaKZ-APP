import assert from 'node:assert/strict';

export function assertVerifiedContext(context) {
  assert.equal(typeof context?.initData?.user?.id, 'number');
  assert.ok(Number.isSafeInteger(context.initData.user.id));
  assert.ok(context.initData.user.id > 0);
}

export function assertNoClientIdentity(input) {
  assert.equal(Object.hasOwn(input, 'customer_id'), false);
  assert.equal(Object.hasOwn(input, 'telegram_id'), false);
  assert.equal(Object.hasOwn(input, 'user_id'), false);
}

export function assertCatalogOutput(output) {
  assert.ok(Array.isArray(output.products));
  assert.ok(['kk', 'ru', 'en'].includes(output.language));

  for (const product of output.products) {
    assert.equal(typeof product.id, 'string');
    assert.equal(typeof product.name, 'string');
    assert.equal(typeof product.price_kzt, 'number');
    assert.equal(typeof product.attributes, 'object');
    assert.ok(['in_stock', 'all'].includes(product.availability));
    assert.equal(typeof product.available, 'boolean');
  }
}

export function assertCartOutput(output) {
  assert.ok(Array.isArray(output.items));
  assert.equal(typeof output.total_kzt, 'number');

  for (const item of output.items) {
    assert.equal(typeof item.product_id, 'string');
    assert.ok(Number.isInteger(item.quantity));
    assert.ok(item.quantity > 0);
    assert.equal(typeof item.unit_price_kzt, 'number');
    assert.equal(typeof item.line_total_kzt, 'number');
  }
}

export function assertOrderSuccess(output) {
  assert.equal(typeof output.order_id, 'string');
  assert.ok(output.order_id.length > 0);
  assert.equal(output.status, 'created');
  assert.ok(Array.isArray(output.items));
  assert.ok(Number.isInteger(output.total_kzt));
  assert.ok(['pickup', 'delivery'].includes(output.fulfilment.type));
  assert.equal(typeof output.submission_id, 'string');
}

export function assertStableEndpointError(error) {
  assert.equal(typeof error.code, 'string');
  assert.ok(error.code.length > 0);
  assert.equal(typeof error.description, 'string');
  assert.ok(error.description.length > 0);
}
