import { getVerifiedTelegramId } from '../lib/auth.js';
import { createOrderService, OrderValidationError } from '../lib/orders.js';
import { getMessage, selectLocale } from '../lib/localization.js';
import { deliverNotification } from '../lib/notifications.js';

export class OrderEndpointError extends Error {
  constructor(code, description, parameters = {}) {
    super(description);
    this.name = 'OrderEndpointError';
    this.code = code;
    this.description = description;
    this.parameters = parameters;
  }
}

function toEndpointError(error, language) {
  if (!(error instanceof OrderValidationError)) return error;
  return new OrderEndpointError(error.code, getMessage(error.code, language), error.field ? { field: error.field } : {});
}

export function createOrderEndpoint({ repository, options } = {}) {
  return async function orderEndpoint(input = {}, ctx = {}) {
    const telegramId = getVerifiedTelegramId(ctx);
    const language = selectLocale(input?.language, [ctx.initData?.user?.language_code]);
    if (!repository) throw new TypeError('Order repository is required.');
    try {
      return await createOrderService(repository, options).create(telegramId, input);
    } catch (error) {
      throw toEndpointError(error, language);
    }
  };
}

async function createRuntimeRepository(api) {
  const { default: db, and, eq } = await import('sdk/db');
  const { customers, carts, cart_items, products, orders, administrators, notification_deliveries } = await import('../schema.js');
  const repository = {
    findCustomerByTelegramId: async (id) => await db.select().from(customers).where(eq(customers.telegram_id, id)).get(),
    updateCustomer: async (id, values) => await db.update(customers).set(values).where(eq(customers.id, id)).run(),
    findCartByCustomerId: async (id) => await db.select().from(carts).where(eq(carts.customer_id, id)).get(),
    findCartItemsByCartId: async (id) => await db.select().from(cart_items).where(eq(cart_items.cart_id, id)).all(),
    findProductById: async (id) => await db.select().from(products).where(eq(products.id, id)).get(),
    insertOrder: async (row) => {
      const [order] = await db.insert(orders).values(row).returning().run();
      return order;
    },
    findOrderByCustomerSubmission: async (customerId, submissionId) => await db.select().from(orders)
      .where(and(eq(orders.customer_id, customerId), eq(orders.submission_id, submissionId))).get(),
    findActiveAdministrators: async () => await db.select().from(administrators).where(eq(administrators.is_active, true)).all(),
    findNotificationByOrderAdmin: async (orderId, administratorTelegramId) => await db.select().from(notification_deliveries)
      .where(and(
        eq(notification_deliveries.order_id, orderId),
        eq(notification_deliveries.administrator_telegram_id, administratorTelegramId),
      )).get(),
    insertNotification: async (row) => {
      const [notification] = await db.insert(notification_deliveries).values(row).returning().run();
      return notification;
    },
  };
  repository.deliverNotification = async ({ notification, order, customer, language, now }) =>
    deliverNotification({
      api,
      repository,
      notification,
      order,
      customer,
      language,
      now,
    });
  return repository;
}

export default async function ordersEndpoint(input, ctx) {
  // Keep this outside the conversion catch: invalid platform init data must
  // remain a platform authentication failure, not an application EndpointError.
  getVerifiedTelegramId(ctx);
  try {
    const { api } = await import('sdk');
    return await createOrderEndpoint({ repository: await createRuntimeRepository(api) })(input, ctx);
  } catch (error) {
    const { EndpointError } = await import('sdk');
    if (error instanceof OrderEndpointError) {
      throw new EndpointError(error.description, { code: error.code, ...(error.parameters ?? {}) });
    }
    throw error;
  }
}
