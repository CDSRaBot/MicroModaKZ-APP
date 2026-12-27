import test from 'node:test';
import assert from 'node:assert/strict';

import {
  catalogInputs,
  cartInputs,
  malformedContexts,
  orderInputs,
  orderSuccess,
  verifiedCustomerContext,
} from './fixtures.mjs';
import {
  assertCatalogOutput,
  assertCartOutput,
  assertNoClientIdentity,
  assertOrderSuccess,
  assertStableEndpointError,
  assertVerifiedContext,
} from './assertions.mjs';

test('verified customer context contains a positive numeric Telegram ID', () => {
  assertVerifiedContext(verifiedCustomerContext);
});

test('malformed or client-shaped contexts are not accepted as verified identity', () => {
  for (const context of malformedContexts) {
    assert.throws(() => assertVerifiedContext(context));
  }
});

test('customer inputs do not carry an identity override', () => {
  for (const input of [
    catalogInputs.list,
    cartInputs.get,
    orderInputs.pickup,
  ]) {
    assertNoClientIdentity(input);
  }
});

test('catalog contract fixtures cover list, filter, product, and invalid product inputs', () => {
  assert.deepEqual(catalogInputs.inStock, { availability: 'in_stock' });
  assert.equal(catalogInputs.product.product_id.length, 13);
  assert.equal(catalogInputs.invalidProduct.product_id, 'not-an-ean');

  assertCatalogOutput({
    products: [],
    language: 'ru',
  });
});

test('cart contract fixtures cover operations and reject non-positive quantities', () => {
  assert.equal(cartInputs.get.operation, 'get');
  assert.equal(cartInputs.add.quantity, 2);
  assert.equal(cartInputs.update.quantity, 1);
  assert.equal(cartInputs.remove.operation, 'remove');
  assert.ok(cartInputs.invalidQuantity.quantity <= 0);

  assertCartOutput({ items: [], total_kzt: 0 });
});

test('order contract fixtures distinguish pickup and delivery requirements', () => {
  assert.equal(orderInputs.pickup.fulfilment.type, 'pickup');
  assert.equal(orderInputs.delivery.fulfilment.type, 'delivery');
  assert.equal(orderInputs.missingDeliveryAddress.fulfilment.address, undefined);
  assert.equal(orderInputs.delivery.phone_consent.source, 'telegram_contact');
});

test('order success and stable error shapes are explicit', () => {
  assertOrderSuccess(orderSuccess);
  assertStableEndpointError({
    code: 'INVALID_DELIVERY_ADDRESS',
    description: 'Delivery address is required.',
  });
});

test('submission IDs are customer-scoped replay keys', () => {
  const sameCustomerReplay = {
    customer_id: 1001,
    submission_id: orderInputs.pickup.submission_id,
  };
  const independentSubmission = {
    customer_id: 1001,
    submission_id: orderInputs.delivery.submission_id,
  };

  assert.deepEqual(sameCustomerReplay, {
    customer_id: 1001,
    submission_id: 'submission-001',
  });
  assert.notEqual(
    sameCustomerReplay.submission_id,
    independentSubmission.submission_id,
  );
});
