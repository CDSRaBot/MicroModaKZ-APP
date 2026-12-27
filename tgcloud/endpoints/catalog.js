import { getVerifiedTelegramId } from '../lib/auth.js';
import { getPublishedProduct, listPublishedProducts } from '../lib/catalog.js';
import { getMessage, selectLocale } from '../lib/localization.js';
import { validateProductId, ValidationError } from '../lib/validation.js';

const CLIENT_IDENTITY_FIELDS = new Set(['customer_id', 'telegram_id', 'user_id', 'customerId', 'telegramId', 'userId']);

export class CatalogEndpointError extends Error {
  constructor(code, description, parameters = {}) {
    super(description);
    this.name = 'CatalogEndpointError';
    this.code = code;
    this.description = description;
    this.parameters = parameters;
  }
}

function rejectClientIdentity(input) {
  for (const field of CLIENT_IDENTITY_FIELDS) {
    if (Object.hasOwn(input, field)) {
      throw new CatalogEndpointError('INVALID_INPUT', 'Client identity must come from verified Telegram init data.', {
        field,
      });
    }
  }
}

function normalizeInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new CatalogEndpointError('INVALID_INPUT', 'Catalog input is invalid.');
  }
  rejectClientIdentity(input);
  if (input.availability !== undefined && !['all', 'in_stock'].includes(input.availability)) {
    throw new CatalogEndpointError('INVALID_AVAILABILITY', 'Catalog availability is invalid.', { field: 'availability' });
  }
  if (input.product_id !== undefined) {
    try {
      validateProductId(input.product_id);
    } catch (error) {
      if (error instanceof ValidationError) {
        throw new CatalogEndpointError(error.code, error.message, { field: error.field });
      }
      throw error;
    }
  }
  return {
    productId: input.product_id,
    availability: input.availability ?? 'all',
    language: input.language,
  };
}

function localizedNotFound(language) {
  return new CatalogEndpointError('PRODUCT_NOT_FOUND', getMessage('PRODUCT_NOT_FOUND', language), {
    field: 'product_id',
  });
}

/**
 * Build an endpoint with a deterministic catalog repository. The injected form
 * is used by local contract tests; the default adapter is created lazily in
 * the platform runtime so Node tests do not need the tgcloud SDK.
 */
export function createCatalogEndpoint({ repository } = {}) {
  return async function catalogEndpoint(input = {}, ctx = {}) {
    const telegramId = getVerifiedTelegramId(ctx);
    if (!Number.isSafeInteger(telegramId)) throw new CatalogEndpointError('AUTHENTICATION_REQUIRED', 'Authentication is required.');
    const request = normalizeInput(input);
    const language = selectLocale(request.language, [ctx.initData?.user?.language_code]);
    if (!repository) throw new TypeError('Catalog repository is required.');

    if (request.productId !== undefined) {
      const product = await getPublishedProduct(repository, request.productId, {
        availability: request.availability,
      });
      if (!product) throw localizedNotFound(language);
      return { products: [product], language };
    }

    return {
      products: await listPublishedProducts(repository, { availability: request.availability }),
      language,
    };
  };
}

async function createRuntimeRepository() {
  const [{ default: db }, { products }, { eq, and }] = await Promise.all([
    import('sdk/db'),
    import('../schema.js'),
    import('sdk/db'),
  ]);
  return {
    findPublishedProducts: ({ availability }) => {
      const predicates = [eq(products.is_published, true)];
      if (availability === 'in_stock') predicates.push(eq(products.availability_status, 'in_stock'));
      return db.select().from(products).where(and(...predicates)).all();
    },
    findPublishedProductById: (id, { availability }) => {
      const predicates = [eq(products.id, id), eq(products.is_published, true)];
      if (availability === 'in_stock') predicates.push(eq(products.availability_status, 'in_stock'));
      return db.select().from(products).where(and(...predicates)).get();
    },
  };
}

async function toRuntimeError(error) {
  const { EndpointError } = await import('sdk');
  if (error instanceof CatalogEndpointError || error?.code === 'AUTHENTICATION_REQUIRED' || error?.code === 'CUSTOMER_NOT_FOUND') {
    return new EndpointError(error.description ?? error.message, { code: error.code, ...(error.parameters ?? {}) });
  }
  return error;
}

export default async function catalogEndpoint(input, ctx) {
  try {
    getVerifiedTelegramId(ctx);
    const repository = await createRuntimeRepository();
    return await createCatalogEndpoint({ repository })(input, ctx);
  } catch (error) {
    throw await toRuntimeError(error);
  }
}
