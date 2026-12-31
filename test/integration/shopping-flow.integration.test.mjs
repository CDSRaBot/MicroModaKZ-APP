import test from 'node:test';
import assert from 'node:assert/strict';

import { createCartEndpoint } from '../../tgcloud/endpoints/cart.js';
import { createCatalogEndpoint } from '../../tgcloud/endpoints/catalog.js';
import { createOrderEndpoint } from '../../tgcloud/endpoints/orders.js';
import { createLogger } from '../../tgcloud/lib/logging.js';
import { deliverNotification } from '../../tgcloud/lib/notifications.js';

const context = { initData: { user: { id: 1001, language_code: 'en' } } };
const productId = '2000000000008';
const now = new Date('2026-12-31T12:00:00.000Z');

function createIntegrationHarness() {
  const state = {
    customer: { id: 7, telegram_id: 1001, language: 'en' },
    cart: { id: 9, customer_id: 7 },
    cartItems: [],
    products: [{
      id: productId,
      name: 'Test shirt',
      description: 'Integration fixture',
      images: [],
      price_kzt: 1500,
      attributes: { size: 'M' },
      is_published: true,
      availability_status: 'in_stock',
    }],
    orders: [],
    notifications: [],
  };
  const telegramCalls = [];
  const logLines = [];
  const telegramApi = {
    async sendMessage(input) {
      telegramCalls.push(input);
      if (input.chat_id === 9002) {
        const error = new Error('Forbidden');
        error.code = 403;
        throw error;
      }
    },
  };
  const logger = createLogger({
    correlationId: 'corr-shopping-integration',
    sink: { info: (line) => logLines.push(line), warn: (line) => logLines.push(line), error: (line) => logLines.push(line) },
    clock: () => now.toISOString(),
  });

  const repository = {
    async findPublishedProducts() {
      return state.products.filter((product) => product.is_published);
    },
    async findPublishedProductById(id) {
      return state.products.find((product) => product.id === id && product.is_published) ?? null;
    },
    async findCustomerByTelegramId(id) {
      return id === state.customer.telegram_id ? state.customer : null;
    },
    async updateCustomer(id, changes) {
      if (id === state.customer.id) Object.assign(state.customer, changes);
    },
    async findCartByCustomerId(id) {
      return id === state.customer.id ? state.cart : null;
    },
    async findCartItemsByCartId(id) {
      return state.cartItems.filter((item) => item.cart_id === id);
    },
    async findCartItem(cartId, id) {
      return state.cartItems.find((item) => item.cart_id === cartId && item.product_id === id) ?? null;
    },
    async findProductById(id) {
      return state.products.find((product) => product.id === id) ?? null;
    },
    async addCartItemAtomic(row) {
      const current = state.cartItems.find((item) => item.cart_id === row.cart_id && item.product_id === row.product_id);
      if (current) current.quantity += row.quantity;
      else state.cartItems.push({ id: state.cartItems.length + 1, ...row });
      return state.cartItems.find((item) => item.cart_id === row.cart_id && item.product_id === row.product_id).quantity;
    },
    async setCartItemAtomic(row) {
      const current = state.cartItems.find((item) => item.cart_id === row.cart_id && item.product_id === row.product_id);
      if (current) current.quantity = row.quantity;
      else state.cartItems.push({ id: state.cartItems.length + 1, ...row });
    },
    async insertOrder(row) {
      const order = structuredClone(row);
      state.orders.push(order);
      return order;
    },
    async findOrderByCustomerSubmission(customerId, submissionId) {
      return state.orders.find((order) => order.customer_id === customerId
        && order.submission_id === submissionId) ?? null;
    },
    async findActiveAdministrators() {
      return [{ telegram_id: 9001 }, { telegram_id: 9002 }];
    },
    async findNotificationByOrderAdmin(orderId, administratorId) {
      return state.notifications.find((notification) => notification.order_id === orderId
        && notification.administrator_telegram_id === administratorId) ?? null;
    },
    async insertNotification(row) {
      const notification = { id: state.notifications.length + 1, ...row };
      state.notifications.push(notification);
      return notification;
    },
    async updateNotification(id, changes, claim) {
      const notification = state.notifications.find((candidate) => candidate.id === id);
      if (!notification
        || notification.status !== claim.expected_status
        || notification.attempt_count !== claim.expected_attempt_count) return false;
      Object.assign(notification, changes);
      return true;
    },
    async claimNotificationAttempt(id, claim) {
      const notification = state.notifications.find((candidate) => candidate.id === id);
      if (!notification
        || notification.status !== claim.expected_status
        || notification.attempt_count !== claim.expected_attempt_count) return false;
      Object.assign(notification, {
        status: 'pending',
        attempt_count: claim.attempt_count,
        last_error: claim.last_error,
        updated_at: claim.updated_at,
        next_attempt_at: claim.next_attempt_at,
      });
      return true;
    },
    async deliverNotification({ notification, order, customer, language, now: deliveryTime }) {
      await deliverNotification({
        api: telegramApi,
        repository,
        notification,
        order,
        customer,
        language,
        now: deliveryTime,
        logger,
      });
    },
  };

  return { state, repository, telegramCalls, logLines };
}

test('catalog to order persists the order and records per-administrator Telegram delivery outcomes', async () => {
  const harness = createIntegrationHarness();
  const catalog = createCatalogEndpoint({ repository: harness.repository });
  const cart = createCartEndpoint({ repository: harness.repository });
  const orders = createOrderEndpoint({
    repository: harness.repository,
    options: { idFactory: () => 'ord-shopping-integration', now },
  });

  const catalogResult = await catalog({}, context);
  assert.deepEqual(catalogResult.products.map((product) => product.id), [productId]);

  const cartResult = await cart({
    operation: 'add',
    product_id: productId,
    quantity: 2,
  }, context);
  assert.equal(cartResult.total_kzt, 3000);

  const result = await orders({
    submission_id: 'shopping-integration-1',
    phone: '+77001234567',
    phone_consent: { confirmed: true, source: 'explicit' },
    fulfilment: { type: 'delivery', address: 'Almaty, Abay 1' },
    language: 'en',
  }, context);

  assert.equal(result.order_id, 'ord-shopping-integration');
  assert.equal(harness.state.orders.length, 1);
  assert.equal(harness.state.orders[0].status, 'created');
  assert.equal(harness.state.orders[0].total_kzt, 3000);
  assert.deepEqual(harness.state.notifications.map(({ status, last_error }) => ({ status, last_error })), [
    { status: 'delivered', last_error: null },
    { status: 'failed', last_error: 'BOT_API_BLOCKED' },
  ]);
  assert.deepEqual(harness.telegramCalls.map(({ chat_id }) => chat_id), [9001, 9002]);
  assert.equal(harness.logLines.length, 1);
  assert.ok(harness.logLines.every((line) => !line.includes('+77001234567') && !line.includes('Almaty, Abay 1')));
  assert.match(harness.logLines[0], /notification_delivery_failed/u);
  assert.match(harness.logLines[0], /BOT_API_BLOCKED/u);
});
