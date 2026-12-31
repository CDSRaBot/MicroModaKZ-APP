import { validateProductId, validateQuantity, ValidationError } from './validation.js';

function method(repository, name) {
  if (!repository || typeof repository[name] !== 'function') {
    throw new TypeError(`Cart repository must implement ${name}().`);
  }
  return repository[name].bind(repository);
}

function assertCustomer(customer, telegramId) {
  if (!customer || customer.telegram_id !== telegramId) {
    const error = new Error('Customer is not available.');
    error.code = 'CUSTOMER_NOT_FOUND';
    throw error;
  }
  return customer;
}

export async function resolveCustomerCart(repository, telegramId) {
  const customer = assertCustomer(
    await method(repository, 'findCustomerByTelegramId')(telegramId),
    telegramId,
  );
  let cart = await method(repository, 'findCartByCustomerId')(customer.id);
  if (!cart) cart = await method(repository, 'createCart')({ customer_id: customer.id });
  if (!cart || cart.customer_id !== customer.id) throw new Error('Cart ownership could not be verified.');
  return { customer, cart };
}

function line(product, quantity) {
  const lineTotal = product.price_kzt * quantity;
  if (!Number.isSafeInteger(product.price_kzt) || product.price_kzt < 0
    || !Number.isSafeInteger(quantity) || quantity <= 0
    || !Number.isSafeInteger(lineTotal)) {
    throw new ValidationError('INVALID_INPUT', 'Cart totals must be safe integers.');
  }
  return {
    product_id: product.id,
    quantity,
    unit_price_kzt: product.price_kzt,
    line_total_kzt: lineTotal,
  };
}

function cartTotal(items) {
  let total = 0;
  for (const item of items) {
    total += item.line_total_kzt;
    if (!Number.isSafeInteger(total)) {
      throw new ValidationError('INVALID_INPUT', 'Cart totals must be safe integers.');
    }
  }
  return total;
}

export async function getCart(repository, telegramId) {
  const { cart } = await resolveCustomerCart(repository, telegramId);
  const rows = await method(repository, 'findCartItemsByCartId')(cart.id);
  if (!Array.isArray(rows)) throw new TypeError('Cart repository must return an array of items.');
  const items = [];
  for (const row of rows) {
    const product = await method(repository, 'findProductById')(row.product_id);
    if (!product) continue;
    items.push(line(product, row.quantity));
  }
  return { items, total_kzt: cartTotal(items) };
}

async function mutate(repository, telegramId, productId, quantity, operation) {
  validateProductId(productId);
  if (operation !== 'remove') validateQuantity(quantity);
  const { cart } = await resolveCustomerCart(repository, telegramId);
  const product = await method(repository, 'findProductById')(productId);
  if (!product) {
    const error = new Error('Product not found.');
    error.code = 'PRODUCT_NOT_FOUND';
    throw error;
  }
  if (operation === 'add' && product.is_published !== true) {
    const error = new Error('This product is unavailable.');
    error.code = 'PRODUCT_HIDDEN';
    throw error;
  }
  if (operation === 'add') {
    const nextQuantity = await method(repository, 'addCartItemAtomic')({
      cart_id: cart.id,
      product_id: productId,
      quantity,
    });
    if (!Number.isSafeInteger(nextQuantity) || nextQuantity <= 0) {
      throw new ValidationError('INVALID_INPUT', 'Cart quantity must be a safe integer.');
    }
  } else if (operation === 'remove') {
    await method(repository, 'deleteCartItem')(cart.id, productId);
  } else {
    await method(repository, 'setCartItemAtomic')({
      cart_id: cart.id,
      product_id: productId,
      quantity,
    });
  }
  return getCart(repository, telegramId);
}

export const addCartItem = (repository, telegramId, productId, quantity) =>
  mutate(repository, telegramId, productId, quantity, 'add');
export const updateCartItem = (repository, telegramId, productId, quantity) =>
  mutate(repository, telegramId, productId, quantity, 'update');
export const removeCartItem = (repository, telegramId, productId) =>
  mutate(repository, telegramId, productId, undefined, 'remove');

export function createCartService(repository) {
  return {
    get: (telegramId) => getCart(repository, telegramId),
    add: (telegramId, productId, quantity) => addCartItem(repository, telegramId, productId, quantity),
    update: (telegramId, productId, quantity) => updateCartItem(repository, telegramId, productId, quantity),
    remove: (telegramId, productId) => removeCartItem(repository, telegramId, productId),
  };
}

export { ValidationError };
