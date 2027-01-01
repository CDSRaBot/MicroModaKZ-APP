import test from 'node:test';
import assert from 'node:assert/strict';

import { changeCartQuantity } from '../../src/ui/cart-quantity.ts';

test('cart quantity controls adjust by one without allowing zero or unsafe quantities', () => {
  assert.equal(changeCartQuantity(1, -1), undefined);
  assert.equal(changeCartQuantity(1, 1), 2);
  assert.equal(changeCartQuantity(3, -1), 2);
  assert.equal(changeCartQuantity(Number.MAX_SAFE_INTEGER, 1), undefined);
});

test('cart quantity change rejects malformed quantities and deltas', () => {
  assert.equal(changeCartQuantity(0, 1), undefined);
  assert.equal(changeCartQuantity(Number.NaN, 1), undefined);
  assert.equal(changeCartQuantity(2, 0), undefined);
  assert.equal(changeCartQuantity(2, 2), undefined);
});
