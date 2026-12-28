import { api, db } from 'sdk';
import { eq } from 'sdk/db';
import { getHandlerTelegramId, requireActiveHandlerAdministrator } from '../lib/auth.js';
import { CatalogError, createCatalogAdminService } from '../lib/catalog.js';
import { getMessage, selectLocale } from '../lib/localization.js';
import { createLogger } from '../lib/logging.js';
import { parseAdminCommand } from '../lib/catalog-commands.js';
import { transitionOrderStatus } from '../lib/orders.js';
import { administrators, order_status_history, orders, products } from '../schema.js';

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
        return db.select().from(products).where(eq(products.id, id)).get();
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
        return db.select().from(administrators)
          .where(eq(administrators.telegram_id, telegramId))
          .get();
      },
    },
    order: {
      async findOrderById(orderId) {
        return db.select().from(orders).where(eq(orders.order_id, orderId)).get();
      },
      async updateOrderStatus(orderId, status, updatedAt) {
        const [order] = await db.update(orders)
          .set({ status, updated_at: updatedAt })
          .where(eq(orders.order_id, orderId))
          .returning()
          .run();
        return order;
      },
      async insertOrderStatusHistory(row) {
        const [history] = await db.insert(order_status_history).values(row).returning().run();
        return history;
      },
    },
  };
}

export async function handleMessage(message, ctx = {}, dependencies = {}) {
  const command = parseAdminCommand(message?.text);
  if (!command) {
    if (isCatalogCommandCandidate(message?.text)) {
      const language = selectLocale(message?.from?.language_code ?? dependencies.language);
      await (dependencies.api ?? api).sendMessage({
        chat_id: message.chat.id,
        text: getMessage('INVALID_INPUT', language),
      });
      return { ok: false, code: 'INVALID_INPUT' };
    }
    await (dependencies.api ?? api).sendMessage({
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
  const language = selectLocale(message?.from?.language_code ?? dependencies.language);
  let actor;
  try { actor = getHandlerTelegramId(message, ctx); } catch { actor = undefined; }
  const logger = dependencies.logger ?? createLogger().with({ actor_category: 'administrator', actor_id: actor });
  try {
    if (actor === undefined) throw new CatalogError('ADMIN_NOT_AUTHORIZED');
    let result;
    let successMessage;
    if (command.command === 'order.status') {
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
    logger.audit(command.command === 'order.status' ? 'order_status_command' : 'catalog_command', {
      command: command.command,
      entity_type: command.command === 'order.status' ? 'order' : 'product',
      entity_id: command.order_id ?? command.product_id,
      result_category: 'failure',
      failure_code: code,
    });
    const messageKey = code === 'ADMIN_NOT_AUTHORIZED'
      ? 'ADMIN_NOT_AUTHORIZED'
      : code === 'ORDER_NOT_FOUND'
        ? 'ORDER_NOT_FOUND'
        : code === 'INVALID_STATUS_TRANSITION'
          ? 'INVALID_STATUS_TRANSITION'
          : code === 'STATUS_PERSISTENCE_FAILED'
            ? 'STATUS_PERSISTENCE_FAILED'
            : 'INVALID_INPUT';
    const text = getMessage(messageKey, language);
    await (dependencies.api ?? api).sendMessage({ chat_id: message.chat.id, text });
    return { ok: false, code };
  }
}

export default async function (message, ctx) {
  return handleMessage(message, ctx);
}
