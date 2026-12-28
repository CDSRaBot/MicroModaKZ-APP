// Published catalog queries and authorized catalog administration.
//
// The repository is deliberately injected: the deployed adapter can use sdk/db,
// while local tests can provide a deterministic in-memory implementation.

import {
  validateImages,
  validatePrice,
  validateProductId,
} from './validation.js';

const AVAILABILITY_FILTERS = new Set(['all', 'in_stock']);
const MUTABLE_FIELDS = ['name', 'description', 'images', 'price_kzt', 'attributes', 'availability_status'];

export class CatalogError extends Error {
  constructor(code, message = code) {
    super(message);
    this.name = 'CatalogError';
    this.code = code;
    this.category = 'catalog';
  }
}

function fail(code, message) {
  throw new CatalogError(code, message);
}

function repositoryMethod(repository, ...methods) {
  const method = methods.find((name) => repository && typeof repository[name] === 'function');
  if (!method) throw new TypeError(`Catalog repository must implement ${methods[0]}().`);
  return repository[method].bind(repository);
}

function validateName(value) {
  if (typeof value !== 'string' || value.trim() === '') fail('INVALID_PRODUCT_DATA', 'Product name is required.');
  return value.trim();
}

function validateAttributes(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail('INVALID_PRODUCT_DATA', 'Product attributes must be an object.');
  }
  return JSON.parse(JSON.stringify(value));
}

function normalizeProductValidation(error) {
  if (error?.code === 'INVALID_PRODUCT_ID') throw error;
  if (error?.code?.startsWith('INVALID_PRODUCT_') || error?.code === 'INVALID_PRICE') {
    fail('INVALID_PRODUCT_DATA', error.message);
  }
  throw error;
}

function validateProduct(product, { partial = false, allowedPrefixes = ['200'] } = {}) {
  if (!product || typeof product !== 'object' || Array.isArray(product)) {
    fail('INVALID_PRODUCT_DATA', 'Product data is invalid.');
  }
  const result = {};
  if (!partial || Object.hasOwn(product, 'id')) {
    try { result.id = validateProductId(product.id, { allowedPrefixes }); } catch (error) { throw error; }
  }
  if (!partial || Object.hasOwn(product, 'name')) result.name = validateName(product.name);
  if (!partial || Object.hasOwn(product, 'description')) {
    if (product.description !== null && typeof product.description !== 'string') {
      fail('INVALID_PRODUCT_DATA', 'Product description is invalid.');
    }
    result.description = product.description === null ? null : product.description.trim();
  }
  if (!partial || Object.hasOwn(product, 'images')) {
    try { result.images = validateImages(product.images); } catch (error) {
      if (error.code?.startsWith('INVALID_PRODUCT_')) throw error;
      fail('INVALID_PRODUCT_DATA', 'Product images are invalid.');
    }
  }
  if (!partial || Object.hasOwn(product, 'price_kzt')) {
    try { result.price_kzt = validatePrice(product.price_kzt); } catch (error) { throw error; }
  }
  if (!partial || Object.hasOwn(product, 'attributes')) result.attributes = validateAttributes(product.attributes);
  if (!partial || Object.hasOwn(product, 'availability_status')) {
    if (product.availability_status !== 'in_stock') fail('INVALID_PRODUCT_DATA', 'Product availability is invalid.');
    result.availability_status = product.availability_status;
  }
  if (!partial || Object.hasOwn(product, 'is_published')) {
    if (typeof product.is_published !== 'boolean') fail('INVALID_PRODUCT_DATA', 'Publication state is invalid.');
    result.is_published = product.is_published;
  }
  return result;
}

async function ensureAdministrator(actorTelegramId, administratorRepository) {
  const find = repositoryMethod(administratorRepository, 'findAdministratorByTelegramId');
  const administrator = await find(actorTelegramId);
  if (!administrator || administrator.telegram_id !== actorTelegramId || administrator.is_active !== true) {
    fail('ADMIN_NOT_AUTHORIZED', 'You are not authorized as an administrator.');
  }
  return administrator;
}

function mutationResult(command, product, clock) {
  return { ok: true, command, product_id: product.id, updated_at: product.updated_at ?? clock() };
}

/**
 * Authorized catalog mutation service. Repositories are deliberately injected
 * so tests do not depend on sdk/db; the deployed adapter can be added later.
 */
export function createCatalogAdminService({
  catalogRepository,
  administratorRepository,
  clock = () => new Date().toISOString(),
  allowedPrefixes = ['200'],
  logger = null,
} = {}) {
  async function authorized(actorTelegramId) {
    if (!Number.isSafeInteger(actorTelegramId) || actorTelegramId <= 0) fail('ADMIN_NOT_AUTHORIZED');
    return ensureAdministrator(actorTelegramId, administratorRepository);
  }

  async function create(actorTelegramId, product) {
    await authorized(actorTelegramId);
    let input;
    try { input = validateProduct(product, { allowedPrefixes }); } catch (error) { normalizeProductValidation(error); }
    const find = repositoryMethod(catalogRepository, 'findProductById', 'getProductById');
    if (await find(input.id)) fail('PRODUCT_ALREADY_EXISTS');
    const insert = repositoryMethod(catalogRepository, 'insertProduct', 'createProduct');
    const stored = await insert({ ...input, updated_at: clock() });
    logger?.audit?.('catalog_mutation', { actor_id: actorTelegramId, command: 'catalog.create', entity_type: 'product', entity_id: input.id, result_category: 'success' });
    return mutationResult('catalog.create', stored ?? input, clock);
  }

  async function edit(actorTelegramId, productId, changes) {
    await authorized(actorTelegramId);
    try { validateProductId(productId, { allowedPrefixes }); } catch (error) { throw error; }
    const find = repositoryMethod(catalogRepository, 'findProductById', 'getProductById');
    const existing = await find(productId);
    if (!existing) fail('PRODUCT_NOT_FOUND');
    let input;
    try { input = validateProduct(changes, { partial: true, allowedPrefixes }); } catch (error) { normalizeProductValidation(error); }
    if (Object.hasOwn(input, 'id')) fail('INVALID_PRODUCT_DATA', 'Product identifier cannot be edited.');
    const updates = Object.fromEntries(
      MUTABLE_FIELDS
        .filter((field) => Object.hasOwn(input, field))
        .map((field) => [field, input[field]]),
    );
    if (Object.hasOwn(changes ?? {}, 'is_published')) {
      fail('INVALID_PRODUCT_DATA', 'Publication state must be changed with publish or hide.');
    }
    if (Object.keys(updates).length === 0) {
      fail('INVALID_PRODUCT_DATA', 'At least one product field must be changed.');
    }
    const update = repositoryMethod(catalogRepository, 'updateProduct');
    const stored = await update(productId, { ...updates, updated_at: clock() });
    return mutationResult('catalog.edit', stored ?? { ...existing, ...input }, clock);
  }

  async function setPublished(actorTelegramId, productId, isPublished) {
    await authorized(actorTelegramId);
    try { validateProductId(productId, { allowedPrefixes }); } catch (error) { throw error; }
    const find = repositoryMethod(catalogRepository, 'findProductById', 'getProductById');
    const existing = await find(productId);
    if (!existing) fail('PRODUCT_NOT_FOUND');
    const publicationMethod = typeof catalogRepository?.setProductPublication === 'function'
      ? 'setProductPublication' : 'updateProduct';
    const update = repositoryMethod(catalogRepository, publicationMethod);
    const stored = await update(productId, publicationMethod === 'updateProduct'
      ? { is_published: isPublished, updated_at: clock() }
      : isPublished);
    return mutationResult(isPublished ? 'catalog.publish' : 'catalog.hide', stored ?? { ...existing, is_published: isPublished }, clock);
  }

  return {
    create,
    edit,
    publish: (actor, id) => setPublished(actor, id, true),
    hide: (actor, id) => setPublished(actor, id, false),
    async execute(actor, input) {
      if (input?.command === 'catalog.create') return create(actor, input.product);
      if (input?.command === 'catalog.edit') return edit(actor, input.product_id, input.changes);
      if (input?.command === 'catalog.publish') return setPublished(actor, input.product_id, true);
      if (input?.command === 'catalog.hide') return setPublished(actor, input.product_id, false);
      fail('INVALID_PRODUCT_DATA', 'Unknown catalog command.');
    },
  };
}

function requireRepositoryMethod(repository, method) {
  if (!repository || typeof repository[method] !== 'function') {
    throw new TypeError(`Catalog repository must implement ${method}().`);
  }
  return repository[method].bind(repository);
}

function normalizeAvailabilityFilter(value) {
  const filter = value ?? 'all';
  if (!AVAILABILITY_FILTERS.has(filter)) {
    throw new TypeError('Catalog availability filter must be "all" or "in_stock".');
  }
  return filter;
}

function isCustomerVisible(product, availability) {
  return product && product.is_published === true && (
    availability === 'all' || product.availability_status === 'in_stock'
  );
}

function copyJsonValue(value, fallback) {
  if (value === undefined || value === null) return fallback;
  if (Array.isArray(value)) return value.map((item) => copyJsonValue(item, item));
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copyJsonValue(item, item)]));
  }
  return value;
}

/** Convert a published Product row into the stable customer product-card shape. */
export function mapProductCard(product) {
  if (!product || typeof product !== 'object') {
    throw new TypeError('Product must be an object.');
  }
  return {
    id: product.id,
    name: product.name,
    description: product.description ?? null,
    images: copyJsonValue(product.images, []),
    price_kzt: product.price_kzt,
    attributes: copyJsonValue(product.attributes, {}),
    availability: product.availability_status,
    available: product.is_published === true,
  };
}

/**
 * Return customer-visible published products. The repository should apply the
 * same predicates in its database query; the defensive check here prevents a
 * faulty adapter from disclosing hidden products.
 */
export async function listPublishedProducts(repository, options = {}) {
  const availability = normalizeAvailabilityFilter(options.availability);
  const findProducts = requireRepositoryMethod(repository, 'findPublishedProducts');
  const products = await findProducts({ availability });
  if (!Array.isArray(products)) {
    throw new TypeError('Catalog repository findPublishedProducts() must return an array.');
  }
  return products
    .filter((product) => isCustomerVisible(product, availability))
    .map(mapProductCard);
}

/** Return one customer-visible published product, or null when undisclosed. */
export async function getPublishedProduct(repository, productId, options = {}) {
  const availability = normalizeAvailabilityFilter(options.availability);
  const findProduct = requireRepositoryMethod(repository, 'findPublishedProductById');
  const product = await findProduct(productId, { availability });
  return isCustomerVisible(product, availability) ? mapProductCard(product) : null;
}

// Explicit aliases keep the shared module convenient for endpoint adapters.
export const queryPublishedProducts = listPublishedProducts;
export const queryPublishedProduct = getPublishedProduct;
