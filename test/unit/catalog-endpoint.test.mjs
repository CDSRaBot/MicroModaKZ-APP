import test from 'node:test';
import assert from 'node:assert/strict';

import catalogEndpoint, { createCatalogEndpoint } from '../../tgcloud/endpoints/catalog.js';

const context = { initData: { user: { id: 1001, language_code: 'en' } } };
const visible = {
  id: '2000000000008', name: 'Dress', description: null, images: [], price_kzt: 12000,
  attributes: {}, is_published: true, availability_status: 'in_stock',
};

function endpoint(rows) {
  return createCatalogEndpoint({
    repository: {
      async findPublishedProducts({ availability }) {
        return rows.filter((row) => row.is_published && (availability === 'all' || row.availability_status === 'in_stock'));
      },
      async findPublishedProductById(id, { availability }) {
        return rows.find((row) => row.id === id && row.is_published && (availability === 'all' || row.availability_status === 'in_stock')) ?? null;
      },
    },
  });
}

test('catalog endpoint derives identity from verified init data and returns contract cards', async () => {
  const result = await endpoint([visible])({ availability: 'in_stock' }, context);
  assert.deepEqual(result, {
    products: [{
      id: '2000000000008', name: 'Dress', description: null, images: [], price_kzt: 12000,
      attributes: {}, availability: 'in_stock', available: true,
    }],
    language: 'en',
  });
});

test('catalog endpoint rejects client identity overrides before querying', async () => {
  let queried = false;
  const call = createCatalogEndpoint({ repository: {
    findPublishedProducts: async () => { queried = true; return []; },
    findPublishedProductById: async () => { queried = true; return null; },
  } });
  await assert.rejects(call({ product_id: '2000000000008', telegram_id: 42 }, context), (error) => {
    assert.equal(error.code, 'INVALID_INPUT');
    return true;
  });
  assert.equal(queried, false);
});

test('catalog endpoint validates product IDs and does not disclose hidden products', async () => {
  const hidden = { ...visible, is_published: false };
  const call = endpoint([hidden]);
  await assert.rejects(call({ product_id: visible.id }, context), (error) => {
    assert.equal(error.code, 'PRODUCT_NOT_FOUND');
    assert.equal(error.description, 'Product not found.');
    return true;
  });
  await assert.rejects(call({ product_id: 'not-an-ean' }, context), (error) => {
    assert.equal(error.code, 'INVALID_PRODUCT_ID');
    return true;
  });
});

test('default catalog endpoint preserves authentication failures for the platform', async () => {
  await assert.rejects(catalogEndpoint({}), (error) => {
    assert.equal(error.name, 'AuthError');
    assert.equal(error.code, 'AUTHENTICATION_REQUIRED');
    return true;
  });
});
