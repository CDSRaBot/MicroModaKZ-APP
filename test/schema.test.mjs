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
});
