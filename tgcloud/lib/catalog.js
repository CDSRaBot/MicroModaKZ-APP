// Published catalog queries and customer-facing product-card mapping.
//
// The repository is deliberately injected: the deployed adapter can use sdk/db,
// while local tests can provide a deterministic in-memory implementation.

const AVAILABILITY_FILTERS = new Set(['all', 'in_stock']);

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
