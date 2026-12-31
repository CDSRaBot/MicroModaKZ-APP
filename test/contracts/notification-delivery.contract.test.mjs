import test from 'node:test';
import assert from 'node:assert/strict';

import { deliverNotification, retryFailedNotifications } from '../../tgcloud/lib/notifications.js';
import { createLogger } from '../../tgcloud/lib/logging.js';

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
  const claims = [];
  return {
    updates,
    claims,
    repository: {
      async updateNotification(id, changes) {
        updates.push({ id, changes });
        return true;
        return true;
      },
      async claimNotificationAttempt(id, claim) {
        claims.push({ id, claim });
        return true;
      },
    },
    notification: { id: 12, administrator_telegram_id: 2001, attempt_count: 1, status: 'pending' },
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
    customer: { telegram_id: 3001, phone: '+77001234567' },
    language: 'en',
    now,
  });
  assert.equal(result.ok, true);
  assert.equal(result.attempt_count, 2);
  assert.equal(sent[0].chat_id, 2001);
  assert.equal(sent[0].text.includes('ord-delivery-1'), true);
  assert.match(sent[0].text, /Customer: 3001/u);
  assert.deepEqual(fixture.claims[0], {
    id: 12,
    claim: {
      expected_status: 'pending',
      expected_attempt_count: 1,
      attempt_count: 2,
      last_error: 'DELIVERY_OUTCOME_UNKNOWN',
      updated_at: now,
      next_attempt_at: new Date('2026-12-29T03:01:00.000Z'),
    },
  });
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
    customer: { telegram_id: 3001, phone: '+77001234567' },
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
  const logLines = [];
  const logger = createLogger({
    sink: { error: (line) => logLines.push(line), warn: (line) => logLines.push(line), info: (line) => logLines.push(line) },
  });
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
    customer: { telegram_id: 3001, phone: '+77001234567' },
    now: new Date('2026-12-29T03:00:00.000Z'),
    logger,
  });
  assert.equal(result.failure_category, 'BOT_API_BLOCKED');
  assert.equal(result.retryable, false);
  assert.equal(fixture.updates[0].changes.next_attempt_at, null);
  assert.match(logLines[0], /notification_delivery_failed/u);
  assert.match(logLines[0], /BOT_API_BLOCKED/u);
  assert.match(logLines[0], /"notification_id":12/u);
  assert.doesNotMatch(logLines.join(''), /\+77001234567|Forbidden/u);
});

test('retries only eligible failed deliveries and processes partial administrator success', async () => {
  const fixture = setup();
  const now = new Date('2026-12-29T03:00:00.000Z');
  const notifications = [
    {
      id: 12, order_id: 'ord-delivery-1', administrator_telegram_id: 2001,
      status: 'failed', attempt_count: 1, last_error: 'BOT_API_UNAVAILABLE',
      next_attempt_at: new Date('2026-12-29T02:59:00.000Z'),
    },
    {
      id: 13, order_id: 'ord-delivery-1', administrator_telegram_id: 2002,
      status: 'failed', attempt_count: 1, last_error: 'BOT_API_BLOCKED',
      next_attempt_at: null,
    },
  ];
  const sent = [];
  const result = await retryFailedNotifications({
    api: { async sendMessage(input) { sent.push(input); } },
    repository: {
      ...fixture.repository,
      async findNotificationRetryCandidates() { return notifications; },
      async findOrderById() { return { ...order(), customer_id: 7 }; },
      async findCustomerById() { return { telegram_id: 3001, phone: '+77001234567', language: 'en' }; },
      async findAdministratorByTelegramId() { return { is_active: true }; },
    },
    order_id: 'ord-delivery-1',
    now,
  });
  assert.deepEqual(result, {
    ok: true,
    command: 'notification.retry',
    order_id: 'ord-delivery-1',
    selected_count: 1,
    processed_count: 1,
  });
  assert.equal(sent.length, 1);
  assert.equal(fixture.updates[0].changes.status, 'delivered');
});

test('refuses retry when no failed delivery is eligible', async () => {
  await assert.rejects(
    retryFailedNotifications({
      api: { async sendMessage() {} },
      repository: {
        async findOrderById() { return order(); },
        async findNotificationRetryCandidates() {
          return [{
            id: 1,
            order_id: 'ord-delivery-1',
            status: 'failed',
            last_error: 'BOT_API_BLOCKED',
            next_attempt_at: null,
          }];
        },
        async findAdministratorByTelegramId() { return { is_active: true }; },
      },
      order_id: 'ord-delivery-1',
      now: new Date('2026-12-29T03:00:00.000Z'),
    }),
    { code: 'NO_RETRYABLE_DELIVERIES' },
  );
});

test('retries an uncertain Telegram success after the lease and logs duplicate risk', async () => {
  const state = {
    notification: {
      id: 21,
      order_id: 'ord-delivery-1',
      administrator_telegram_id: 2001,
      status: 'pending',
      attempt_count: 0,
      last_error: null,
      next_attempt_at: null,
    },
  };
  let stateWrites = 0;
  let sends = 0;
  const logLines = [];
  const logger = createLogger({
    correlationId: 'corr-notification-uncertain',
    sink: { error: (line) => logLines.push(line), warn: (line) => logLines.push(line), info: (line) => logLines.push(line) },
  });
  const repository = {
    async claimNotificationAttempt(id, claim) {
      const current = state.notification;
      if (id !== current.id
        || current.status !== claim.expected_status
        || current.attempt_count !== claim.expected_attempt_count) return false;
      Object.assign(current, {
        status: 'pending',
        attempt_count: claim.attempt_count,
        last_error: claim.last_error,
        updated_at: claim.updated_at,
        next_attempt_at: claim.next_attempt_at,
      });
      return true;
    },
    async updateNotification(id, changes) {
      stateWrites += 1;
      if (stateWrites === 1) throw new Error('simulated state write failure');
      Object.assign(state.notification, changes);
      return true;
      return true;
    },
    async findNotificationRetryCandidates(orderId, at, afterId, limit) {
      assert.equal(limit, 100);
      return [state.notification];
    },
    async findAdministratorByTelegramId() { return { is_active: true }; },
    async findOrderById() { return { ...order(), customer_id: 7 }; },
    async findCustomerById() { return { telegram_id: 3001, phone: '+77001234567', language: 'en' }; },
  };
  const api = { async sendMessage() { sends += 1; } };
  const firstAttemptAt = new Date('2026-12-29T03:00:00.000Z');

  await assert.rejects(deliverNotification({
    api,
    repository,
    notification: state.notification,
    order: order(),
    customer: { telegram_id: 3001, phone: '+77001234567' },
    now: firstAttemptAt,
    logger,
  }), /simulated state write failure/u);
  assert.equal(state.notification.status, 'pending');
  assert.equal(state.notification.attempt_count, 1);
  assert.equal(state.notification.last_error, 'DELIVERY_OUTCOME_UNKNOWN');
  assert.equal(sends, 1);
  assert.match(logLines[0], /duplicate_risk":true/u);
  assert.match(logLines[0], /"notification_id":21/u);
  assert.doesNotMatch(logLines.join(''), /\+77001234567|Abay/u);

  const retryResult = await retryFailedNotifications({
    api,
    repository,
    now: new Date('2026-12-29T03:02:00.000Z'),
    logger,
  });
  assert.equal(retryResult.processed_count, 1);
  assert.equal(sends, 2);
  assert.equal(state.notification.status, 'delivered');
  assert.equal(state.notification.attempt_count, 2);
});

test('does not retry a delivery after its administrator has been deactivated', async () => {
  const fixture = setup();
  let sends = 0;
  await assert.rejects(
    retryFailedNotifications({
      api: { async sendMessage() { sends += 1; } },
      repository: {
        async findOrderById() { return order(); },
        async findNotificationRetryCandidates() {
          return [{
            id: 12,
            order_id: 'ord-delivery-1',
            administrator_telegram_id: 2001,
            status: 'failed',
            attempt_count: 1,
            last_error: 'BOT_API_UNAVAILABLE',
            next_attempt_at: new Date('2026-12-29T02:59:00.000Z'),
          }];
        },
        async findAdministratorByTelegramId() { return { is_active: false }; },
      },
      order_id: 'ord-delivery-1',
      now: new Date('2026-12-29T03:00:00.000Z'),
    }),
    { code: 'NO_RETRYABLE_DELIVERIES' },
  );
  assert.equal(fixture.updates.length, 0);
  assert.equal(sends, 0);
});

test('allows an active administrator to retry an unclaimed pending delivery', async () => {
  const fixture = setup();
  let sends = 0;
  const result = await retryFailedNotifications({
    api: { async sendMessage() { sends += 1; } },
    repository: {
      ...fixture.repository,
      async findNotificationRetryCandidates(orderId, at, afterId, limit) {
        assert.equal(limit, 100);
        return [{
          id: 12,
          order_id: 'ord-delivery-1',
          administrator_telegram_id: 2001,
          status: 'pending',
          attempt_count: 0,
          last_error: null,
          next_attempt_at: null,
        }];
      },
      async findOrderById() { return { ...order(), customer_id: 7 }; },
      async findCustomerById() { return { telegram_id: 3001, phone: '+77001234567', language: 'en' }; },
      async findAdministratorByTelegramId() { return { is_active: true }; },
    },
    order_id: 'ord-delivery-1',
    now: new Date('2026-12-29T03:00:00.000Z'),
  });
  assert.equal(result.selected_count, 1);
  assert.equal(result.processed_count, 1);
  assert.equal(sends, 1);
});

test('a late notification attempt cannot overwrite the newer delivery state', async () => {
  const state = {
    notification: {
      id: 31,
      administrator_telegram_id: 2001,
      status: 'pending',
      attempt_count: 0,
      last_error: null,
      next_attempt_at: null,
    },
  };
  let releaseFirstSend;
  const firstSendWaiting = new Promise((resolve) => { releaseFirstSend = resolve; });
  let firstCallStarted;
  const firstCallStartedPromise = new Promise((resolve) => { firstCallStarted = resolve; });
  const repository = {
    async claimNotificationAttempt(id, claim) {
      const current = state.notification;
      if (id !== current.id
        || current.status !== claim.expected_status
        || current.attempt_count !== claim.expected_attempt_count) return false;
      Object.assign(current, {
        status: 'pending',
        attempt_count: claim.attempt_count,
        last_error: claim.last_error,
        next_attempt_at: claim.next_attempt_at,
      });
      return true;
    },
    async updateNotification(id, changes, claim) {
      const current = state.notification;
      if (id !== current.id
        || current.status !== claim.expected_status
        || current.attempt_count !== claim.expected_attempt_count) return false;
      Object.assign(current, changes);
      return true;
    },
    async findNotificationRetryCandidates() { return [state.notification]; },
    async findAdministratorByTelegramId() { return { is_active: true }; },
    async findOrderById() { return { ...order(), customer_id: 7 }; },
    async findCustomerById() { return { telegram_id: 3001, phone: '+77001234567', language: 'en' }; },
  };
  let sends = 0;
  const api = {
    async sendMessage() {
      sends += 1;
      if (sends === 1) {
        firstCallStarted();
        await firstSendWaiting;
      }
    },
  };
  const notification = { ...state.notification };
  const firstAttempt = deliverNotification({
    api,
    repository,
    notification,
    order: order(),
    customer: { telegram_id: 3001, phone: '+77001234567' },
    now: new Date('2026-12-29T03:00:00.000Z'),
  });
  await firstCallStartedPromise;

  const retryResult = await retryFailedNotifications({
    api,
    repository,
    now: new Date('2026-12-29T03:02:00.000Z'),
  });
  assert.equal(retryResult.processed_count, 1);
  assert.equal(state.notification.status, 'delivered');
  assert.equal(state.notification.attempt_count, 2);

  releaseFirstSend();
  const lateResult = await firstAttempt;
  assert.equal(lateResult.status, 'skipped');
  assert.equal(state.notification.status, 'delivered');
  assert.equal(state.notification.attempt_count, 2);
  assert.equal(sends, 2);
});

test('retry candidate scanning uses bounded pages and reaches active rows after inactive rows', async () => {
  const now = new Date('2026-12-29T03:00:00.000Z');
  const notifications = Array.from({ length: 201 }, (_, index) => ({
    id: index + 1,
    order_id: `ord-${index + 1}`,
    administrator_telegram_id: index === 200 ? 2001 : 9000,
    status: 'failed',
    attempt_count: 1,
    last_error: 'BOT_API_UNAVAILABLE',
    next_attempt_at: new Date('2026-12-29T02:59:00.000Z'),
  }));
  const pageSizes = [];
  let sends = 0;
  const result = await retryFailedNotifications({
    api: { async sendMessage() { sends += 1; } },
    repository: {
      async findNotificationRetryCandidates(orderId, at, afterId, limit) {
        pageSizes.push(limit);
        return notifications
          .filter((notification) => notification.id > afterId)
          .slice(0, limit);
      },
      async findAdministratorByTelegramId(id) { return { is_active: id === 2001 }; },
      async findOrderById() { return { ...order(), customer_id: 7 }; },
      async findCustomerById() { return { telegram_id: 3001, phone: '+77001234567' }; },
      async claimNotificationAttempt() { return true; },
      async updateNotification() { return true; },
    },
    now,
  });
  assert.deepEqual(pageSizes, [100, 100, 100]);
  assert.equal(result.selected_count, 1);
  assert.equal(result.processed_count, 1);
  assert.equal(sends, 1);
});
