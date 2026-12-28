import test from 'node:test';
import assert from 'node:assert/strict';

import { createCartService } from '../../tgcloud/lib/cart.js';
import { createCartEndpoint } from '../../tgcloud/endpoints/cart.js';

const context = { initData: { user: { id: 1001, language_code: 'en' } } };
const product = { id: '2000000000008', price_kzt: 1500, is_published: true };
const hidden = { id: '2000000000015', price_kzt: 2000, is_published: false };

function repository(initial = []) {
  const state = { customer: { id: 7, telegram_id: 1001 }, cart: { id: 9, customer_id: 7 }, items: initial.map((item, id) => ({ id, cart_id: 9, ...item })), products: [product, hidden] };
  return {
    state,
    async findCustomerByTelegramId(id) { return id === 1001 ? state.customer : null; },
    async findCartByCustomerId() { return state.cart; },
    async findCartItemsByCartId() { return state.items; },
    async findCartItem(cartId, productId) { return state.items.find((item) => item.cart_id === cartId && item.product_id === productId) ?? null; },
    async findProductById(id) { return state.products.find((item) => item.id === id) ?? null; },
    async createCart(row) { state.cart = { id: 9, ...row }; return state.cart; },
    async upsertCartItem(row) {
      const item = state.items.find((candidate) => candidate.product_id === row.product_id);
      if (item) item.quantity = row.quantity;
      else state.items.push({ id: state.items.length, ...row });
    },
    async deleteCartItem(cartId, productId) { state.items = state.items.filter((item) => !(item.cart_id === cartId && item.product_id === productId)); },
  };
}

test('cart service owns the customer cart and calculates current prices', async () => {
  const repo = repository([{ product_id: product.id, quantity: 2 }]);
  product.price_kzt = 1700;
  assert.deepEqual(await createCartService(repo).get(1001), {
    items: [{ product_id: product.id, quantity: 2, unit_price_kzt: 1700, line_total_kzt: 3400 }],
    total_kzt: 3400,
  });
});

test('cart endpoint supports mutations and rejects hidden additions and client identity', async () => {
  const repo = repository();
  const endpoint = createCartEndpoint({ repository: repo });
  assert.deepEqual(await endpoint({ operation: 'add', product_id: product.id, quantity: 2 }, context), {
    items: [{ product_id: product.id, quantity: 2, unit_price_kzt: 1700, line_total_kzt: 3400 }],
    total_kzt: 3400,
  });
  await assert.rejects(endpoint({ operation: 'add', product_id: hidden.id, quantity: 1 }, context), (error) => error.code === 'PRODUCT_HIDDEN');
  await assert.rejects(endpoint({ operation: 'get', telegram_id: 1 }, context), (error) => error.code === 'INVALID_INPUT');
  await assert.rejects(endpoint({ operation: 'add', product_id: product.id, quantity: 0, language: 'ru' }, context), (error) => {
    assert.equal(error.code, 'INVALID_QUANTITY');
    assert.equal(error.description, 'Проверьте введённые данные.');
    return true;
  });
});
