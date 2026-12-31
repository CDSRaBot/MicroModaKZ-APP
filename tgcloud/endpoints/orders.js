import { getVerifiedTelegramId } from '../lib/auth.js';
import { createOrderService, OrderValidationError } from '../lib/orders.js';
import { getMessage, selectLocale } from '../lib/localization.js';
import { deliverNotification } from '../lib/notifications.js';
import { createLogger } from '../lib/logging.js';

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

async function createRuntimeRepository(api, logger) {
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
    claimNotificationAttempt: async (id, claim) => {
      const result = await db.update(notification_deliveries)
        .set({
          status: 'pending',
          attempt_count: claim.attempt_count,
          last_error: claim.last_error,
          sent_at: null,
          updated_at: claim.updated_at,
          next_attempt_at: claim.next_attempt_at,
        })
        .where(and(
          eq(notification_deliveries.id, id),
          eq(notification_deliveries.status, claim.expected_status),
          eq(notification_deliveries.attempt_count, claim.expected_attempt_count),
        ))
        .run();
      return result.rowsAffected === 1;
    },
    updateNotification: async (id, changes, claim) => {
      const result = await db.update(notification_deliveries)
        .set(changes)
        .where(and(
          eq(notification_deliveries.id, id),
          eq(notification_deliveries.status, claim.expected_status),
          eq(notification_deliveries.attempt_count, claim.expected_attempt_count),
        ))
        .run();
      return result.rowsAffected === 1;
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
      logger,
    });
  return repository;
}

export default async function ordersEndpoint(input, ctx) {
  // Keep this outside the conversion catch: invalid platform init data must
  // remain a platform authentication failure, not an application EndpointError.
  getVerifiedTelegramId(ctx);
  try {
    const { api } = await import('sdk');
    const logger = createLogger();
    return await createOrderEndpoint({
      repository: await createRuntimeRepository(api, logger),
    })(input, ctx);
  } catch (error) {
    const { EndpointError } = await import('sdk');
    if (error instanceof OrderEndpointError) {
      throw new EndpointError(error.description, { code: error.code, ...(error.parameters ?? {}) });
    }
    throw error;
  }
}
