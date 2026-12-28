import { api, db } from 'sdk';
import { eq } from 'sdk/db';
import { getHandlerTelegramId } from '../lib/auth.js';
import { CatalogError, createCatalogAdminService } from '../lib/catalog.js';
import { getMessage, selectLocale } from '../lib/localization.js';
import { createLogger } from '../lib/logging.js';
import { parseCatalogCommand } from '../lib/catalog-commands.js';
import { administrators, products } from '../schema.js';

function repositoriesFrom(context) {
  return context?.repositories ?? context?.catalogRepositories ?? null;
}

function isCatalogCommandCandidate(text) {
  if (typeof text !== 'string') return false;
  const trimmed = text.trim();
  return trimmed.startsWith('/catalog') || (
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
  };
}

export async function handleMessage(message, ctx = {}, dependencies = {}) {
  const command = parseCatalogCommand(message?.text);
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
  const service = dependencies.catalogService ?? (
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
    if (!service) throw new CatalogError('RUNTIME_ADAPTER_PENDING', 'Catalog runtime adapter is not configured.');
    if (actor === undefined) throw new CatalogError('ADMIN_NOT_AUTHORIZED');
    const result = await service.execute(actor, command);
    logger.audit('catalog_command', { command: command.command, entity_type: 'product', entity_id: result.product_id, result_category: 'success' });
    await (dependencies.api ?? api).sendMessage({ chat_id: message.chat.id, text: JSON.stringify(result) });
    return result;
  } catch (error) {
    const code = error?.code ?? 'INVALID_PRODUCT_DATA';
    logger.audit('catalog_command', { command: command.command, entity_type: 'product', entity_id: command.product_id, result_category: 'failure', failure_code: code });
    const text = code === 'ADMIN_NOT_AUTHORIZED'
      ? getMessage('ADMIN_NOT_AUTHORIZED', language)
      : getMessage('INVALID_INPUT', language);
    await (dependencies.api ?? api).sendMessage({ chat_id: message.chat.id, text });
    return { ok: false, code };
  }
}

export default async function (message, ctx) {
  return handleMessage(message, ctx);
}
