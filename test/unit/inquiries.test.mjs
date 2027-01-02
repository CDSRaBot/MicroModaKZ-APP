import test from 'node:test';
import assert from 'node:assert/strict';

import {
  closeInquiry,
  createInquiryService,
  getInquiryMode,
  submitInquiry,
} from '../../tgcloud/lib/inquiries.js';

const telegramId = 1001;
const productId = '2000000000008';
const now = new Date('2027-01-02T03:04:05.000Z');

function createRepository({ enabled = true, items = [{ product_id: productId, quantity: 2 }] } = {}) {
  const state = {
    setting: enabled ? { key: 'inquiry_mode', value: true } : null,
    customer: { id: 7, telegram_id: telegramId },
    administrator: { telegram_id: 9001, is_active: true },
    cart: { id: 9, customer_id: 7 },
    cartItems: items,
    products: [{
      id: productId,
      name: 'Shirt',
      attributes: { size: 'M' },
      price_kzt: 1500,
      is_published: true,
      availability_status: 'in_stock',
    }],
    inquiries: [],
    threads: new Map(),
  };

  const repository = {
    state,
    async findStoreSetting(key) {
      return state.setting?.key === key ? state.setting : null;
    },
    async upsertStoreSetting(row) {
      state.setting = { ...row };
      return state.setting;
    },
    async findAdministratorByTelegramId(id) {
      return state.administrator?.telegram_id === id ? state.administrator : null;
    },
    async findCustomerByTelegramId(id) {
      return state.customer?.telegram_id === id ? state.customer : null;
    },
    async findCartByCustomerId(id) {
      return state.cart?.customer_id === id ? state.cart : null;
    },
    async findCartItemsByCartId(id) {
      return state.cart?.id === id ? state.cartItems : [];
    },
    async findProductById(id) {
      return state.products.find((product) => product.id === id) ?? null;
    },
    async findInquiryByCustomerSubmission(customerId, submissionId) {
      return state.inquiries.find((inquiry) =>
        inquiry.customer_id === customerId && inquiry.submission_id === submissionId) ?? null;
    },
    async findInquiryById(id) {
      return state.inquiries.find((inquiry) => inquiry.inquiry_id === id) ?? null;
    },
    async findInquiryThreadByCustomerId(id) {
      return state.threads.get(id) ?? null;
    },
    async insertInquiry(row) {
      if (state.inquiries.some((inquiry) =>
        inquiry.customer_id === row.customer_id && inquiry.submission_id === row.submission_id)) {
        const error = new Error('unique constraint failed');
        error.code = 'UNIQUE_CONSTRAINT';
        throw error;
      }
      const inquiry = { ...row };
      state.inquiries.push(inquiry);
      return inquiry;
    },
    async claimActiveThread(customerId, inquiryId, updatedAt) {
      const thread = state.threads.get(customerId);
      if (thread && thread.status === 'open' && thread.inquiry_id !== inquiryId) return false;
      state.threads.set(customerId, {
        customer_id: customerId,
        inquiry_id: inquiryId,
        status: 'open',
        updated_at: updatedAt,
      });
      return true;
    },
    async releaseActiveThread(customerId, inquiryId, updatedAt) {
      const thread = state.threads.get(customerId);
      if (!thread || thread.status !== 'open' || thread.inquiry_id !== inquiryId) return false;
      state.threads.set(customerId, {
        customer_id: customerId,
        inquiry_id: null,
        status: 'closed',
        updated_at: updatedAt,
      });
      return true;
    },
    async deleteInquiry(id) {
      const index = state.inquiries.findIndex((inquiry) => inquiry.inquiry_id === id);
      if (index < 0) return false;
      state.inquiries.splice(index, 1);
      return true;
    },
    async markInquiryClosed(id, actorId, closedAt) {
      const inquiry = state.inquiries.find((row) => row.inquiry_id === id && row.status === 'open');
      if (!inquiry) return null;
      Object.assign(inquiry, {
        status: 'closed',
        closed_at: closedAt,
        closed_by_telegram_id: actorId,
      });
      return inquiry;
    },
  };
  return repository;
}

function options(id = 'inquiry-1') {
  return { now, idFactory: () => id };
}

test('inquiry mode is disabled when the store setting does not exist', async () => {
  assert.equal(await getInquiryMode(createRepository({ enabled: false })), false);
});

test('submission stores a server-priced snapshot and claims the customer thread', async () => {
  const repository = createRepository();

  const result = await submitInquiry(repository, telegramId, { submission_id: 'submission-1' }, options());

  assert.equal(result.inquiry_id, 'inquiry-1');
  assert.equal(result.status, 'open');
  assert.equal(result.total_kzt, 3000);
  assert.equal(result.items[0].unit_price_kzt, 1500);
  assert.equal(result.items[0].line_total_kzt, 3000);
  assert.deepEqual(result.items[0].attributes, { size: 'M' });
  assert.equal(result.replayed, false);
  assert.equal(repository.state.threads.get(7).inquiry_id, result.inquiry_id);
});

test('submission refuses unverified customer input, disabled mode, empty carts, and unavailable products', async () => {
  const repository = createRepository();
  await assert.rejects(submitInquiry(repository, telegramId, {
    submission_id: 'submission-1',
    customer_id: 7,
  }), { code: 'INVALID_INPUT' });
  await assert.rejects(submitInquiry(repository, 9999, { submission_id: 'submission-2' }), {
    code: 'CUSTOMER_NOT_FOUND',
  });
  await assert.rejects(submitInquiry(createRepository({ enabled: false }), telegramId, {
    submission_id: 'submission-3',
  }), { code: 'INQUIRY_MODE_DISABLED' });
  await assert.rejects(submitInquiry(createRepository({ items: [] }), telegramId, {
    submission_id: 'submission-4',
  }), { code: 'EMPTY_CART' });

  const unavailable = createRepository();
  unavailable.state.products[0].is_published = false;
  await assert.rejects(submitInquiry(unavailable, telegramId, {
    submission_id: 'submission-5',
  }), { code: 'PRODUCT_UNAVAILABLE' });
});

test('same submission replays the original inquiry before checking mode or current cart', async () => {
  const repository = createRepository();
  const service = createInquiryService(repository, options());
  const first = await service.submit(telegramId, { submission_id: 'submission-1' });
  repository.state.setting.value = false;
  repository.state.cartItems = [];
  repository.state.products[0].is_published = false;

  const replay = await service.submit(telegramId, { submission_id: 'submission-1' });

  assert.equal(replay.inquiry_id, first.inquiry_id);
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.items, first.items);
  assert.equal(repository.state.inquiries.length, 1);
});

test('simultaneous matching submissions converge on one inquiry and one active thread', async () => {
  const repository = createRepository();
  let nextId = 0;
  const service = createInquiryService(repository, {
    now,
    idFactory: () => `inquiry-${++nextId}`,
  });

  const results = await Promise.all([
    service.submit(telegramId, { submission_id: 'same-submission' }),
    service.submit(telegramId, { submission_id: 'same-submission' }),
  ]);

  assert.equal(results[0].inquiry_id, results[1].inquiry_id);
  assert.equal(repository.state.inquiries.length, 1);
  assert.equal(repository.state.threads.get(7).status, 'open');
});

test('a concurrent different submission cannot claim a second active thread', async () => {
  const repository = createRepository();
  let nextId = 0;
  const service = createInquiryService(repository, {
    now,
    idFactory: () => `inquiry-${++nextId}`,
  });

  const results = await Promise.allSettled([
    service.submit(telegramId, { submission_id: 'submission-a' }),
    service.submit(telegramId, { submission_id: 'submission-b' }),
  ]);

  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.find((result) => result.status === 'rejected').reason.code, 'ACTIVE_INQUIRY');
  assert.equal(repository.state.inquiries.length, 1);
  assert.equal(repository.state.threads.get(7).status, 'open');
});

test('customer and active administrator can close an inquiry and release its thread', async () => {
  const repository = createRepository();
  const created = await submitInquiry(repository, telegramId, { submission_id: 'submission-1' }, options());

  await assert.rejects(closeInquiry(repository, 9999, created.inquiry_id, 'customer', { now }), {
    code: 'CUSTOMER_NOT_FOUND',
  });
  const closed = await closeInquiry(repository, telegramId, created.inquiry_id, 'customer', { now });
  assert.equal(closed.status, 'closed');
  assert.equal(repository.state.threads.get(7).status, 'closed');
  assert.equal(repository.state.threads.get(7).inquiry_id, null);

  const reopened = await submitInquiry(
    repository,
    telegramId,
    { submission_id: 'submission-2' },
    options('inquiry-2'),
  );
  assert.equal(reopened.status, 'open');
  const adminClosed = await closeInquiry(repository, 9001, reopened.inquiry_id, 'admin', { now });
  assert.equal(adminClosed.closed_by_telegram_id, 9001);
  assert.equal(repository.state.threads.get(7).status, 'closed');
});

test('a close retry releases the active thread after the inquiry update committed first', async () => {
  const repository = createRepository();
  const created = await submitInquiry(repository, telegramId, { submission_id: 'submission-1' }, options());
  const releaseActiveThread = repository.releaseActiveThread;
  let releaseAttempts = 0;
  repository.releaseActiveThread = async (...args) => {
    releaseAttempts += 1;
    if (releaseAttempts === 1) throw new Error('thread store unavailable');
    return releaseActiveThread(...args);
  };

  await assert.rejects(
    closeInquiry(repository, telegramId, created.inquiry_id, 'customer', { now }),
    /thread store unavailable/u,
  );
  assert.equal(repository.state.inquiries[0].status, 'closed');
  assert.equal(repository.state.threads.get(7).status, 'open');

  const retried = await closeInquiry(repository, telegramId, created.inquiry_id, 'customer', { now });
  assert.equal(retried.status, 'closed');
  assert.equal(repository.state.threads.get(7).status, 'closed');
  assert.equal(repository.state.threads.get(7).inquiry_id, null);

  const next = await submitInquiry(
    repository,
    telegramId,
    { submission_id: 'submission-2' },
    options('inquiry-2'),
  );
  assert.equal(next.inquiry_id, 'inquiry-2');
  assert.equal(repository.state.inquiries.filter((inquiry) => inquiry.status === 'open').length, 1);
});

test('an active-inquiry lookup recovers a closed record with a stale thread pointer', async () => {
  const repository = createRepository();
  const created = await submitInquiry(repository, telegramId, { submission_id: 'submission-1' }, options());
  const releaseActiveThread = repository.releaseActiveThread;
  let releaseAttempts = 0;
  repository.releaseActiveThread = async (...args) => {
    releaseAttempts += 1;
    if (releaseAttempts === 1) return false;
    return releaseActiveThread(...args);
  };

  await assert.rejects(
    closeInquiry(repository, telegramId, created.inquiry_id, 'customer', { now }),
    { code: 'INQUIRY_CLOSE_CONFLICT' },
  );
  assert.equal(repository.state.inquiries[0].status, 'closed');
  assert.equal(repository.state.threads.get(7).status, 'open');

  const next = await submitInquiry(
    repository,
    telegramId,
    { submission_id: 'submission-2' },
    options('inquiry-2'),
  );
  assert.equal(next.inquiry_id, 'inquiry-2');
  assert.equal(repository.state.threads.get(7).inquiry_id, 'inquiry-2');
  assert.equal(repository.state.inquiries.filter((inquiry) => inquiry.status === 'open').length, 1);
});
