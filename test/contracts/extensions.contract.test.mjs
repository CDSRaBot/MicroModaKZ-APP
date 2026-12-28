import test from 'node:test';
import assert from 'node:assert/strict';

const paymentStatuses = new Set([
  'not_required',
  'pending',
  'paid',
  'failed',
  'unknown',
]);
const processStatuses = new Set(['accepted', 'completed', 'failed', 'unknown']);
const errorCategories = new Set([
  'validation',
  'authentication',
  'declined',
  'transient',
  'conflict',
  'unknown',
  'permanent',
]);

const snapshot = Object.freeze({
  order_id: 'order_public_001',
  submission_id: 'submission-001',
  status: 'created',
  currency: 'KZT',
  total_kzt: 3000,
  items: Object.freeze([
    Object.freeze({
      product_id: '2000000000008',
      quantity: 2,
      unit_price_kzt: 1500,
      line_total_kzt: 3000,
    }),
  ]),
  fulfilment: Object.freeze({ type: 'pickup' }),
});

function assertError(error, requireRetryable = true) {
  assert.ok(error && typeof error === 'object');
  assert.ok(errorCategories.has(error.category));
  assert.match(error.code, /^[A-Z][A-Z0-9_]+$/);
  if (requireRetryable) {
    assert.equal(typeof error.retryable, 'boolean');
  }
}

function assertPaymentResult(result) {
  assert.equal(result.contract_version, 'payment-provider.v1');
  assert.equal(typeof result.operation_id, 'string');
  assert.ok(paymentStatuses.has(result.status));
  assert.ok(result.provider_reference === null ||
    (typeof result.provider_reference === 'string' &&
      result.provider_reference.length > 0));
  assert.ok(result.error === null || typeof result.error === 'object');
  if (result.error) assertError(result.error);
  if (['pending', 'paid'].includes(result.status)) {
    assert.equal(typeof result.provider_reference, 'string');
  }
  if (result.status === 'not_required') {
    assert.equal(result.provider_reference, null);
    assert.equal(result.error, null);
  }
}

function assertProcessResult(result) {
  assert.equal(result.contract_version, 'order-post-processor.v1');
  assert.equal(typeof result.event_id, 'string');
  assert.ok(processStatuses.has(result.status));
  assert.equal(typeof result.retryable, 'boolean');
  assert.ok(result.error === null || typeof result.error === 'object');
  if (result.error) assertError(result.error, false);
  if (['completed', 'failed'].includes(result.status)) {
    assert.equal(result.retryable, false);
  }
}

test('payment v1 input and results have stable, provider-neutral shapes', () => {
  const input = {
    contract_version: 'payment-provider.v1',
    operation_id: 'payop_01H',
    idempotency_key: 'order_public_001:initiate',
    order_snapshot: snapshot,
  };
  assert.equal(input.order_snapshot.currency, 'KZT');
  assertPaymentResult({
    contract_version: 'payment-provider.v1',
    operation_id: input.operation_id,
    status: 'pending',
    provider_reference: 'pay_123',
    error: null,
  });
});

test('payment results distinguish unknown outcomes from definitive failures', () => {
  assertPaymentResult({
    contract_version: 'payment-provider.v1',
    operation_id: 'payop_01H',
    status: 'unknown',
    provider_reference: null,
    error: {
      category: 'unknown',
      code: 'PROVIDER_TIMEOUT',
      retryable: true,
    },
  });
  assertPaymentResult({
    contract_version: 'payment-provider.v1',
    operation_id: 'payop_01H',
    status: 'failed',
    provider_reference: 'pay_123',
    error: { category: 'declined', code: 'CARD_DECLINED', retryable: false },
  });
});

test('post-processor v1 result shape makes retry and unknown explicit', () => {
  assertProcessResult({
    contract_version: 'order-post-processor.v1',
    event_id: 'evt_01H',
    status: 'accepted',
    retryable: true,
    error: null,
  });
  assertProcessResult({
    contract_version: 'order-post-processor.v1',
    event_id: 'evt_01H',
    status: 'unknown',
    retryable: true,
    error: { category: 'transient', code: 'PROCESSOR_TIMEOUT' },
  });
});

test('extension inputs are immutable snapshots and carry no mutation authority', () => {
  assert.equal(Object.isFrozen(snapshot), true);
  assert.equal(Object.isFrozen(snapshot.items), true);
  assert.equal(Object.hasOwn(snapshot, 'customer_id'), false);
  assert.equal(Object.hasOwn(snapshot, 'cart'), false);
  assert.equal(Object.hasOwn(snapshot, 'database'), false);
});

test('terminal outcomes cannot be marked retryable', () => {
  assert.throws(() => assertProcessResult({
    contract_version: 'order-post-processor.v1',
    event_id: 'evt_01H',
    status: 'completed',
    retryable: true,
    error: null,
  }));
});
