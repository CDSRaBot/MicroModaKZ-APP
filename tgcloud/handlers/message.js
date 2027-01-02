import { api, db } from 'sdk';
import { and, asc, eq, gt, inArray, isNull, lte, or } from 'sdk/db';
import { getHandlerTelegramId, requireActiveHandlerAdministrator } from '../lib/auth.js';
import { CatalogError, createCatalogAdminService } from '../lib/catalog.js';
import { getMessage, selectLocale } from '../lib/localization.js';
import { createLogger } from '../lib/logging.js';
import { parseAdminCommand } from '../lib/catalog-commands.js';
import { transitionOrderStatus } from '../lib/orders.js';
import { retryFailedNotifications } from '../lib/notifications.js';
import { createInquiryRepository } from '../lib/inquiries.js';
import { isInquirySettingsCommand, showInquirySettings } from '../lib/inquiry-callbacks.js';
import { isInquiryRelayCandidate, relayInquiryMessage } from '../lib/inquiry-relay.js';
import { handleMiniAppStart, isStartCommand } from '../lib/miniapp-launch.js';
import { administrators, customers, notification_deliveries, order_status_history, orders, products } from '../schema.js';

function repositoriesFrom(context) {
  return context?.repositories ?? context?.catalogRepositories ?? null;
}

function isCatalogCommandCandidate(text) {
  if (typeof text !== 'string') return false;
  const trimmed = text.trim();
  return trimmed.startsWith('/catalog') || trimmed.startsWith('/order') || (
    trimmed.startsWith('{') && trimmed.includes('"command"')
  );
}

function createRuntimeRepositories() {
  return {
    catalog: {
      async findProductById(id) {
        return await db.select().from(products).where(eq(products.id, id)).get();
      },
      async insertProduct(value) {
        const [product] = await db.insert(products).values(value).returning().run();
        return product;
      },
      async updateProduct(id, changes) {
        const [product] = await db.update(products)
          .set(changes)
          .where(eq(products.id, id))
          .returning()
          .run();
        return product;
      },
    },
    administrator: {
      async findAdministratorByTelegramId(telegramId) {
        return await db.select().from(administrators)
          .where(eq(administrators.telegram_id, telegramId))
          .get();
      },
    },
    order: {
      async findOrderById(orderId) {
        return await db.select().from(orders).where(eq(orders.order_id, orderId)).get();
      },
      async updateOrderStatus(orderId, status, updatedAt, expectedStatus) {
        const [order] = await db.update(orders)
          .set({ status, updated_at: updatedAt })
          .where(and(
            eq(orders.order_id, orderId),
            eq(orders.status, expectedStatus),
          ))
          .returning()
          .run();
        return order;
      },
      async insertOrderStatusHistory(row) {
        const [history] = await db.insert(order_status_history).values(row).returning().run();
        return history;
      },
    },
    notification: {
      async findNotificationRetryCandidates(orderId, now, afterId, limit) {
        const retryable = or(
          and(
            eq(notification_deliveries.status, 'failed'),
            inArray(notification_deliveries.last_error, [
              'BOT_API_RATE_LIMIT',
              'BOT_API_UNAVAILABLE',
              'BOT_API_UNKNOWN',
            ]),
            lte(notification_deliveries.next_attempt_at, now),
          ),
          and(
            eq(notification_deliveries.status, 'pending'),
            eq(notification_deliveries.attempt_count, 0),
            isNull(notification_deliveries.last_error),
          ),
          and(
            eq(notification_deliveries.status, 'pending'),
            gt(notification_deliveries.attempt_count, 0),
            eq(notification_deliveries.last_error, 'DELIVERY_OUTCOME_UNKNOWN'),
            lte(notification_deliveries.next_attempt_at, now),
          ),
        );
        const filters = [
          retryable,
          gt(notification_deliveries.id, afterId),
        ];
        if (orderId) filters.push(eq(notification_deliveries.order_id, orderId));
        return await db.select().from(notification_deliveries)
          .where(and(...filters))
          .orderBy(asc(notification_deliveries.id))
          .limit(limit)
          .all();
      },
      async findAdministratorByTelegramId(telegramId) {
        return await db.select().from(administrators)
          .where(eq(administrators.telegram_id, telegramId))
          .get();
      },
      async claimNotificationAttempt(id, claim) {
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
      async updateNotification(id, changes, claim) {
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
      async findCustomerById(id) {
        return await db.select().from(customers).where(eq(customers.id, id)).get();
      },
    },
  };
}

export async function handleMessage(message, ctx = {}, dependencies = {}) {
  const selectedApi = dependencies.api ?? api;
  const language = selectLocale(message?.from?.language_code ?? dependencies.language);
  if (isStartCommand(message?.text)) {
    return handleMiniAppStart(message, {
      api: selectedApi,
      miniAppUrl: dependencies.miniAppUrl,
      logger: dependencies.logger,
    });
  }
  if (isInquirySettingsCommand(message?.text)) {
    const repository = dependencies.inquiryRepository
      ?? repositoriesFrom(ctx)?.inquiry
      ?? await createInquiryRepository();
    return showInquirySettings(message, {
      api: selectedApi,
      repository,
    });
  }

  const command = parseAdminCommand(message?.text);
  if (!command) {
    if (isCatalogCommandCandidate(message?.text)) {
      await selectedApi.sendMessage({
        chat_id: message.chat.id,
        text: getMessage('INVALID_INPUT', language),
      });
      return { ok: false, code: 'INVALID_INPUT' };
    }
    if (isInquiryRelayCandidate(message)) {
      const repository = dependencies.inquiryRepository
        ?? repositoriesFrom(ctx)?.inquiry
        ?? await createInquiryRepository();
      const relay = await relayInquiryMessage({
        api: selectedApi,
        repository,
        message,
      });
      if (relay.handled) return relay;
    }
    await selectedApi.sendMessage({
      chat_id: message.chat.id,
      text: `You said: ${message.text ?? '(no text)'}`,
    });
    return { echoed: true };
  }

  const repositories = repositoriesFrom(ctx) ?? dependencies.repositories ?? createRuntimeRepositories();
  const service = command.command === 'order.status'
    ? null
    : dependencies.catalogService ?? (
    repositories && createCatalogAdminService({
      catalogRepository: repositories.catalog ?? repositories.catalogRepository,
      administratorRepository: repositories.administrator ?? repositories.administratorRepository,
      logger: dependencies.logger,
    })
  );
  let actor;
  try { actor = getHandlerTelegramId(message, ctx); } catch { actor = undefined; }
  const logger = dependencies.logger ?? createLogger().with({ actor_category: 'administrator', actor_id: actor });
  try {
    if (actor === undefined) throw new CatalogError('ADMIN_NOT_AUTHORIZED');
    let result;
    let successMessage;
    if (command.command === 'notification.retry') {
      const administratorRepository = repositories?.administrator ?? repositories?.administratorRepository;
      await requireActiveHandlerAdministrator(message, ctx, administratorRepository);
      const notificationRepository = repositories?.notification ?? repositories?.notificationRepository;
      if (!notificationRepository) throw new CatalogError('RUNTIME_ADAPTER_PENDING', 'Notification runtime adapter is not configured.');
      result = await retryFailedNotifications({
        api: dependencies.api ?? api,
        repository: notificationRepository,
        order_id: command.order_id,
        language,
        logger,
      });
      successMessage = JSON.stringify(result);
      logger.audit('notification_retry_command', { command: command.command, order_id: command.order_id, result_category: 'success', processed_count: result.processed_count });
    } else if (command.command === 'order.status') {
      const administratorRepository = repositories?.administrator ?? repositories?.administratorRepository;
      await requireActiveHandlerAdministrator(message, ctx, administratorRepository);
      const orderRepository = repositories?.order ?? repositories?.orderRepository;
      if (!orderRepository) throw new CatalogError('RUNTIME_ADAPTER_PENDING', 'Order runtime adapter is not configured.');
      result = await transitionOrderStatus(orderRepository, actor, command, { logger });
      successMessage = getMessage('ORDER_STATUS_UPDATED', language, { status: result.status });
      logger.audit('order_status_command', { command: command.command, entity_type: 'order', order_id: result.order_id, status: result.status, result_category: 'success' });
    } else {
      if (!service) throw new CatalogError('RUNTIME_ADAPTER_PENDING', 'Catalog runtime adapter is not configured.');
      result = await service.execute(actor, command);
      successMessage = JSON.stringify(result);
      logger.audit('catalog_command', { command: command.command, entity_type: 'product', entity_id: result.product_id, result_category: 'success' });
    }
    await (dependencies.api ?? api).sendMessage({ chat_id: message.chat.id, text: successMessage });
    return result;
  } catch (error) {
    const code = error?.code ?? 'INVALID_PRODUCT_DATA';
    logger.audit(command.command === 'notification.retry'
      ? 'notification_retry_command'
      : command.command === 'order.status' ? 'order_status_command' : 'catalog_command', {
      command: command.command,
      entity_type: command.command === 'notification.retry'
        ? 'notification' : command.command === 'order.status' ? 'order' : 'product',
      entity_id: command.order_id ?? command.product_id,
      result_category: 'failure',
      failure_code: code,
    });
    const messageKey = code === 'ADMIN_NOT_AUTHORIZED'
      ? 'ADMIN_NOT_AUTHORIZED'
      : code === 'ORDER_NOT_FOUND'
        ? 'ORDER_NOT_FOUND'
        : code === 'ORDER_STATUS_CONFLICT'
          ? 'ORDER_STATUS_CONFLICT'
        : code === 'INVALID_STATUS_TRANSITION'
          ? 'INVALID_STATUS_TRANSITION'
          : code === 'STATUS_PERSISTENCE_FAILED'
            ? 'STATUS_PERSISTENCE_FAILED'
            : code === 'NO_RETRYABLE_DELIVERIES'
            ? 'NO_RETRYABLE_DELIVERIES'
              : 'INVALID_INPUT';
    const text = getMessage(messageKey, language);
    await (dependencies.api ?? api).sendMessage({ chat_id: message.chat.id, text });
    return { ok: false, code };
  }
}

export default async function (message, ctx) {
  return handleMessage(message, ctx);
}
