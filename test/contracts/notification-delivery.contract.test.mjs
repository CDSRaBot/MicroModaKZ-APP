import test from 'node:test';
import assert from 'node:assert/strict';

import { deliverNotification } from '../../tgcloud/lib/notifications.js';

function order() {
  return {
    order_id: 'ord-delivery-1',
    status: 'created',
    fulfilment_type: 'pickup',
    total_kzt: 1000,
    items_snapshot: [{
      name: 'Shirt',
      quantity: 1,
      unit_price_kzt: 1000,
      line_total_kzt: 1000,
      attributes: {},
    }],
  };
}

function setup() {
  const updates = [];
  return {
    updates,
    repository: {
      async updateNotification(id, changes) {
        updates.push({ id, changes });
      },
    },
    notification: { id: 12, administrator_telegram_id: 2001, attempt_count: 1 },
  };
}

test('records successful Telegram delivery state', async () => {
  const fixture = setup();
  const sent = [];
  const now = new Date('2026-12-29T03:00:00.000Z');
  const result = await deliverNotification({
    api: { async sendMessage(input) { sent.push(input); } },
    repository: fixture.repository,
    notification: fixture.notification,
    order: order(),
    customer: { phone: '+77001234567' },
    language: 'en',
    now,
  });
  assert.equal(result.ok, true);
  assert.equal(result.attempt_count, 2);
  assert.equal(sent[0].chat_id, 2001);
  assert.equal(sent[0].text.includes('ord-delivery-1'), true);
  assert.deepEqual(fixture.updates, [{
    id: 12,
    changes: {
      status: 'delivered',
      attempt_count: 2,
      last_error: null,
      sent_at: now,
      updated_at: now,
      next_attempt_at: null,
    },
  }]);
});

test('categorizes rate limits as retryable and preserves the order', async () => {
  const fixture = setup();
  const now = new Date('2026-12-29T03:00:00.000Z');
  const result = await deliverNotification({
    api: {
      async sendMessage() {
        const error = new Error('Too Many Requests');
        error.code = 429;
        error.parameters = { retry_after: 30 };
        throw error;
      },
    },
    repository: fixture.repository,
    notification: fixture.notification,
    order: order(),
    customer: { phone: '+77001234567' },
    now,
  });
  assert.deepEqual(result, {
    ok: false,
    status: 'failed',
    attempt_count: 2,
    failure_category: 'BOT_API_RATE_LIMIT',
    retryable: true,
    next_attempt_at: new Date('2026-12-29T03:00:30.000Z'),
  });
  assert.equal(fixture.updates[0].changes.status, 'failed');
  assert.equal(fixture.updates[0].changes.last_error, 'BOT_API_RATE_LIMIT');
});

test('records blocked administrators as non-retryable failures', async () => {
  const fixture = setup();
  const result = await deliverNotification({
    api: {
      async sendMessage() {
        const error = new Error('Forbidden');
        error.code = 403;
        throw error;
      },
    },
    repository: fixture.repository,
    notification: fixture.notification,
    order: order(),
    customer: { phone: '+77001234567' },
    now: new Date('2026-12-29T03:00:00.000Z'),
  });
  assert.equal(result.failure_category, 'BOT_API_BLOCKED');
  assert.equal(result.retryable, false);
  assert.equal(fixture.updates[0].changes.next_attempt_at, null);
});
