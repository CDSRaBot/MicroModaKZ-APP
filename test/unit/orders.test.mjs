import test from 'node:test';
import assert from 'node:assert/strict';

import { createOrderService } from '../../tgcloud/lib/orders.js';
import { createOrderEndpoint } from '../../tgcloud/endpoints/orders.js';

const context = { initData: { user: { id: 1001, language_code: 'en' } } };
const input = (type = 'pickup') => ({
  submission_id: 'submission-1',
  phone: '87001234567',
  phone_consent: { confirmed: true, source: 'explicit' },
  fulfilment: { type, address: type === 'delivery' ? 'Abay 1' : undefined },
  language: 'en',
});

function repository({ items = [{ product_id: '2000000000008', quantity: 2 }], published = true, price = 1500 } = {}) {
  const state = {
    customer: { id: 7, telegram_id: 1001 },
    cart: { id: 9, customer_id: 7 },
    items,
    products: [{ id: '2000000000008', name: 'Shirt', attributes: { size: 'M' }, price_kzt: price, is_published: published }],
    orders: [],
    notifications: [],
  };
  return {
    state,
    async findCustomerByTelegramId(id) { return id === 1001 ? state.customer : null; },
    async updateCustomer(id, values) { Object.assign(state.customer, values); },
    async findCartByCustomerId() { return state.cart; },
    async findCartItemsByCartId() { return state.items; },
    async findProductById(id) { return state.products.find((product) => product.id === id) ?? null; },
    async insertOrder(row) {
      const duplicate = state.orders.find((order) => order.customer_id === row.customer_id && order.submission_id === row.submission_id);
      if (duplicate) { const error = new Error('conflict'); error.code = 'CONFLICT'; throw error; }
      const order = { ...row };
      state.orders.push(order);
      return order;
    },
    async findOrderByCustomerSubmission(customerId, submissionId) {
      return state.orders.find((order) => order.customer_id === customerId && order.submission_id === submissionId) ?? null;
    },
    async findActiveAdministrators() { return [{ telegram_id: 9001 }, { telegram_id: 9002 }]; },
    async findNotificationByOrderAdmin(orderId, administratorTelegramId) {
      return state.notifications.find((row) => row.order_id === orderId && row.administrator_telegram_id === administratorTelegramId) ?? null;
    },
    async insertNotification(row) { state.notifications.push(row); },
  };
}

test('creates pickup and delivery snapshots and durable notifications', async () => {
  for (const type of ['pickup', 'delivery']) {
    const repo = repository();
    const order = await createOrderService(repo, { idFactory: () => `ord-${type}` }).create(1001, input(type));
    assert.equal(order.fulfilment.type, type);
    assert.equal(order.total_kzt, 3000);
    assert.equal(repo.state.notifications.length, 2);
    assert.equal(repo.state.orders.length, 1);
  }
});

test('snapshots the current product price instead of a stale cart price', async () => {
  const repo = repository({ price: 2100 });
  const order = await createOrderService(repo, { idFactory: () => 'ord-price' }).create(1001, input());
  assert.equal(order.items[0].unit_price_kzt, 2100);
  assert.equal(order.total_kzt, 4200);
});

test('rejects empty, hidden, invalid phone, and missing delivery address', async () => {
  await assert.rejects(createOrderService(repository({ items: [] })).create(1001, input()), { code: 'EMPTY_CART' });
  await assert.rejects(createOrderService(repository({ published: false })).create(1001, input()), { code: 'PRODUCT_HIDDEN' });
  await assert.rejects(createOrderService(repository()).create(1001, { ...input(), phone: '123' }), { code: 'INVALID_PHONE' });
  await assert.rejects(createOrderService(repository()).create(1001, {
    ...input('delivery'),
    fulfilment: { type: 'delivery' },
  }), { code: 'INVALID_DELIVERY_ADDRESS' });
  await assert.rejects(createOrderService(repository()).create(1001, {
    ...input(),
    phone_consent: { confirmed: true, source: 'telegram_contact' },
  }), { code: 'INVALID_PHONE_CONSENT' });
});

test('rejects unsafe line totals instead of writing imprecise money', async () => {
  const repo = repository({ price: Number.MAX_SAFE_INTEGER });
  repo.state.items[0].quantity = 2;
  await assert.rejects(createOrderService(repo).create(1001, input()), { code: 'INVALID_INPUT' });
});

test('replays only an explicit uniqueness conflict and does not duplicate notifications', async () => {
  const repo = repository();
  const service = createOrderService(repo, { idFactory: () => 'ord-fixed' });
  const first = await service.create(1001, input());
  const second = await service.create(1001, input());
  assert.equal(second.order_id, first.order_id);
  assert.equal(repo.state.orders.length, 1);
  assert.equal(repo.state.notifications.length, 2);
});

test('endpoint rejects client identity and returns localized stable errors', async () => {
  const endpoint = createOrderEndpoint({ repository: repository() });
  await assert.rejects(endpoint({ ...input(), telegram_id: 2 }, context), (error) => {
    assert.equal(error.code, 'INVALID_INPUT');
    assert.equal(error.description, 'Please check the submitted data.');
    return true;
  });
});
