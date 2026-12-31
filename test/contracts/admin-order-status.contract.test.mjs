import test from 'node:test';
import assert from 'node:assert/strict';

import { requireActiveHandlerAdministrator } from '../../tgcloud/lib/auth.js';
import { transitionOrderStatus } from '../../tgcloud/lib/orders.js';

function fixture() {
  const state = {
    administrators: [
      { telegram_id: 2001, is_active: true },
      { telegram_id: 2002, is_active: false },
    ],
    orders: [
      { order_id: 'ord-created', status: 'created' },
      { order_id: 'ord-confirmed', status: 'confirmed' },
      { order_id: 'ord-completed', status: 'completed' },
    ],
    history: [],
    writes: 0,
  };
  return {
    state,
    administratorRepository: {
      async findAdministratorByTelegramId(id) {
        return state.administrators.find((administrator) => administrator.telegram_id === id) ?? null;
      },
    },
    orderRepository: {
      async findOrderById(orderId) {
        return state.orders.find((order) => order.order_id === orderId) ?? null;
      },
      async updateOrderStatus(orderId, status, updatedAt, expectedStatus) {
        state.writes += 1;
        const order = state.orders.find((candidate) => candidate.order_id === orderId);
        if (order.status !== expectedStatus) return null;
        order.status = status;
        return order;
      },
      async insertOrderStatusHistory(row) {
        state.writes += 1;
        state.history.push(row);
        return row;
      },
    },
  };
}

function message(id) {
  return { from: { id }, text: '/order status ord-created confirmed' };
}

test('active administrator can execute valid transitions and history records actor', async () => {
  const { state, administratorRepository, orderRepository } = fixture();
  const sender = message(2001);
  const authorization = await requireActiveHandlerAdministrator(
    sender,
    { update: { message: sender } },
    administratorRepository,
  );
  const result = await transitionOrderStatus(orderRepository, authorization.actor_telegram_id, {
    order_id: 'ord-created',
    target_status: 'confirmed',
    reason: 'Reviewed by operator',
  });

  assert.equal(result.status, 'confirmed');
  assert.equal(state.orders[0].status, 'confirmed');
  assert.deepEqual(state.history[0], {
    order_id: 'ord-created',
    previous_status: 'created',
    next_status: 'confirmed',
    actor_telegram_id: 2001,
    reason: 'Reviewed by operator',
    created_at: state.history[0].created_at,
  });
});

test('inactive administrator is refused before any protected order write', async () => {
  const { state, administratorRepository, orderRepository } = fixture();
  const sender = message(2002);
  await assert.rejects(
    requireActiveHandlerAdministrator(
      sender,
      { update: { message: sender } },
      administratorRepository,
    ),
    { code: 'ADMIN_NOT_AUTHORIZED' },
  );
  assert.equal(state.writes, 0);
  assert.equal(state.orders[0].status, 'created');
});

test('invalid and terminal transitions perform no writes', async () => {
  const { state, orderRepository } = fixture();
  await assert.rejects(
    transitionOrderStatus(orderRepository, 2001, {
      order_id: 'ord-created',
      target_status: 'completed',
    }),
    { code: 'INVALID_STATUS_TRANSITION' },
  );
  await assert.rejects(
    transitionOrderStatus(orderRepository, 2001, {
      order_id: 'ord-completed',
      target_status: 'cancelled',
    }),
    { code: 'INVALID_STATUS_TRANSITION' },
  );
  assert.equal(state.writes, 0);
});
