import test from 'node:test';
import assert from 'node:assert/strict';

import { createCatalogEndpoint } from '../../tgcloud/endpoints/catalog.js';
import { createCartEndpoint } from '../../tgcloud/endpoints/cart.js';
import { createOrderEndpoint } from '../../tgcloud/endpoints/orders.js';
import { catalogInputs, cartInputs, orderInputs, verifiedCustomerContext } from './fixtures.mjs';

const customerId = 7;
const publishedId = catalogInputs.product.product_id;
const hiddenId = '2000000000015';

function copy(value) {
  return structuredClone(value);
}

function sharedRepository() {
  const state = {
    customer: { id: customerId, telegram_id: verifiedCustomerContext.initData.user.id },
    cart: { id: 9, customer_id: customerId },
    cartItems: [],
    products: [
      {
        id: publishedId,
        name: 'Test product',
        description: 'A product in the catalog',
        images: [],
        price_kzt: 1500,
        attributes: { size: 'M', colour: 'blue' },
        is_published: true,
        availability_status: 'in_stock',
      },
      {
        id: hiddenId,
        name: 'Hidden product',
        description: null,
        images: [],
        price_kzt: 900,
        attributes: { size: 'S' },
        is_published: false,
        availability_status: 'in_stock',
      },
    ],
    orders: [],
    notifications: [],
    administrators: [{ telegram_id: 9001 }],
  };

  return {
    state,
    async findPublishedProducts({ availability }) {
      return state.products.filter((product) => product.is_published
        && (availability === 'all' || product.availability_status === 'in_stock')).map(copy);
    },
    async findPublishedProductById(id, { availability }) {
      const product = state.products.find((candidate) => candidate.id === id
        && candidate.is_published
        && (availability === 'all' || candidate.availability_status === 'in_stock'));
      return product ? copy(product) : null;
    },
    async findCustomerByTelegramId(id) {
      return id === state.customer.telegram_id ? state.customer : null;
    },
    async findCartByCustomerId(id) {
      return id === customerId ? state.cart : null;
    },
    async findCartItemsByCartId(id) {
      return id === state.cart.id ? state.cartItems.map(copy) : [];
    },
    async findCartItem(cartId, productId) {
      return state.cartItems.find((item) => item.cart_id === cartId && item.product_id === productId) ?? null;
    },
    async findProductById(id) {
      const product = state.products.find((candidate) => candidate.id === id);
      return product ? copy(product) : null;
    },
    async addCartItemAtomic(row) {
      const existing = state.cartItems.find((item) => item.product_id === row.product_id);
      if (existing) existing.quantity += row.quantity;
      else state.cartItems.push({ id: state.cartItems.length + 1, ...row });
      return state.cartItems.find((item) => item.product_id === row.product_id).quantity;
    },
    async setCartItemAtomic(row) {
      const existing = state.cartItems.find((item) => item.product_id === row.product_id);
      if (existing) existing.quantity = row.quantity;
      else state.cartItems.push({ id: state.cartItems.length + 1, ...row });
    },
    async deleteCartItem(cartId, productId) {
      state.cartItems = state.cartItems.filter((item) => !(item.cart_id === cartId && item.product_id === productId));
    },
    async updateCustomer(id, patch) {
      if (id === state.customer.id) Object.assign(state.customer, patch);
    },
    async findOrderByCustomerSubmission(customerIdValue, submissionId) {
      return state.orders.find((order) => order.customer_id === customerIdValue
        && order.submission_id === submissionId) ?? null;
    },
    async insertOrder(row) {
      if (state.orders.some((order) => order.customer_id === row.customer_id
        && order.submission_id === row.submission_id)) {
        const error = new Error('unique constraint conflict');
        error.code = 'CONFLICT';
        throw error;
      }
      const stored = copy({ ...row, items_snapshot: row.items_snapshot });
      state.orders.push(stored);
      return copy(stored);
    },
    async findActiveAdministrators() {
      return state.administrators.map(copy);
    },
    async findNotificationByOrderAdmin(orderId, administratorTelegramId) {
      return state.notifications.find((notification) => notification.order_id === orderId
        && notification.administrator_telegram_id === administratorTelegramId) ?? null;
    },
    async insertNotification(row) {
      state.notifications.push(copy(row));
    },
  };
}

test('catalog-visible product flows through cart into a current-price immutable order snapshot', async () => {
  const repository = sharedRepository();
  const catalog = createCatalogEndpoint({ repository });
  const cart = createCartEndpoint({ repository });
  const orders = createOrderEndpoint({ repository, options: { idFactory: () => 'ord-contract-73' } });

  const catalogResult = await catalog(catalogInputs.list, verifiedCustomerContext);
  assert.deepEqual(catalogResult.products.map(({ id }) => id), [publishedId]);
  const productResult = await catalog(catalogInputs.product, verifiedCustomerContext);
  assert.equal(productResult.products[0].id, publishedId);

  const cartResult = await cart(cartInputs.add, verifiedCustomerContext);
  assert.deepEqual(cartResult.items, [{
    product_id: publishedId,
    quantity: 2,
    unit_price_kzt: 1500,
    line_total_kzt: 3000,
  }]);

  const product = repository.state.products.find(({ id }) => id === publishedId);
  product.price_kzt = 1700;
  product.name = 'Renamed test product';
  product.attributes = { size: 'L', colour: 'green' };

  const order = await orders(orderInputs.pickup, verifiedCustomerContext);
  assert.equal(order.items[0].product_id, publishedId);
  assert.equal(order.items[0].quantity, 2);
  assert.equal(order.items[0].unit_price_kzt, 1700);
  assert.equal(order.items[0].line_total_kzt, 3400);
  assert.equal(order.items[0].name, 'Renamed test product');
  assert.deepEqual(order.items[0].attributes, { size: 'L', colour: 'green' });
  assert.equal(order.total_kzt, 3400);
  const replay = await orders(orderInputs.pickup, verifiedCustomerContext);
  assert.equal(replay.order_id, order.order_id);
  assert.equal(repository.state.orders.length, 1);
  assert.equal(repository.state.notifications.length, 1);
  assert.deepEqual(repository.state.orders[0].items_snapshot, [{
    product_id: publishedId,
    name: 'Renamed test product',
    attributes: { size: 'L', colour: 'green' },
    quantity: 2,
    unit_price_kzt: 1700,
    line_total_kzt: 3400,
  }]);

  product.price_kzt = 1900;
  product.name = 'Changed after order';
  product.attributes.colour = 'red';
  assert.equal(repository.state.orders[0].items_snapshot[0].unit_price_kzt, 1700);
  assert.equal(repository.state.orders[0].items_snapshot[0].name, 'Renamed test product');
  assert.deepEqual(repository.state.orders[0].items_snapshot[0].attributes, { size: 'L', colour: 'green' });
});

test('hidden products are not catalog-visible and cannot enter the cart or order', async () => {
  const repository = sharedRepository();
  const catalog = createCatalogEndpoint({ repository });
  const cart = createCartEndpoint({ repository });
  const orders = createOrderEndpoint({ repository });

  await assert.rejects(catalog({ product_id: hiddenId }, verifiedCustomerContext), { code: 'PRODUCT_NOT_FOUND' });
  await assert.rejects(
    cart({ operation: 'add', product_id: hiddenId, quantity: 1 }, verifiedCustomerContext),
    { code: 'PRODUCT_HIDDEN' },
  );

  repository.state.cartItems.push({ cart_id: repository.state.cart.id, product_id: hiddenId, quantity: 1 });
  await assert.rejects(
    orders({ ...orderInputs.pickup, submission_id: 'hidden-order-73' }, verifiedCustomerContext),
    { code: 'PRODUCT_HIDDEN' },
  );
  assert.equal(repository.state.orders.length, 0);
});
