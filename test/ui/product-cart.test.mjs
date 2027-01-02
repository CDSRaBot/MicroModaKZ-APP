import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addProductToCart,
  applyAddedCartChoice,
} from '../../src/state/product-cart.ts';

const product = {
  id: 'product-1',
  name: 'Dress',
  description: null,
  images: [],
  price_kzt: 100,
  attributes: {},
  availability: 'in_stock',
  available: true,
};

test('adding a product from its detail submits exactly one unit and adopts the API cart', async () => {
  const serverCart = {
    items: [{
      product_id: product.id,
      quantity: 1,
      unit_price_kzt: 100,
      line_total_kzt: 100,
    }],
    total_kzt: 100,
  };
  const calls = [];

  const result = await addProductToCart(product, 'ru', async (...args) => {
    calls.push(args);
    return serverCart;
  });

  assert.deepEqual(calls, [[product.id, 1, 'ru']]);
  assert.equal(result, serverCart);
});

test('continue browsing returns to catalog and clears the selected product', () => {
  const state = { view: 'detail', selected: product };

  applyAddedCartChoice(state, 'continue');

  assert.equal(state.view, 'catalog');
  assert.equal(state.selected, null);
});

test('open cart switches to the cart view after the add succeeds', () => {
  const state = { view: 'detail', selected: product };

  applyAddedCartChoice(state, 'cart');

  assert.equal(state.view, 'cart');
  assert.equal(state.selected, product);
});
