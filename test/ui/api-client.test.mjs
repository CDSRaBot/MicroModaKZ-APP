import test from 'node:test';
import assert from 'node:assert/strict';

import { createApiClient, UiApiError } from '../../src/api/client.ts';

test('maps catalog and cart actions to existing endpoint payloads', async () => {
  const calls = [];
  const client = createApiClient(async (name, input) => {
    calls.push({ name, input });
    return name === 'catalog'
      ? { products: [], language: 'ru' }
      : { items: [], total_kzt: 0 };
  });

  test('maps order submission to the existing orders endpoint without client identity', async () => {
    const calls = [];
    const client = createApiClient(async (name, input) => {
      calls.push({ name, input });
      return {
        order_id: 'order-123',
        status: 'created',
        items: [],
        total_kzt: 0,
        fulfilment: { type: 'pickup', address: null, comment: null },
        submission_id: 'submission-123',
      };
    });
    const request = {
      submission_id: 'submission-123',
      phone: '+77001234567',
      phone_consent: { confirmed: true, source: 'explicit' },
      fulfilment: { type: 'pickup', address: null, comment: null },
      language: 'ru',
    };

    const confirmation = await client.createOrder(request);
    assert.equal(confirmation.order_id, 'order-123');
    assert.deepEqual(calls, [{ name: 'orders', input: request }]);
    assert.equal('telegram_id' in calls[0].input, false);
    assert.equal('initData' in calls[0].input, false);
  });

  await client.getCatalog('ru');
  await client.getCart('ru');
  await client.addToCart('2000000000008', 1, 'ru');
  await client.updateCart('2000000000008', 2, 'ru');
  await client.removeFromCart('2000000000008', 'ru');

  assert.deepEqual(calls, [
    { name: 'catalog', input: { availability: 'all', language: 'ru' } },
    { name: 'cart', input: { operation: 'get', language: 'ru' } },
    { name: 'cart', input: { operation: 'add', product_id: '2000000000008', quantity: 1, language: 'ru' } },
    { name: 'cart', input: { operation: 'update', product_id: '2000000000008', quantity: 2, language: 'ru' } },
    { name: 'cart', input: { operation: 'remove', product_id: '2000000000008', language: 'ru' } },
  ]);
});

test('normalizes endpoint error codes and fields without exposing unknown errors', async () => {
  const client = createApiClient(async () => {
    throw { code: 'INVALID_QUANTITY', description: 'Check quantity.', parameters: { field: 'quantity' } };
  });
  await assert.rejects(client.getCart('ru'), (error) => {
    assert.ok(error instanceof UiApiError);
    assert.equal(error.code, 'INVALID_QUANTITY');
    assert.equal(error.field, 'quantity');
    assert.equal(error.message, 'Check quantity.');
    return true;
  });

  const hostError = createApiClient(async () => {
    throw {
      type: 'ENDPOINT_ERROR',
      message: 'Quantity is invalid.',
      parameters: { code: 'INVALID_QUANTITY', field: 'quantity' },
    };
  });
  await assert.rejects(hostError.getCart('ru'), (error) => {
    assert.ok(error instanceof UiApiError);
    assert.equal(error.code, 'INVALID_QUANTITY');
    assert.equal(error.field, 'quantity');
    assert.equal(error.message, 'Quantity is invalid.');
    return true;
  });

  const unknown = createApiClient(async () => {
    throw new Error('private host details');
  });
  await assert.rejects(unknown.getCart('ru'), (error) => {
    assert.ok(error instanceof UiApiError);
    assert.equal(error.message, 'Request failed');
    assert.equal(error.message.includes('private host details'), false);
    return true;
  });
});
