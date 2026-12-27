import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getPublishedProduct,
  listPublishedProducts,
  mapProductCard,
} from '../../tgcloud/lib/catalog.js';

const published = {
  id: '2001234567893',
  name: 'Көйлек',
  description: 'Көк көйлек',
  images: [{ url: 'https://cdn.example/dress.webp', mime_type: 'image/webp', width: 1200, height: 1200 }],
  price_kzt: 12000,
  attributes: { size: 'M', colour: 'blue' },
  is_published: true,
  availability_status: 'in_stock',
};

const hidden = { ...published, id: '2001234567886', name: 'Hidden', is_published: false };
const unavailable = { ...published, id: '2001234567879', name: 'Unavailable', availability_status: 'preorder' };

function repository(rows) {
  return {
    async findPublishedProducts({ availability }) {
      return rows.filter((row) => row.is_published && (availability === 'all' || row.availability_status === 'in_stock'));
    },
    async findPublishedProductById(id, { availability }) {
      return rows.find((row) => row.id === id && row.is_published && (availability === 'all' || row.availability_status === 'in_stock')) ?? null;
    },
  };
}

test('maps complete customer product-card data without exposing storage objects', () => {
  const card = mapProductCard(published);
  assert.deepEqual(card, {
    id: published.id,
    name: published.name,
    description: published.description,
    images: published.images,
    price_kzt: published.price_kzt,
    attributes: published.attributes,
    availability: 'in_stock',
    available: true,
  });
  assert.notEqual(card.images, published.images);
  assert.notEqual(card.attributes, published.attributes);
});

test('lists published products only and applies the in_stock filter', async () => {
  const repo = repository([published, hidden, unavailable]);
  assert.deepEqual((await listPublishedProducts(repo)).map(({ id }) => id), [published.id, unavailable.id]);
  assert.deepEqual((await listPublishedProducts(repo, { availability: 'in_stock' })).map(({ id }) => id), [published.id]);
});

test('does not disclose hidden or filtered products by id', async () => {
  const repo = repository([published, hidden, unavailable]);
  assert.equal((await getPublishedProduct(repo, published.id)).id, published.id);
  assert.equal(await getPublishedProduct(repo, hidden.id), null);
  assert.equal(await getPublishedProduct(repo, unavailable.id, { availability: 'in_stock' }), null);
});

test('defensively suppresses rows marked hidden by a repository adapter', async () => {
  const repo = {
    async findPublishedProducts() { return [published, hidden]; },
    async findPublishedProductById() { return hidden; },
  };
  assert.deepEqual((await listPublishedProducts(repo)).map(({ id }) => id), [published.id]);
  assert.equal(await getPublishedProduct(repo, hidden.id), null);
});
