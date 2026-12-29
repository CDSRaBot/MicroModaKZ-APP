import test from 'node:test';
import assert from 'node:assert/strict';

import { CatalogError, createCatalogAdminService } from '../../tgcloud/lib/catalog.js';
import { parseAdminCommand, parseCatalogCommand } from '../../tgcloud/lib/catalog-commands.js';

const product = {
  id: '2000000000008',
  name: 'Dress',
  description: null,
  images: [{ storage_key: 'catalog/dress.webp', mime_type: 'image/webp', width: 100, height: 100, file_id: 'f1' }],
  price_kzt: 12000,
  attributes: { size: 'M' },
  is_published: false,
  availability_status: 'in_stock',
};

function setup(rows = []) {
  const calls = [];
  const catalog = {
    async findProductById(id) { return rows.find((row) => row.id === id); },
    async insertProduct(value) { rows.push(value); calls.push(['insert', value]); return value; },
    async updateProduct(id, changes) {
      const row = rows.find((value) => value.id === id);
      Object.assign(row, changes);
      calls.push(['update', id, changes]);
      return row;
    },
  };
  return {
    calls,
    rows,
    service: createCatalogAdminService({
      catalogRepository: catalog,
      administratorRepository: { async findAdministratorByTelegramId(id) {
        return id === 1001 ? { telegram_id: id, is_active: true } : null;
      } },
      clock: () => '2026-12-28T00:00:00.000Z',
    }),
  };
}

test('catalog administration authorizes before create and stores validated external image metadata', async () => {
  const { service, rows } = setup();
  await assert.rejects(service.create(2002, product), (error) => error.code === 'ADMIN_NOT_AUTHORIZED');
  assert.equal(rows.length, 0);
  const result = await service.create(1001, product);
  assert.deepEqual(result, { ok: true, command: 'catalog.create', product_id: product.id, updated_at: '2026-12-28T00:00:00.000Z' });
  assert.deepEqual(rows[0].images, product.images);
});

test('edit cannot change product id and publish/hide are explicit state changes', async () => {
  const { service, rows } = setup([{ ...product }]);
  await assert.rejects(service.edit(1001, product.id, { id: '2000000000008', name: 'Other' }), (error) => error.code === 'INVALID_PRODUCT_DATA');
  await assert.rejects(service.edit(1001, product.id, { is_published: true }), (error) => error.code === 'INVALID_PRODUCT_DATA');
  await assert.rejects(service.edit(1001, product.id, {}), (error) => error.code === 'INVALID_PRODUCT_DATA');
  await service.edit(1001, product.id, { name: 'Updated' });
  assert.equal(rows[0].name, 'Updated');
  await service.publish(1001, product.id);
  assert.equal(rows[0].is_published, true);
  await service.hide(1001, product.id);
  assert.equal(rows[0].is_published, false);
});

test('invalid image sources and duplicate products are rejected without writes', async () => {
  const { service, calls } = setup([{ ...product }]);
  await assert.rejects(service.create(1001, { ...product, images: [{ url: 'http://bad', mime_type: 'image/webp', width: 1, height: 1 }] }), (error) => error.code === 'INVALID_PRODUCT_DATA');
  await assert.rejects(service.create(1001, product), (error) => error.code === 'PRODUCT_ALREADY_EXISTS');
  assert.equal(calls.length, 0);
});

test('handler command parser supports JSON and Telegram slash forms', () => {
  assert.deepEqual(parseCatalogCommand('/catalog publish 2000000000008'), {
    command: 'catalog.publish', product_id: '2000000000008',
  });
  assert.deepEqual(parseCatalogCommand('{"command":"catalog.hide","product_id":"2000000000008"}'), {
    command: 'catalog.hide', product_id: '2000000000008',
  });
  assert.equal(parseCatalogCommand('{"command":"order.status","order_id":"ord-1"}'), null);
  assert.equal(parseCatalogCommand('/catalog publish'), null);
  assert.equal(parseCatalogCommand('/status'), null);
});

test('administrator parser normalizes order status commands', () => {
  assert.deepEqual(parseAdminCommand('/order status ord-1 confirmed Payment received'), {
    command: 'order.status',
    order_id: 'ord-1',
    target_status: 'confirmed',
    reason: 'Payment received',
  });
  assert.deepEqual(parseAdminCommand('{"command":"order.status","order_id":" ord-2 ","target_status":"cancelled"}'), {
    command: 'order.status',
    order_id: 'ord-2',
    target_status: 'cancelled',
    reason: null,
  });
  assert.equal(parseAdminCommand('/order status ord-3 unknown'), null);
  assert.equal(parseAdminCommand('/order status ord-3'), null);
  assert.deepEqual(parseAdminCommand('/notification retry ord-2'), {
    command: 'notification.retry',
    order_id: 'ord-2',
  });
  assert.deepEqual(parseAdminCommand('{"command":"notification.retry"}'), {
    command: 'notification.retry',
    order_id: null,
  });
});
