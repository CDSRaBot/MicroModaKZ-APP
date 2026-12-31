import test from 'node:test';
import assert from 'node:assert/strict';

import { createOrderService, transitionOrderStatus } from '../../tgcloud/lib/orders.js';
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
    customer: { id: 7, telegram_id: 1001, phone: '+77009998877', phone_consent_source: 'explicit', language: 'ru' },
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

test('dispatches each newly created notification without resending existing records', async () => {
  const repo = repository();
  const deliveries = [];
  repo.deliverNotification = async (payload) => deliveries.push(payload);
  await createOrderService(repo, { idFactory: () => 'ord-dispatch' }).create(1001, input());
  assert.equal(deliveries.length, 2);
  assert.deepEqual(deliveries.map(({ notification }) => notification.administrator_telegram_id), [9001, 9002]);
  await createOrderService(repo, { idFactory: () => 'ord-different' }).create(1001, {
    ...input(),
    submission_id: 'submission-2',
  });
  assert.equal(deliveries.length, 4);
  await createOrderService(repo, { idFactory: () => 'ord-dispatch' }).create(1001, input());
  assert.equal(deliveries.length, 4);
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

test('does not mutate customer details when order validation fails', async () => {
  for (const repo of [
    repository({ items: [] }),
    repository({ published: false }),
    repository({ price: Number.MAX_SAFE_INTEGER }),
  ]) {
    if (repo.state.items.length) repo.state.items[0].quantity = 2;
    const before = { ...repo.state.customer };
    await assert.rejects(createOrderService(repo).create(1001, input()), /./);
    assert.deepEqual(repo.state.customer, before);
  }
  const repo = repository();
  const before = { ...repo.state.customer };
  await assert.rejects(createOrderService(repo).create(1001, {
    ...input('delivery'),
    fulfilment: { type: 'delivery' },
  }), { code: 'INVALID_DELIVERY_ADDRESS' });
  assert.deepEqual(repo.state.customer, before);
});

test('uses shared submission ID boundaries and preserves order error fields', async () => {
  const valid = repository();
  const order = await createOrderService(valid, { idFactory: () => 'ord-boundary' }).create(1001, {
    ...input(),
    submission_id: 'a'.repeat(200),
  });
  assert.equal(order.submission_id, 'a'.repeat(200));

  const invalid = repository();
  await assert.rejects(createOrderService(invalid).create(1001, {
    ...input(),
    submission_id: 'a'.repeat(201),
  }), (error) => {
    assert.equal(error.code, 'INVALID_SUBMISSION');
    assert.equal(error.field, 'submission_id');
    return true;
  });
  assert.equal(invalid.state.customer.phone, '+77009998877');
});

test('rejects unsafe line totals instead of writing imprecise money', async () => {
  const repo = repository({ price: Number.MAX_SAFE_INTEGER });
  repo.state.items[0].quantity = 2;
  await assert.rejects(createOrderService(repo).create(1001, input()), { code: 'INVALID_INPUT' });
});

test('replays an existing submission without depending on the current cart', async () => {
  const repo = repository();
  const service = createOrderService(repo, { idFactory: () => 'ord-fixed' });
  const first = await service.create(1001, input());
  repo.state.items = [];
  repo.state.products[0].is_published = false;
  const second = await service.create(1001, { ...input(), phone: '87009998877', language: 'kk' });
  assert.equal(second.order_id, first.order_id);
  assert.deepEqual(second.items, first.items);
  assert.equal(second.total_kzt, first.total_kzt);
  assert.equal(repo.state.orders.length, 1);
  assert.equal(repo.state.notifications.length, 2);
  assert.equal(repo.state.customer.phone, '+77001234567');
  assert.equal(repo.state.customer.language, 'en');
});

test('a concurrent submission conflict returns the winning order without side effects', async () => {
  const repo = repository();
  let profileWrites = 0;
  let notificationWrites = 0;
  let deliveries = 0;
  repo.updateCustomer = async () => { profileWrites += 1; };
  repo.insertNotification = async () => { notificationWrites += 1; };
  repo.deliverNotification = async () => { deliveries += 1; };
  repo.insertOrder = async (row) => {
    const winner = {
      ...row,
      order_id: 'ord-winner',
      phone: '+77001112233',
      fulfilment_type: 'delivery',
      delivery_address: 'Winner address',
      items_snapshot: [{ product_id: '2000000000008', name: 'Winner item', quantity: 1, unit_price_kzt: 900, line_total_kzt: 900 }],
      total_kzt: 900,
    };
    repo.state.orders.push(winner);
    const error = new Error('unique constraint conflict');
    error.code = 'CONFLICT';
    throw error;
  };

  const result = await createOrderService(repo, { idFactory: () => 'ord-loser' }).create(1001, input());

  assert.equal(result.order_id, 'ord-winner');
  assert.equal(result.total_kzt, 900);
  assert.equal(result.fulfilment.type, 'delivery');
  assert.equal(result.fulfilment.address, 'Winner address');
  assert.equal(repo.state.orders.length, 1);
  assert.equal(profileWrites, 0);
  assert.equal(notificationWrites, 0);
  assert.equal(deliveries, 0);
});

test('idempotent replay succeeds after profile persistence fails without repeating profile writes', async () => {
  const repo = repository();
  let attempts = 0;
  repo.updateCustomer = async () => {
    attempts += 1;
    throw new Error('profile write unavailable');
  };
  const service = createOrderService(repo, { idFactory: () => 'ord-profile-retry' });
  await assert.rejects(service.create(1001, input()), /profile write unavailable/);
  const replay = await service.create(1001, input());
  assert.equal(replay.order_id, 'ord-profile-retry');
  assert.equal(repo.state.customer.phone, '+77009998877');
  assert.equal(attempts, 1);
});

test('transitions orders and records status history', async () => {
  const repo = repository();
  repo.state.orders.push({ order_id: 'ord-status', status: 'created' });
  repo.state.history = [];
  repo.findOrderById = async (orderId) => repo.state.orders.find((order) => order.order_id === orderId) ?? null;
  repo.updateOrderStatus = async (orderId, status, updatedAt, expectedStatus) => {
    const order = repo.state.orders.find((candidate) => candidate.order_id === orderId);
    if (order.status !== expectedStatus) return null;
    order.status = status;
    return order;
  };
  repo.insertOrderStatusHistory = async (row) => {
    repo.state.history.push(row);
    return row;
  };

  const result = await transitionOrderStatus(repo, 9001, {
    order_id: 'ord-status',
    target_status: 'confirmed',
    reason: 'Payment verified',
  });
  assert.deepEqual(result, {
    ok: true,
    command: 'order.status',
    order_id: 'ord-status',
    status: 'confirmed',
    history_recorded: true,
  });
  assert.equal(repo.state.orders[0].status, 'confirmed');
  assert.deepEqual(repo.state.history[0], {
    order_id: 'ord-status',
    previous_status: 'created',
    next_status: 'confirmed',
    actor_telegram_id: 9001,
    reason: 'Payment verified',
    created_at: repo.state.history[0].created_at,
  });
});

test('compare-and-set allows only one concurrent transition from the same status', async () => {
  const repo = repository();
  repo.state.orders.push({ order_id: 'ord-concurrent', status: 'created' });
  repo.state.history = [];
  let readCount = 0;
  let releaseReads;
  const readsComplete = new Promise((resolve) => { releaseReads = resolve; });
  repo.findOrderById = async (orderId) => {
    const storedOrder = repo.state.orders.find((order) => order.order_id === orderId);
    const snapshot = storedOrder ? { ...storedOrder } : null;
    readCount += 1;
    if (readCount === 2) releaseReads();
    await readsComplete;
    return snapshot;
  };
  repo.updateOrderStatus = async (orderId, status, updatedAt, expectedStatus) => {
    const order = repo.state.orders.find((candidate) => candidate.order_id === orderId);
    if (order.status !== expectedStatus) return null;
    order.status = status;
    return order;
  };
  repo.insertOrderStatusHistory = async (row) => {
    repo.state.history.push(row);
    return row;
  };

  const outcomes = await Promise.allSettled([
    transitionOrderStatus(repo, 9001, { order_id: 'ord-concurrent', target_status: 'confirmed' }),
    transitionOrderStatus(repo, 9002, { order_id: 'ord-concurrent', target_status: 'cancelled' }),
  ]);
  assert.equal(outcomes.filter((outcome) => outcome.status === 'fulfilled').length, 1);
  assert.equal(outcomes.filter((outcome) => outcome.status === 'rejected'
    && outcome.reason.code === 'ORDER_STATUS_CONFLICT').length, 1);
  assert.equal(repo.state.history.length, 1);
  assert.equal(repo.state.history[0].next_status, repo.state.orders[0].status);
});

test('rejects invalid and terminal transitions without writes', async () => {
  const repo = repository();
  repo.state.orders.push({ order_id: 'ord-terminal', status: 'completed' });
  let writes = 0;
  repo.findOrderById = async (orderId) => repo.state.orders.find((order) => order.order_id === orderId) ?? null;
  repo.updateOrderStatus = async () => { writes += 1; };
  repo.insertOrderStatusHistory = async () => { writes += 1; };

  await assert.rejects(
    transitionOrderStatus(repo, 9001, { order_id: 'ord-terminal', target_status: 'cancelled' }),
    { code: 'INVALID_STATUS_TRANSITION' },
  );
  await assert.rejects(
    transitionOrderStatus(repo, 9001, { order_id: 'ord-terminal', target_status: 'unknown' }),
    { code: 'INVALID_STATUS' },
  );
  assert.equal(writes, 0);
});

test('compensates order status when history persistence fails', async () => {
  const repo = repository();
  repo.state.orders.push({ order_id: 'ord-recovery', status: 'created' });
  repo.state.history = [];
  repo.findOrderById = async (orderId) => repo.state.orders.find((order) => order.order_id === orderId) ?? null;
  repo.updateOrderStatus = async (orderId, status, updatedAt, expectedStatus) => {
    const order = repo.state.orders.find((candidate) => candidate.order_id === orderId);
    if (order.status !== expectedStatus) return null;
    order.status = status;
    return order;
  };
  repo.insertOrderStatusHistory = async () => { throw new Error('history unavailable'); };

  await assert.rejects(
    transitionOrderStatus(repo, 9001, { order_id: 'ord-recovery', target_status: 'confirmed' }),
    { code: 'STATUS_PERSISTENCE_FAILED' },
  );
  assert.equal(repo.state.orders[0].status, 'created');
});

test('reports status persistence failure when compensation also fails', async () => {
  const repo = repository();
  repo.state.orders.push({ order_id: 'ord-unrecoverable', status: 'created' });
  repo.findOrderById = async (orderId) => repo.state.orders.find((order) => order.order_id === orderId) ?? null;
  let updateAttempts = 0;
  repo.updateOrderStatus = async (orderId, status, updatedAt, expectedStatus) => {
    updateAttempts += 1;
    if (updateAttempts === 2) throw new Error('compensation unavailable');
    const order = repo.state.orders.find((candidate) => candidate.order_id === orderId);
    if (order.status !== expectedStatus) return null;
    order.status = status;
    return order;
  };
  repo.insertOrderStatusHistory = async () => { throw new Error('history unavailable'); };
  const logs = [];

  await assert.rejects(
    transitionOrderStatus(repo, 9001, { order_id: 'ord-unrecoverable', target_status: 'confirmed' }, {
      logger: { error(event, fields) { logs.push({ event, fields }); } },
    }),
    { code: 'STATUS_PERSISTENCE_FAILED' },
  );
  assert.equal(logs[0].event, 'order_status_recovery_failed');
});

test('endpoint rejects client identity and returns localized stable errors', async () => {
  const endpoint = createOrderEndpoint({ repository: repository() });
  await assert.rejects(endpoint({ ...input(), telegram_id: 2 }, context), (error) => {
    assert.equal(error.code, 'INVALID_INPUT');
    assert.equal(error.description, 'Please check the submitted data.');
    return true;
  });
});
