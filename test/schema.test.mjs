import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const schema = await readFile(new URL('../tgcloud/schema.js', import.meta.url), 'utf8');

test('schema declares the shopping-flow tables and critical constraints', () => {
  for (const table of [
    'customers',
    'administrators',
    'products',
    'carts',
    'cart_items',
    'orders',
    'order_status_history',
    'notification_deliveries',
  ]) {
    assert.match(schema, new RegExp(`export const ${table}\\s*=\\s*table\\('`));
  }

  assert.match(schema, /products_ean_check/);
  assert.match(schema, /CAST\(substr\(\$\{t\.id\}, 13, 1\) AS INTEGER\)/);
  assert.match(schema, /products_images_shape_check/);
  assert.match(schema, /json_type\(\$\{t\.images\}\) = 'array'/);
  assert.match(schema, /products_attributes_shape_check/);
  assert.match(schema, /json_type\(\$\{t\.attributes\}\) = 'object'/);
  assert.match(schema, /uniqueIndex\('uidx_orders_customer_submission'\)\.on\(t\.customer_id, t\.submission_id\)/);
});

test('schema declares inquiry settings, snapshots, active-thread guards, and delivery retries', () => {
  for (const table of [
    'store_settings',
    'cart_inquiries',
    'inquiry_threads',
    'inquiry_deliveries',
  ]) {
    assert.match(schema, new RegExp(`export const ${table}\\s*=\\s*table\\('`));
  }

  assert.match(schema, /store_settings_key_check/);
  assert.match(schema, /boolean\('value'\)\.notNull\(\)\.default\(false\)/);
  assert.match(schema, /uidx_cart_inquiries_customer_submission/);
  assert.match(schema, /cart_inquiries_items_snapshot_check/);
  assert.match(schema, /cart_inquiries_closure_check/);
  assert.match(schema, /inquiry_threads_pointer_check/);
  assert.match(schema, /inquiry_deliveries_kind_check/);
  assert.match(schema, /inquiry_deliveries_status_check/);
  assert.match(schema, /idx_inquiry_deliveries_retry/);
  assert.match(schema, /idx_inquiry_deliveries_reply/);

  const expectedColumns = {
    store_settings: ['key', 'value', 'updated_by_telegram_id', 'updated_at'],
    cart_inquiries: [
      'inquiry_id', 'customer_id', 'submission_id', 'items_snapshot', 'total_kzt',
      'status', 'created_at', 'closed_at', 'closed_by_telegram_id',
    ],
    inquiry_threads: ['customer_id', 'inquiry_id', 'status', 'updated_at'],
    inquiry_deliveries: [
      'delivery_key', 'inquiry_id', 'kind', 'recipient_telegram_id', 'source_chat_id',
      'source_message_id', 'telegram_message_id', 'status', 'attempt_count', 'last_error', 'updated_at',
    ],
  };
  for (const [table, columns] of Object.entries(expectedColumns)) {
    const start = schema.indexOf(`export const ${table} = table('`);
    const next = schema.indexOf('\nexport const ', start + 1);
    const definition = schema.slice(start, next < 0 ? undefined : next);
    for (const column of columns) {
      assert.match(definition, new RegExp(`\\b${column}:\\s*(?:text|integer|json|boolean|now)\\(`), `${table}.${column}`);
    }
  }

  for (const table of ['customers', 'administrators', 'products', 'carts', 'cart_items', 'orders']) {
    assert.match(schema, new RegExp(`export const ${table}\\s*=\\s*table\\('`));
  }
  assert.doesNotMatch(schema, /(?:references|foreignKey)\s*\(/u);
});
