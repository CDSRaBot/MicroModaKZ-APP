import test from 'node:test';
import assert from 'node:assert/strict';

import { createCheckoutConfigEndpoint } from '../../tgcloud/endpoints/checkoutConfig.js';
import {
  createInquiryEndpoint,
  InquiryEndpointError,
} from '../../tgcloud/endpoints/inquiries.js';
import { deliverInquiry } from '../../tgcloud/lib/inquiries.js';

const context = {
  initData: {
    user: { id: 1001, language_code: 'en' },
    query_id: 'verified-query',
  },
};

function repository() {
  const state = {
    setting: { key: 'inquiry_mode', value: true },
    inquiry: null,
    thread: null,
  };
  const customer = { id: 7, telegram_id: 1001 };
  const cart = { id: 9, customer_id: 7 };
  const product = {
    id: '2000000000008',
    name: 'Shirt',
    attributes: { size: 'M' },
    price_kzt: 1500,
    is_published: true,
    availability_status: 'in_stock',
  };

  return {
    state,
    async findStoreSetting(key) { return key === state.setting.key ? state.setting : null; },
    async findCustomerByTelegramId(id) { return id === customer.telegram_id ? customer : null; },
    async findInquiryByCustomerSubmission(customerId, submissionId) {
      return state.inquiry?.customer_id === customerId
        && state.inquiry.submission_id === submissionId ? state.inquiry : null;
    },
    async findInquiryById(id) { return state.inquiry?.inquiry_id === id ? state.inquiry : null; },
    async findInquiryThreadByCustomerId(id) { return id === customer.id ? state.thread : null; },
    async findCartByCustomerId(id) { return id === customer.id ? cart : null; },
    async findCartItemsByCartId(id) {
      return id === cart.id ? [{ product_id: product.id, quantity: 1 }] : [];
    },
    async findProductById(id) { return id === product.id ? product : null; },
    async insertInquiry(row) { state.inquiry = row; return row; },
    async claimActiveThread(customerId, inquiryId, updatedAt) {
      if (state.thread?.status === 'open' && state.thread.inquiry_id !== inquiryId) return false;
      state.thread = { customer_id: customerId, inquiry_id: inquiryId, status: 'open', updated_at: updatedAt };
      return true;
    },
    async releaseActiveThread() { state.thread = null; return true; },
    async deleteInquiry() { state.inquiry = null; return true; },
  };
}

test('checkout configuration maps the server setting to the supported flow modes', async () => {
  const enabled = createCheckoutConfigEndpoint({
    repository: { findStoreSetting: async () => ({ value: true }) },
  });
  const disabled = createCheckoutConfigEndpoint({
    repository: { findStoreSetting: async () => null },
  });

  assert.deepEqual(await enabled({}, context), { mode: 'inquiry' });
  assert.deepEqual(await disabled({}, context), { mode: 'order' });
  await assert.rejects(enabled({}, {}), { code: 'AUTHENTICATION_REQUIRED' });
});

test('inquiry endpoint uses verified user and query id, never caller-supplied values', async () => {
  const repositoryState = repository();
  const persistedContexts = [];
  const endpoint = createInquiryEndpoint({
    repository: repositoryState,
    options: { idFactory: () => 'inquiry-1' },
    onPersisted: async (inquiry, verified) => persistedContexts.push({ inquiry, verified }),
  });

  const result = await endpoint({
    submission_id: 'submission-1',
    query_id: 'caller-query',
  }, context);

  assert.equal(result.inquiry_id, 'inquiry-1');
  assert.equal(Object.hasOwn(result, 'query_id'), false);
  assert.equal(persistedContexts[0].verified.telegramId, 1001);
  assert.equal(persistedContexts[0].verified.queryId, 'verified-query');
  assert.equal(persistedContexts[0].verified.language, 'en');
});

test('inquiry endpoint rejects client identity and maps domain errors to safe endpoint errors', async () => {
  const endpoint = createInquiryEndpoint({ repository: repository() });

  await assert.rejects(endpoint({ submission_id: 'submission-1', customer_id: 7 }, context), (error) => {
    assert.ok(error instanceof InquiryEndpointError);
    assert.equal(error.code, 'INVALID_INPUT');
    assert.equal(error.description, 'Please check the submitted data.');
    assert.equal(error.parameters.field, 'customer_id');
    return true;
  });
});

test('inquiry replay exposes the saved inquiry to idempotent delivery work', async () => {
  const repositoryState = repository();
  const replayStates = [];
  const endpoint = createInquiryEndpoint({
    repository: repositoryState,
    options: { idFactory: () => 'inquiry-1' },
    onPersisted: async (_inquiry, verified) => {
      replayStates.push(verified.replayed);
      return { replayed: verified.replayed };
    },
  });

  const first = await endpoint({ submission_id: 'submission-1' }, context);
  const replay = await endpoint({ submission_id: 'submission-1' }, context);

  assert.deepEqual(first.publication, { replayed: false });
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.publication, { replayed: true });
  assert.deepEqual(replayStates, [false, true]);
});

test('endpoint delivery uses verified context and does not repeat delivered work on replay', async () => {
  const repositoryState = repository();
  const deliveries = new Map();
  Object.assign(repositoryState, {
    async findActiveAdministrators() {
      return [{ telegram_id: 9001, is_active: true }];
    },
    async findInquiryDeliveryByKey(key) {
      return deliveries.get(key) ?? null;
    },
    async insertInquiryDelivery(row) {
      if (deliveries.has(row.delivery_key)) return null;
      const saved = { ...row };
      deliveries.set(row.delivery_key, saved);
      return saved;
    },
    async claimInquiryDelivery(key, status, attemptCount, updatedAt) {
      const saved = deliveries.get(key);
      if (!saved || saved.status !== status || saved.attempt_count !== attemptCount) return false;
      deliveries.set(key, {
        ...saved,
        status: 'in_flight',
        attempt_count: attemptCount + 1,
        last_error: 'DELIVERY_OUTCOME_UNKNOWN',
        updated_at: updatedAt,
      });
      return true;
    },
    async updateInquiryDelivery(key, attemptCount, changes) {
      const saved = deliveries.get(key);
      if (!saved || saved.status !== 'in_flight' || saved.attempt_count !== attemptCount) return false;
      Object.assign(saved, changes);
      return true;
    },
  });
  const queryAnswers = [];
  const sentMessages = [];
  const api = {
    async answerWebAppQuery(payload) {
      queryAnswers.push(payload);
      return {};
    },
    async sendMessage(payload) {
      sentMessages.push(payload);
      return { message_id: 9000 + sentMessages.length };
    },
  };
  const endpoint = createInquiryEndpoint({
    repository: repositoryState,
    options: { idFactory: () => 'inquiry-1' },
    onPersisted: (inquiry, verified) => deliverInquiry({
      api,
      repository: repositoryState,
      inquiryId: inquiry.inquiry_id,
      telegramId: verified.telegramId,
      queryId: verified.queryId,
      language: verified.language,
    }),
  });
  const input = {
    submission_id: 'submission-1',
    query_id: 'caller-query',
  };

  const first = await endpoint(input, context);
  const replay = await endpoint(input, context);

  assert.equal(first.inquiry_id, 'inquiry-1');
  assert.equal(first.publication.publication_state, 'delivered');
  assert.equal(replay.replayed, true);
  assert.equal(replay.publication.publication_state, 'delivered');
  assert.equal(queryAnswers.length, 1);
  assert.equal(queryAnswers[0].web_app_query_id, 'verified-query');
  assert.equal(queryAnswers[0].result.id, 'inquiry-1');
  assert.deepEqual(sentMessages.map(({ chat_id }) => chat_id), [9001]);
  assert.equal(deliveries.get('web_app_result:inquiry-1:1001').attempt_count, 1);
  assert.equal(deliveries.get('admin_notification:inquiry-1:9001').attempt_count, 1);
});
