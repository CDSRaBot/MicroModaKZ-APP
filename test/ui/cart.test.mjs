import test from 'node:test';
import assert from 'node:assert/strict';

import {
  canSubmitCart,
  createCartMutationState,
  getCartDisplayState,
  isCartItemAvailable,
  runCartMutation,
} from '../../src/state/cart.ts';
import { changeCartQuantity } from '../../src/ui/cart-quantity.ts';

const availableProduct = {
  id: 'product-1',
  name: 'Dress',
  description: null,
  images: [],
  price_kzt: 100,
  attributes: {},
  availability: 'in_stock',
  available: true,
};

const availableCart = {
  items: [{
    product_id: 'product-1',
    quantity: 2,
    unit_price_kzt: 100,
    line_total_kzt: 200,
  }],
  total_kzt: 200,
};

test('cart reports empty and populated views from its current server response', () => {
  assert.equal(getCartDisplayState({ items: [], total_kzt: 0 }), 'empty');
  assert.equal(getCartDisplayState(availableCart), 'populated');
});

test('cart submit eligibility rejects empty, hidden, and missing catalog items', () => {
  assert.equal(canSubmitCart({ items: [], total_kzt: 0 }, [availableProduct]), false);
  assert.equal(canSubmitCart(availableCart, [{ ...availableProduct, available: false }]), false);
  assert.equal(canSubmitCart(availableCart, []), false);
  assert.equal(canSubmitCart(availableCart, [availableProduct]), true);
  assert.equal(isCartItemAvailable('product-1', [availableProduct]), true);
  assert.equal(isCartItemAvailable('hidden-product', [availableProduct]), false);
});

test('successful cart mutation adopts the returned cart and server total', async () => {
  const state = createCartMutationState(availableCart);
  const updatedCart = {
    items: [{ ...availableCart.items[0], quantity: 3, line_total_kzt: 300 }],
    total_kzt: 347,
  };

  const succeeded = await runCartMutation(state, async () => updatedCart, 'Cart update failed');

  assert.equal(succeeded, true);
  assert.equal(state.cart, updatedCart);
  assert.equal(state.cart.total_kzt, 347);
  assert.equal(state.cartMutationPending, false);
  assert.equal(state.cartMutationError, null);
});

test('pending cart mutation blocks duplicate actions and leaves confirmed cart visible', async () => {
  const state = createCartMutationState(availableCart);
  let resolveMutation;
  let mutationCalls = 0;
  const mutation = () => {
    mutationCalls += 1;
    return new Promise((resolve) => {
      resolveMutation = resolve;
    });
  };

  const firstMutation = runCartMutation(state, mutation, 'Cart update failed');
  assert.equal(state.cartMutationPending, true);
  assert.equal(state.cart, availableCart);
  assert.equal(await runCartMutation(state, mutation, 'Cart update failed'), false);
  assert.equal(mutationCalls, 1);

  const updatedCart = { items: [], total_kzt: 0 };
  resolveMutation(updatedCart);
  assert.equal(await firstMutation, true);
  assert.equal(state.cart, updatedCart);
  assert.equal(state.cartMutationPending, false);
});

test('failed cart mutation preserves confirmed state and exposes a recovery error', async () => {
  const state = createCartMutationState(availableCart);

  const succeeded = await runCartMutation(
    state,
    async () => {
      throw new Error('private backend detail');
    },
    'Cart update failed',
  );

  assert.equal(succeeded, false);
  assert.equal(state.cart, availableCart);
  assert.equal(state.cartMutationPending, false);
  assert.equal(state.cartMutationError, 'Cart update failed');
  assert.equal(state.cartMutationError.includes('private backend detail'), false);
});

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
