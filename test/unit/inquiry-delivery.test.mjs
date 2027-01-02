import test from 'node:test';
import assert from 'node:assert/strict';

import { deliverInquiry } from '../../tgcloud/lib/inquiries.js';

const inquiry = {
  inquiry_id: 'inquiry-1',
  customer_id: 7,
  submission_id: 'submission-1',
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

const customer = {
  id: 7,
  telegram_id: 1001,
  username: 'buyer',
  display_name: 'Buyer',
};

const administrators = [
  { telegram_id: 2001, is_active: true },
  { telegram_id: 2002, is_active: true },
];

function createRepository({ inquiryRow = inquiry, adminRows = administrators } = {}) {
  const deliveries = new Map();
  return {
    deliveries,
    async findInquiryById(id) { return id === inquiryRow.inquiry_id ? inquiryRow : null; },
    async findCustomerByTelegramId(id) { return id === customer.telegram_id ? customer : null; },
    async findActiveAdministrators() { return adminRows; },
    async findInquiryDeliveryByKey(key) { return deliveries.get(key) ?? null; },
    async insertInquiryDelivery(row) {
      if (deliveries.has(row.delivery_key)) return null;
      const saved = { ...row };
      deliveries.set(row.delivery_key, saved);
      return saved;
    },
    async claimInquiryDelivery(key, status, attemptCount, now) {
      const saved = deliveries.get(key);
      if (!saved || saved.status !== status || saved.attempt_count !== attemptCount) return false;
      deliveries.set(key, {
        ...saved,
        status: 'in_flight',
        attempt_count: attemptCount + 1,
        last_error: 'DELIVERY_OUTCOME_UNKNOWN',
        updated_at: now,
      });
      return true;
    },
    async updateInquiryDelivery(key, attemptCount, changes) {
      const saved = deliveries.get(key);
      if (!saved || saved.status !== 'in_flight' || saved.attempt_count !== attemptCount) return false;
      Object.assign(saved, changes);
      return true;
    },
  };
}

test('publishes the Web App result and independently records admin notices', async () => {
  const repository = createRepository();
  const answered = [];
  const sent = [];
  const api = {
    async answerWebAppQuery(payload) {
      answered.push(payload);
      return { message_id: 3001 };
    },
    async sendMessage(payload) {
      sent.push(payload);
      return { message_id: 4000 + sent.length };
    },
  };

  const result = await deliverInquiry({
    api,
    repository,
    inquiryId: inquiry.inquiry_id,
    telegramId: customer.telegram_id,
    queryId: 'verified-query',
    language: 'en',
    now: new Date('2026-01-01T00:00:00Z'),
  });

  assert.equal(answered.length, 1);
  assert.equal(answered[0].web_app_query_id, 'verified-query');
  assert.match(answered[0].result.input_message_content.message_text, /inquiry-1/u);
  assert.equal(sent.length, 2);
  assert.ok(sent.every(({ chat_id }) => chat_id === 2001 || chat_id === 2002));
  assert.deepEqual(result, {
    publication_state: 'delivered',
    customer_control_state: 'not_needed',
    administrator_notifications: {
      attempted: 2,
      delivered: 2,
      failed: 0,
      unknown: 0,
      skipped: 0,
    },
  });
  assert.equal(repository.deliveries.get('admin_notification:inquiry-1:2001').telegram_message_id, 4001);
  assert.equal(repository.deliveries.get('admin_notification:inquiry-1:2002').telegram_message_id, 4002);
  assert.equal(repository.deliveries.get('web_app_result:inquiry-1:1001').attempt_count, 1);
  assert.equal(JSON.stringify([...repository.deliveries.values()]).includes('verified-query'), false);
});

test('records a missing query ID and uses a bot-authored customer fallback', async () => {
  const repository = createRepository();
  const sent = [];
  const api = {
    async answerWebAppQuery() { assert.fail('answerWebAppQuery must not run without a query ID'); },
    async sendMessage(payload) {
      sent.push(payload);
      return { message_id: 5000 + sent.length };
    },
  };

  const result = await deliverInquiry({
    api,
    repository,
    inquiryId: inquiry.inquiry_id,
    telegramId: customer.telegram_id,
    queryId: null,
    language: 'ru',
  });

  assert.equal(result.publication_state, 'failed');
  assert.equal(result.customer_control_state, 'delivered');
  assert.equal(sent[0].chat_id, customer.telegram_id);
  assert.match(sent[0].text, /запрос сохранён/i);
  assert.equal(
    repository.deliveries.get('web_app_result:inquiry-1:1001').last_error,
    'WEB_APP_QUERY_ID_MISSING',
  );
  assert.equal(repository.deliveries.get('web_app_result:inquiry-1:1001').attempt_count, 0);
});

test('does not repeat an uncertain one-shot result or already delivered notifications on replay', async () => {
  const repository = createRepository();
  let answerAttempts = 0;
  const sent = [];
  const api = {
    async answerWebAppQuery() {
      answerAttempts += 1;
      const error = new Error('private response body');
      error.code = 500;
      throw error;
    },
    async sendMessage(payload) {
      sent.push(payload);
      return { message_id: 6000 + sent.length };
    },
  };
  const args = {
    api,
    repository,
    inquiryId: inquiry.inquiry_id,
    telegramId: customer.telegram_id,
    queryId: 'verified-query',
    language: 'en',
  };

  const first = await deliverInquiry(args);
  const replay = await deliverInquiry(args);

  assert.equal(first.publication_state, 'unknown');
  assert.equal(replay.publication_state, 'unknown');
  assert.equal(answerAttempts, 1);
  assert.equal(sent.length, 3);
  assert.equal(repository.deliveries.get('web_app_result:inquiry-1:1001').last_error, 'BOT_API_SERVER_OUTCOME_UNKNOWN');
  assert.equal(JSON.stringify([...repository.deliveries.values()]).includes('private response body'), false);
});

test('continues administrator notices after an independent Bot API failure', async () => {
  const repository = createRepository();
  const api = {
    async answerWebAppQuery() { return {}; },
    async sendMessage({ chat_id }) {
      if (chat_id === 2001) {
        const error = new Error('sensitive Telegram error detail');
        error.code = 403;
        throw error;
      }
      return { message_id: 7002 };
    },
  };

  const result = await deliverInquiry({
    api,
    repository,
    inquiryId: inquiry.inquiry_id,
    telegramId: customer.telegram_id,
    queryId: 'verified-query',
    language: 'en',
  });

  assert.deepEqual(result.administrator_notifications, {
    attempted: 2,
    delivered: 1,
    failed: 1,
    unknown: 0,
    skipped: 0,
  });
  assert.equal(repository.deliveries.get('admin_notification:inquiry-1:2001').last_error, 'BOT_API_FORBIDDEN');
  assert.equal(JSON.stringify([...repository.deliveries.values()]).includes('sensitive Telegram error detail'), false);
});

test('does not publish an inquiry that has already been closed', async () => {
  const repository = createRepository({ inquiryRow: { ...inquiry, status: 'closed' } });
  const api = {
    async answerWebAppQuery() { assert.fail('closed inquiries must not be published'); },
    async sendMessage() { assert.fail('closed inquiries must not be sent'); },
  };

  const result = await deliverInquiry({
    api,
    repository,
    inquiryId: inquiry.inquiry_id,
    telegramId: customer.telegram_id,
    queryId: 'verified-query',
  });

  assert.equal(result.publication_state, 'not_attempted');
  assert.equal(repository.deliveries.size, 0);
});

test('validates inquiry message data before persisting any delivery attempt', async () => {
  const repository = createRepository({
    inquiryRow: { ...inquiry, items_snapshot: [] },
  });
  let sends = 0;
  const api = {
    async answerWebAppQuery() { sends += 1; },
    async sendMessage() { sends += 1; },
  };

  await assert.rejects(deliverInquiry({
    api,
    repository,
    inquiryId: inquiry.inquiry_id,
    telegramId: customer.telegram_id,
    queryId: 'verified-query',
  }), { code: 'INVALID_INQUIRY_DATA' });
  assert.equal(sends, 0);
  assert.equal(repository.deliveries.size, 0);
});
