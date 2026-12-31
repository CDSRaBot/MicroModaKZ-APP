import test from 'node:test';
import assert from 'node:assert/strict';

import { renderOrderNotification } from '../../tgcloud/lib/notifications.js';

function fixture() {
  return {
    order: {
      order_id: 'ord-notification-1',
      status: 'created',
      fulfilment_type: 'delivery',
      delivery_address: 'Abay 1',
      delivery_comment: 'Call on arrival',
      total_kzt: 3400,
      items_snapshot: [{
        product_id: '2000000000008',
        name: 'Dress',
        attributes: { size: 'M' },
        quantity: 2,
        unit_price_kzt: 1700,
        line_total_kzt: 3400,
      }],
    },
    customer: { telegram_id: 2001, phone: '+77001234567', language: 'ru' },
  };
}

test('renders the immutable order snapshot for every supported locale', () => {
  for (const language of ['kk', 'ru', 'en']) {
    const fixtureValue = fixture();
    const before = structuredClone(fixtureValue.order);
    const output = renderOrderNotification({ ...fixtureValue, language });
    assert.match(output, /ord-notification-1/u);
    assert.match(output, /Dress/u);
    assert.match(output.replace(/\s/gu, ''), /3[,.]?400/u);
    assert.match(output, /\+77001234567/u);
    assert.match(output, /Abay 1/u);
    assert.notEqual(output, '');
    assert.deepEqual(fixtureValue.order, before);
  }
});

test('renders pickup without an address and excludes unrelated customer data', () => {
  const value = fixture();
  value.order.fulfilment_type = 'pickup';
  delete value.order.delivery_address;
  value.customer.display_name = 'Customer secret';
  const output = renderOrderNotification({ ...value, language: 'en' });
  assert.match(output, /Pickup/u);
  assert.doesNotMatch(output, /Address/u);
  assert.match(output, /Customer secret/u);
  assert.match(output, /Customer:/u);
});

test('rejects incomplete notification data instead of producing a misleading message', async () => {
  const value = fixture();
  await assert.rejects(
    async () => renderOrderNotification({
      ...value,
      order: { ...value.order, items_snapshot: [] },
    }),
    { code: 'INVALID_NOTIFICATION_DATA' },
  );
});
