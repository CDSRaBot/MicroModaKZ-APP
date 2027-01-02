import test from 'node:test';
import assert from 'node:assert/strict';

import { createFixtureClient, fixtureProducts } from '../../src/api/fixtures.ts';

test('demo inquiry uses its own idempotency key and confirms chat publication', async () => {
  const client = createFixtureClient({ checkoutMode: 'inquiry' });
  const product = fixtureProducts[0];
  await client.addToCart(product.id, 2, 'ru');

  const request = { submission_id: 'demo-inquiry-1', language: 'ru' };
  const inquiry = await client.createInquiry(request);

  assert.equal(inquiry.status, 'open');
  assert.equal(inquiry.items[0].quantity, 2);
  assert.equal(inquiry.total_kzt, product.price_kzt * 2);
  assert.equal(inquiry.publication.publication_state, 'delivered');
  const replay = await client.createInquiry(request);
  assert.equal(replay.inquiry_id, inquiry.inquiry_id);
  assert.equal(replay.replayed, true);
});

test('demo inquiry blocks another submission while an inquiry is active', async () => {
  const client = createFixtureClient({ checkoutMode: 'inquiry' });
  await client.addToCart(fixtureProducts[0].id, 1, 'ru');
  await client.createInquiry({ submission_id: 'demo-inquiry-1', language: 'ru' });

  await assert.rejects(
    client.createInquiry({ submission_id: 'demo-inquiry-2', language: 'ru' }),
    (error) => error.code === 'ACTIVE_INQUIRY',
  );
});

test('demo order confirmation uses the cart snapshot and replays by submission ID', async () => {
  const client = createFixtureClient();
  const product = fixtureProducts[0];
  await client.addToCart(product.id, 2, 'ru');
  const input = {
    submission_id: 'demo-submission-1',
    phone: '+77001234567',
    phone_consent: { confirmed: true, source: 'explicit' },
    fulfilment: { type: 'delivery', address: 'Алматы, Абая 10', comment: 'Домофон 12' },
    language: 'ru',
  };

  const confirmation = await client.createOrder(input);
  assert.equal(confirmation.status, 'created');
  assert.equal(confirmation.items[0].quantity, 2);
  assert.equal(confirmation.total_kzt, product.price_kzt * 2);
  assert.deepEqual(confirmation.fulfilment, input.fulfilment);

  await client.updateCart(product.id, 1, 'ru');
  const replay = await client.createOrder(input);
  assert.deepEqual(replay, confirmation);
});
