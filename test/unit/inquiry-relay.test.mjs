import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isInquiryRelayCandidate,
  relayInquiryMessage,
} from '../../tgcloud/lib/inquiry-relay.js';

const inquiry = {
  inquiry_id: 'inquiry-1',
  customer_id: 7,
  status: 'open',
};
const customer = {
  id: 7,
  telegram_id: 1001,
};
const activeAdministrators = [
  { telegram_id: 2001, is_active: true },
  { telegram_id: 2002, is_active: true },
  { telegram_id: 2003, is_active: false },
];

function createRepository() {
  const state = {
    inquiry: { ...inquiry },
    thread: { customer_id: customer.id, inquiry_id: inquiry.inquiry_id, status: 'open' },
    deliveries: new Map(),
    administrators: new Map([
      [2001, activeAdministrators[0]],
      [2002, activeAdministrators[1]],
      [2003, activeAdministrators[2]],
    ]),
  };
  const repository = {
    state,
    async findCustomerByTelegramId(id) { return id === customer.telegram_id ? customer : null; },
    async findCustomerById(id) { return id === customer.id ? customer : null; },
    async findAdministratorByTelegramId(id) { return state.administrators.get(id) ?? null; },
    async findActiveAdministrators() { return activeAdministrators; },
    async findInquiryThreadByCustomerId(id) { return id === customer.id ? state.thread : null; },
    async findInquiryById(id) { return id === state.inquiry.inquiry_id ? state.inquiry : null; },
    async findInquiryDeliveryByMessageId(messageId, recipientId) {
      return [...state.deliveries.values()].find((delivery) =>
        delivery.kind === 'admin_notification'
        && delivery.status === 'delivered'
        && delivery.telegram_message_id === messageId
        && delivery.recipient_telegram_id === recipientId) ?? null;
    },
    async findInquiryDeliveryByKey(key) { return state.deliveries.get(key) ?? null; },
    async insertInquiryDelivery(row) {
      if (state.deliveries.has(row.delivery_key)) return null;
      const saved = { ...row };
      state.deliveries.set(row.delivery_key, saved);
      return saved;
    },
    async claimInquiryDelivery(key, expectedStatus, expectedAttemptCount, now) {
      const current = state.deliveries.get(key);
      if (!current
        || current.status !== expectedStatus
        || current.attempt_count !== expectedAttemptCount) return false;
      state.deliveries.set(key, {
        ...current,
        status: 'in_flight',
        attempt_count: expectedAttemptCount + 1,
        updated_at: now,
      });
      return true;
    },
    async updateInquiryDelivery(key, expectedAttemptCount, changes) {
      const current = state.deliveries.get(key);
      if (!current
        || current.status !== 'in_flight'
        || current.attempt_count !== expectedAttemptCount) return false;
      Object.assign(current, changes);
      return true;
    },
  };
  return repository;
}

function customerMessage(overrides = {}) {
  return {
    message_id: 50,
    from: { id: customer.telegram_id, language_code: 'en' },
    chat: { id: customer.telegram_id, type: 'private' },
    text: 'private customer message',
    ...overrides,
  };
}

function apiStub({ failRecipient } = {}) {
  const tags = [];
  const copies = [];
  return {
    tags,
    copies,
    async sendMessage(payload) {
      tags.push(payload);
      return { message_id: 3000 + tags.length };
    },
    async copyMessage(payload) {
      copies.push(payload);
      if (payload.chat_id === failRecipient) {
        const error = new Error('do not persist this Bot API body');
        error.code = 403;
        throw error;
      }
      return { message_id: 4000 + copies.length };
    },
  };
}

test('accepts only private, identified, copyable messages with a source message ID', () => {
  assert.equal(isInquiryRelayCandidate(customerMessage()), true);
  assert.equal(isInquiryRelayCandidate(customerMessage({ message_id: 0 })), false);
  assert.equal(isInquiryRelayCandidate(customerMessage({
    chat: { id: -10, type: 'group' },
  })), false);
  assert.equal(isInquiryRelayCandidate(customerMessage({ from: { id: 9999 } })), false);
  assert.equal(isInquiryRelayCandidate(customerMessage({ text: undefined })), false);
});

test('routes customer messages to active admins, tags the inquiry, and stores no body', async () => {
  const repository = createRepository();
  const api = apiStub();
  const result = await relayInquiryMessage({
    api,
    repository,
    message: customerMessage(),
    now: new Date('2027-01-02T00:00:00Z'),
  });

  assert.deepEqual(result, {
    handled: true,
    inquiry_id: 'inquiry-1',
    direction: 'customer_to_administrators',
    deliveries: { attempted: 2, delivered: 2, failed: 0, unknown: 0, skipped: 0 },
  });
  assert.deepEqual(api.copies.map((copy) => copy.chat_id), [2001, 2002]);
  assert.ok(api.copies.every((copy) =>
    copy.from_chat_id === customer.telegram_id && copy.message_id === 50));
  assert.ok(api.tags.every((tag) => tag.text === 'Inquiry ID: inquiry-1'));
  assert.deepEqual(
    [...repository.state.deliveries.values()].map(({ delivery_key, kind, recipient_telegram_id }) => ({
      delivery_key,
      kind,
      recipient_telegram_id,
    })),
    [
      {
        delivery_key: 'relayed_message:inquiry-1:1001:50:2001',
        kind: 'relayed_message',
        recipient_telegram_id: 2001,
      },
      {
        delivery_key: 'relayed_message:inquiry-1:1001:50:2002',
        kind: 'relayed_message',
        recipient_telegram_id: 2002,
      },
    ],
  );
  assert.equal(JSON.stringify([...repository.state.deliveries.values()]).includes('private customer message'), false);
});

test('deduplicates replayed source messages without copying twice', async () => {
  const repository = createRepository();
  const api = apiStub();
  const args = { api, repository, message: customerMessage() };
  const first = await relayInquiryMessage(args);
  const replay = await relayInquiryMessage(args);

  assert.equal(first.deliveries.delivered, 2);
  assert.deepEqual(replay.deliveries, {
    attempted: 0,
    delivered: 2,
    failed: 0,
    unknown: 0,
    skipped: 2,
  });
  assert.equal(api.copies.length, 2);
  assert.equal(api.tags.length, 2);
});

test('retries the same source message after a definite rate-limit failure without repeating delivered copies', async () => {
  const repository = createRepository();
  const copies = [];
  const tags = [];
  let firstRecipientAttempt = true;
  const api = {
    async sendMessage(payload) { tags.push(payload); },
    async copyMessage(payload) {
      copies.push(payload);
      if (payload.chat_id === 2001 && firstRecipientAttempt) {
        firstRecipientAttempt = false;
        const error = new Error('rate limited');
        error.code = 429;
        throw error;
      }
      return { message_id: 5000 + copies.length };
    },
  };
  const args = { api, repository, message: customerMessage() };

  const first = await relayInquiryMessage(args);
  const replay = await relayInquiryMessage(args);

  assert.deepEqual(first.deliveries, {
    attempted: 2,
    delivered: 1,
    failed: 1,
    unknown: 0,
    skipped: 0,
  });
  assert.deepEqual(replay.deliveries, {
    attempted: 1,
    delivered: 2,
    failed: 0,
    unknown: 0,
    skipped: 1,
  });
  assert.equal(tags.length, 3);
  assert.equal(copies.length, 3);
  assert.equal(repository.state.deliveries.get('relayed_message:inquiry-1:1001:50:2001').status, 'delivered');
});

test('routes only replies to a delivered notification owned by the active administrator', async () => {
  const repository = createRepository();
  repository.state.deliveries.set('admin_notification:inquiry-1:2001', {
    delivery_key: 'admin_notification:inquiry-1:2001',
    inquiry_id: 'inquiry-1',
    kind: 'admin_notification',
    recipient_telegram_id: 2001,
    telegram_message_id: 9001,
    status: 'delivered',
    attempt_count: 1,
  });
  const api = apiStub();
  const adminReply = {
    message_id: 60,
    from: { id: 2001, language_code: 'en' },
    chat: { id: 2001, type: 'private' },
    reply_to_message: { message_id: 9001 },
    text: 'private administrator reply',
  };

  const result = await relayInquiryMessage({ api, repository, message: adminReply });

  assert.deepEqual(result, {
    handled: true,
    inquiry_id: 'inquiry-1',
    direction: 'administrator_to_customer',
    deliveries: { attempted: 1, delivered: 1, failed: 0, unknown: 0, skipped: 0 },
  });
  assert.deepEqual(api.copies, [{
    chat_id: customer.telegram_id,
    from_chat_id: 2001,
    message_id: 60,
  }]);
  assert.equal(api.tags[0].chat_id, customer.telegram_id);
  assert.equal(repository.state.deliveries.get('relayed_message:inquiry-1:2001:60:1001').telegram_message_id, 4001);
  assert.equal(JSON.stringify([...repository.state.deliveries.values()]).includes('private administrator reply'), false);
});

test('refuses replies from an inactive or different administrator', async () => {
  const repository = createRepository();
  repository.state.deliveries.set('admin_notification:inquiry-1:2001', {
    delivery_key: 'admin_notification:inquiry-1:2001',
    inquiry_id: 'inquiry-1',
    kind: 'admin_notification',
    recipient_telegram_id: 2001,
    telegram_message_id: 9001,
    status: 'delivered',
    attempt_count: 1,
  });
  const api = apiStub();
  const message = {
    message_id: 61,
    from: { id: 2003, language_code: 'en' },
    chat: { id: 2003, type: 'private' },
    reply_to_message: { message_id: 9001 },
    text: 'must not be forwarded',
  };

  const result = await relayInquiryMessage({ api, repository, message });

  assert.deepEqual(result, { handled: false, code: 'NO_ACTIVE_INQUIRY' });
  assert.equal(api.copies.length, 0);
  assert.equal(repository.state.deliveries.size, 1);
});

test('does not relay messages for closed inquiries and independently records recipient failure', async () => {
  const repository = createRepository();
  const api = apiStub({ failRecipient: 2001 });
  const partial = await relayInquiryMessage({
    api,
    repository,
    message: customerMessage(),
  });

  assert.deepEqual(partial.deliveries, {
    attempted: 2,
    delivered: 1,
    failed: 1,
    unknown: 0,
    skipped: 0,
  });
  assert.equal(repository.state.deliveries.get('relayed_message:inquiry-1:1001:50:2001').last_error, 'BOT_API_FORBIDDEN');
  assert.equal(repository.state.deliveries.get('relayed_message:inquiry-1:1001:50:2002').status, 'delivered');

  repository.state.inquiry.status = 'closed';
  const closed = await relayInquiryMessage({
    api,
    repository,
    message: customerMessage({ message_id: 51 }),
  });
  assert.deepEqual(closed, { handled: false, code: 'NO_ACTIVE_INQUIRY' });
});

test('rechecks inquiry status before external relay side effects', async () => {
  const repository = createRepository();
  const findInquiry = repository.findInquiryById;
  let reads = 0;
  repository.findInquiryById = async (id) => {
    reads += 1;
    return reads === 1 ? findInquiry(id) : { ...inquiry, status: 'closed' };
  };
  const api = apiStub();

  const result = await relayInquiryMessage({
    api,
    repository,
    message: customerMessage(),
  });

  assert.equal(result.deliveries.failed, 2);
  assert.equal(api.tags.length, 0);
  assert.equal(api.copies.length, 0);
  assert.ok([...repository.state.deliveries.values()].every((delivery) =>
    delivery.last_error === 'INQUIRY_CLOSED_BEFORE_RELAY'));
});
