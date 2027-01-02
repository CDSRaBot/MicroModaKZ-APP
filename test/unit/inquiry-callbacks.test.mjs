import test from 'node:test';
import assert from 'node:assert/strict';

import {
  handleInquiryCallbackQuery,
  isInquirySettingsCommand,
  parseInquiryCallbackData,
  showInquirySettings,
} from '../../tgcloud/lib/inquiry-callbacks.js';

const inquiry = {
  inquiry_id: 'inquiry-1',
  customer_id: 7,
  status: 'open',
  total_kzt: 1500,
  items_snapshot: [{
    product_id: '2000000000008',
    name: 'Shirt',
    quantity: 1,
    unit_price_kzt: 1500,
    line_total_kzt: 1500,
  }],
};
const customer = { id: 7, telegram_id: 1001, username: 'buyer', display_name: 'Buyer' };

function createRepository() {
  const state = {
    setting: null,
    inquiries: new Map([[inquiry.inquiry_id, { ...inquiry }]]),
    deliveries: new Map(),
    thread: { customer_id: 7, inquiry_id: inquiry.inquiry_id, status: 'open' },
    administrators: new Map([
      [9001, { telegram_id: 9001, is_active: true }],
      [9002, { telegram_id: 9002, is_active: false }],
    ]),
  };
  const repository = {
    state,
    async findStoreSetting(key) { return key === 'inquiry_mode' ? state.setting : null; },
    async upsertStoreSetting(row) { state.setting = { ...row }; return state.setting; },
    async findAdministratorByTelegramId(id) { return state.administrators.get(id) ?? null; },
    async findCustomerByTelegramId(id) { return id === customer.telegram_id ? customer : null; },
    async findCustomerById(id) { return id === customer.id ? customer : null; },
    async findInquiryById(id) { return state.inquiries.get(id) ?? null; },
    async findInquiryThreadByCustomerId(id) { return id === 7 ? state.thread : null; },
    async markInquiryClosed(id, actorId, closedAt) {
      const current = state.inquiries.get(id);
      if (!current || current.status !== 'open') return null;
      Object.assign(current, {
        status: 'closed',
        closed_at: closedAt,
        closed_by_telegram_id: actorId,
      });
      return current;
    },
    async releaseActiveThread(customerId, inquiryId) {
      if (state.thread?.customer_id !== customerId || state.thread.inquiry_id !== inquiryId) return false;
      state.thread = { customer_id: customerId, inquiry_id: null, status: 'closed' };
      return true;
    },
    async findRetryableInquiryDeliveries(inquiryId) {
      return [...state.deliveries.values()].filter((delivery) =>
        (!inquiryId || delivery.inquiry_id === inquiryId)
        && ['admin_notification', 'relayed_message'].includes(delivery.kind)
        && delivery.status === 'failed'
        && ['BOT_API_RATE_LIMIT', 'BOT_API_FORBIDDEN'].includes(delivery.last_error));
    },
    async findInquiryDeliveryByKey(key) { return state.deliveries.get(key) ?? null; },
    async insertInquiryDelivery(row) {
      if (state.deliveries.has(row.delivery_key)) return null;
      const saved = { ...row };
      state.deliveries.set(row.delivery_key, saved);
      return saved;
    },
    async claimInquiryDelivery(key, status, attemptCount, updatedAt) {
      const current = state.deliveries.get(key);
      if (!current || current.status !== status || current.attempt_count !== attemptCount) return false;
      state.deliveries.set(key, {
        ...current,
        status: 'in_flight',
        attempt_count: attemptCount + 1,
        last_error: 'DELIVERY_OUTCOME_UNKNOWN',
        updated_at: updatedAt,
      });
      return true;
    },
    async updateInquiryDelivery(key, attemptCount, changes) {
      const current = state.deliveries.get(key);
      if (!current || current.status !== 'in_flight' || current.attempt_count !== attemptCount) return false;
      Object.assign(current, changes);
      return true;
    },
  };
  return repository;
}

function callback(data, id = 9001) {
  return {
    id: 'callback-1',
    data,
    from: { id, language_code: 'en' },
    message: { chat: { id: id }, message_id: 123 },
  };
}

function apiStub() {
  const answers = [];
  const messages = [];
  const copies = [];
  return {
    answers,
    messages,
    copies,
    async answerCallbackQuery(payload) { answers.push(payload); },
    async sendMessage(payload) { messages.push(payload); return { message_id: 456 }; },
    async copyMessage(payload) { copies.push(payload); return { message_id: 789 }; },
  };
}

test('parses only inquiry mode and known inquiry action callback data', () => {
  assert.deepEqual(parseInquiryCallbackData('inquiry.mode:on'), {
    action: 'mode',
    enabled: true,
  });
  assert.deepEqual(parseInquiryCallbackData('inquiry.admin_close:inquiry-1'), {
    action: 'admin_close',
    inquiry_id: 'inquiry-1',
  });
  assert.deepEqual(parseInquiryCallbackData('inquiry.admin_retry:inquiry-1'), {
    action: 'admin_retry',
    inquiry_id: 'inquiry-1',
  });
  assert.equal(parseInquiryCallbackData('inquiry.mode:maybe'), null);
  assert.equal(parseInquiryCallbackData('inquiry.admin_delete:inquiry-1'), null);
  assert.equal(parseInquiryCallbackData(`inquiry.admin_close:${'x'.repeat(60)}`), null);
});

test('active administrators can open the private inquiry mode panel', async () => {
  const repository = createRepository();
  repository.state.deliveries.set('admin_notification:inquiry-1:9001', {
    delivery_key: 'admin_notification:inquiry-1:9001',
    inquiry_id: 'inquiry-1',
    kind: 'admin_notification',
    recipient_telegram_id: 9001,
    status: 'failed',
    attempt_count: 1,
    last_error: 'BOT_API_FORBIDDEN',
  });
  const api = apiStub();
  const result = await showInquirySettings({
    chat: { id: 9001, type: 'private' },
    from: { id: 9001, language_code: 'en' },
  }, { api, repository });

  assert.equal(isInquirySettingsCommand('/inquiry'), true);
  assert.equal(isInquirySettingsCommand('/inquiry@StoreBot'), true);
  assert.equal(isInquirySettingsCommand('/inquiry mode'), false);
  assert.deepEqual(result, { ok: true, mode: false, retryable_count: 1 });
  assert.equal(api.messages[0].text, 'Cart inquiry mode: off');
  assert.deepEqual(api.messages[0].reply_markup.inline_keyboard, [
    [{
      text: 'Enable cart inquiries',
      callback_data: 'inquiry.mode:on',
    }],
    [{
      text: 'Retry: inquiry-1',
      callback_data: 'inquiry.admin_retry:inquiry-1',
    }],
  ]);
});

test('inactive administrators and group chats cannot open the settings panel', async () => {
  const repository = createRepository();
  const api = apiStub();
  const inactive = await showInquirySettings({
    chat: { id: 9002, type: 'private' },
    from: { id: 9002, language_code: 'en' },
  }, { api, repository });
  const group = await showInquirySettings({
    chat: { id: -10, type: 'group' },
    from: { id: 9001, language_code: 'en' },
  }, { api, repository });
  const unknown = await showInquirySettings({
    chat: { id: 9999, type: 'private' },
    from: { id: 9999, language_code: 'en' },
  }, { api, repository });

  assert.deepEqual(inactive, { ok: false, code: 'ADMIN_NOT_AUTHORIZED' });
  assert.deepEqual(group, { ok: false, code: 'PRIVATE_CHAT_REQUIRED' });
  assert.deepEqual(unknown, { ok: false, code: 'ADMIN_NOT_AUTHORIZED' });
  assert.equal(api.messages[0].text, 'You are not authorized as an administrator.');
  assert.equal(Object.hasOwn(api.messages[0], 'reply_markup'), false);
});

test('mode callback persists the desired setting and refuses inactive administrators', async () => {
  const repository = createRepository();
  const api = apiStub();
  const enabled = await handleInquiryCallbackQuery(callback('inquiry.mode:on'), { api, repository });
  const inactive = await handleInquiryCallbackQuery(
    callback('inquiry.mode:off', 9002),
    { api, repository },
  );

  assert.deepEqual(enabled, { ok: true, action: 'mode' });
  assert.equal(repository.state.setting.value, true);
  assert.deepEqual(inactive, { ok: false, code: 'ADMIN_NOT_AUTHORIZED' });
  assert.equal(repository.state.setting.value, true);
  assert.equal(api.answers[0].text, 'Cart inquiry mode updated.');
  assert.equal(api.answers[1].show_alert, true);
});

test('unknown administrators cannot change inquiry mode', async () => {
  const repository = createRepository();
  const api = apiStub();
  const result = await handleInquiryCallbackQuery(
    callback('inquiry.mode:on', 9999),
    { api, repository },
  );

  assert.deepEqual(result, { ok: false, code: 'ADMIN_NOT_AUTHORIZED' });
  assert.equal(repository.state.setting, null);
  assert.equal(api.answers[0].show_alert, true);
});

test('customer close callbacks require inquiry ownership', async () => {
  const repository = createRepository();
  repository.state.administrators.set(customer.telegram_id, {
    telegram_id: customer.telegram_id,
    is_active: true,
  });
  const api = apiStub();

  const unauthorized = await handleInquiryCallbackQuery(
    callback('inquiry.customer_close:inquiry-1', 1234),
    { api, repository },
  );
  assert.equal(unauthorized.ok, false);
  assert.equal(repository.state.inquiries.get(inquiry.inquiry_id).status, 'open');

  const closed = await handleInquiryCallbackQuery(
    callback('inquiry.customer_close:inquiry-1', customer.telegram_id),
    { api, repository },
  );
  assert.deepEqual(closed, { ok: true, action: 'customer_close' });
  assert.equal(repository.state.inquiries.get(inquiry.inquiry_id).status, 'closed');
  assert.equal(repository.state.inquiries.get(inquiry.inquiry_id).closed_by_telegram_id, customer.telegram_id);
  assert.equal(repository.state.thread.status, 'closed');
});

test('active administrators can close inquiries but inactive admins cannot', async () => {
  const repository = createRepository();
  const api = apiStub();
  const inactive = await handleInquiryCallbackQuery(
    callback('inquiry.admin_close:inquiry-1', 9002),
    { api, repository },
  );
  assert.equal(inactive.ok, false);
  assert.equal(repository.state.inquiries.get(inquiry.inquiry_id).status, 'open');

  const closed = await handleInquiryCallbackQuery(
    callback('inquiry.admin_close:inquiry-1'),
    { api, repository },
  );
  assert.deepEqual(closed, { ok: true, action: 'admin_close' });
  assert.equal(repository.state.inquiries.get(inquiry.inquiry_id).closed_by_telegram_id, 9001);
});

test('admin retry only retries definite rate-limit or forbidden failures', async () => {
  const repository = createRepository();
  const retryable = {
    delivery_key: 'admin_notification:inquiry-1:9001',
    inquiry_id: 'inquiry-1',
    kind: 'admin_notification',
    recipient_telegram_id: 9001,
    status: 'failed',
    attempt_count: 1,
    last_error: 'BOT_API_RATE_LIMIT',
  };
  const notRetryable = {
    ...retryable,
    delivery_key: 'admin_notification:inquiry-1:9002',
    recipient_telegram_id: 9002,
    last_error: 'BOT_API_SERVER_OUTCOME_UNKNOWN',
  };
  repository.state.deliveries.set(retryable.delivery_key, retryable);
  repository.state.deliveries.set(notRetryable.delivery_key, notRetryable);
  const api = apiStub();
  api.sendMessage = async (payload) => {
    api.messages.push(payload);
    return { message_id: 456 };
  };

  const result = await handleInquiryCallbackQuery(
    callback('inquiry.admin_retry:inquiry-1'),
    { api, repository },
  );

  assert.deepEqual(result, { ok: true, action: 'admin_retry' });
  assert.equal(api.messages.length, 1);
  assert.equal(api.messages[0].chat_id, 9001);
  assert.equal(repository.state.deliveries.get(retryable.delivery_key).status, 'delivered');
  assert.equal(repository.state.deliveries.get(retryable.delivery_key).attempt_count, 2);
  assert.equal(repository.state.deliveries.get(retryable.delivery_key).telegram_message_id, 456);
  assert.equal(repository.state.deliveries.get(notRetryable.delivery_key).status, 'failed');
  assert.equal(api.answers[0].text, 'Retry finished: 1 delivered, 0 failed, 0 unknown.');
});

test('active administrators can retry a definitely failed relayed message', async () => {
  const repository = createRepository();
  const delivery = {
    delivery_key: 'relayed_message:inquiry-1:1001:55:9001',
    inquiry_id: 'inquiry-1',
    kind: 'relayed_message',
    recipient_telegram_id: 9001,
    source_chat_id: 1001,
    source_message_id: 55,
    telegram_message_id: null,
    status: 'failed',
    attempt_count: 1,
    last_error: 'BOT_API_RATE_LIMIT',
  };
  repository.state.deliveries.set(delivery.delivery_key, delivery);
  const api = apiStub();

  const result = await handleInquiryCallbackQuery(
    callback('inquiry.admin_retry:inquiry-1'),
    { api, repository },
  );

  assert.deepEqual(result, { ok: true, action: 'admin_retry' });
  assert.deepEqual(api.messages, [{
    chat_id: 9001,
    text: 'Inquiry ID: inquiry-1',
  }]);
  assert.deepEqual(api.copies, [{
    chat_id: 9001,
    from_chat_id: 1001,
    message_id: 55,
  }]);
  const updated = repository.state.deliveries.get(delivery.delivery_key);
  assert.equal(updated.status, 'delivered');
  assert.equal(updated.attempt_count, 2);
  assert.equal(updated.telegram_message_id, 789);
});
