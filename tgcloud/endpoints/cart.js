import { getVerifiedTelegramId } from '../lib/auth.js';
import { addCartItem, createCartService, getCart, removeCartItem, updateCartItem } from '../lib/cart.js';
import { getMessage, selectLocale } from '../lib/localization.js';
import { validateProductId, validateQuantity, ValidationError } from '../lib/validation.js';

const ID_FIELDS = ['customer_id', 'telegram_id', 'user_id', 'customerId', 'telegramId', 'userId'];

export class CartEndpointError extends Error {
  constructor(code, description, parameters = {}) {
    super(description);
    this.name = 'CartEndpointError';
    this.code = code;
    this.description = description;
    this.parameters = parameters;
  }
}

function localizedInputError(code, language, field) {
  return new CartEndpointError(code, getMessage(code, language), field ? { field } : {});
}

function inputError(error, language) {
  if (error instanceof ValidationError) {
    return localizedInputError(error.code, language, error.field);
  }
  return error;
}

function normalizeInput(input, language) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw localizedInputError('INVALID_INPUT', language);
  }
  for (const field of ID_FIELDS) {
    if (Object.hasOwn(input, field)) {
      throw localizedInputError('INVALID_INPUT', language, field);
    }
  }
  if (!['get', 'add', 'update', 'remove'].includes(input.operation)) {
    throw localizedInputError('INVALID_INPUT', language, 'operation');
  }
  try {
    if (input.operation !== 'get') validateProductId(input.product_id);
    if (input.operation === 'add' || input.operation === 'update') validateQuantity(input.quantity);
  } catch (error) {
    throw inputError(error, language);
  }
  return input;
}

export function createCartEndpoint({ repository } = {}) {
  return async function cartEndpoint(input = {}, ctx = {}) {
    const telegramId = getVerifiedTelegramId(ctx);
    const language = selectLocale(input?.language, [ctx.initData?.user?.language_code]);
    const request = normalizeInput(input, language);
    if (!repository) throw new TypeError('Cart repository is required.');
    try {
      const service = createCartService(repository);
      if (request.operation === 'get') return await service.get(telegramId);
      if (request.operation === 'add') return await service.add(telegramId, request.product_id, request.quantity);
      if (request.operation === 'update') return await service.update(telegramId, request.product_id, request.quantity);
      return await service.remove(telegramId, request.product_id);
    } catch (error) {
      if (error instanceof CartEndpointError) throw error;
      if (error.code === 'PRODUCT_HIDDEN') {
        throw new CartEndpointError(error.code, getMessage('PRODUCT_HIDDEN', language), { field: 'product_id' });
      }
      if (error.code === 'PRODUCT_NOT_FOUND') {
        throw new CartEndpointError(error.code, getMessage('PRODUCT_NOT_FOUND', language), { field: 'product_id' });
      }
      if (error.code === 'CUSTOMER_NOT_FOUND') {
        throw new CartEndpointError(error.code, getMessage('INVALID_INPUT', language));
      }
      throw error;
    }
  };
}

async function createRuntimeRepository() {
  const { default: db, eq } = await import('sdk/db');
  const { customers, carts, cart_items, products } = await import('../schema.js');
  return {
    findCustomerByTelegramId: async (id) => await db.select().from(customers).where(eq(customers.telegram_id, id)).get(),
    findCartByCustomerId: async (id) => await db.select().from(carts).where(eq(carts.customer_id, id)).get(),
    createCart: async (row) => {
      const [cart] = await db.insert(carts)
        .values(row)
        .onConflictDoUpdate({
          target: carts.customer_id,
          set: { customer_id: row.customer_id },
        })
        .returning()
        .run();
      return cart;
    },
    findCartItemsByCartId: async (id) => await db.select().from(cart_items).where(eq(cart_items.cart_id, id)).all(),
    findProductById: async (id) => await db.select().from(products).where(eq(products.id, id)).get(),
    addCartItemAtomic: async (row) => {
      const result = await db.run(
        'INSERT INTO cart_items (cart_id, product_id, quantity) '
          + 'VALUES (:cart_id, :product_id, :quantity) '
          + 'ON CONFLICT(cart_id, product_id) DO UPDATE '
          + 'SET quantity = cart_items.quantity + excluded.quantity '
          + 'WHERE cart_items.quantity <= :max_quantity - excluded.quantity '
          + 'RETURNING quantity',
        {
          ':cart_id': row.cart_id,
          ':product_id': row.product_id,
          ':quantity': row.quantity,
          ':max_quantity': Number.MAX_SAFE_INTEGER,
        },
      );
      return result.rows[0]?.quantity ?? null;
    },
    setCartItemAtomic: async (row) => {
      return await db.run(
        'INSERT INTO cart_items (cart_id, product_id, quantity) '
          + 'VALUES (:cart_id, :product_id, :quantity) '
          + 'ON CONFLICT(cart_id, product_id) DO UPDATE '
          + 'SET quantity = excluded.quantity',
        {
          ':cart_id': row.cart_id,
          ':product_id': row.product_id,
          ':quantity': row.quantity,
        },
      );
    },
    deleteCartItem: async (cartId, productId) => await db.delete(cart_items)
      .where(eq(cart_items.cart_id, cartId), eq(cart_items.product_id, productId))
      .run(),
  };
}

export default async function cartEndpoint(input, ctx) {
  getVerifiedTelegramId(ctx);
  try {
    return await createCartEndpoint({ repository: await createRuntimeRepository() })(input, ctx);
  } catch (error) {
    const { EndpointError } = await import('sdk');
    if (error instanceof CartEndpointError) {
      throw new EndpointError(error.description, { code: error.code, ...(error.parameters ?? {}) });
    }
    throw error;
  }
}
