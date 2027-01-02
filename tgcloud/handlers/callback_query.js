import { getHandlerTelegramId, requireActiveHandlerAdministrator } from '../lib/auth.js';
import { CatalogError, createCatalogAdminService } from '../lib/catalog.js';
import { createInquiryRepository } from '../lib/inquiries.js';
import {
  handleInquiryCallbackQuery,
  parseInquiryCallbackData,
} from '../lib/inquiry-callbacks.js';
import { getMessage, selectLocale } from '../lib/localization.js';

const CALLBACK_DATA_PATTERN = /^catalog\.(publish|hide):([0-9]{13})$/u;

export function parseCatalogCallbackData(data) {
  if (typeof data !== 'string') return null;
  const match = data.match(CALLBACK_DATA_PATTERN);
  if (!match) return null;
  return {
    command: `catalog.${match[1]}`,
    product_id: match[2],
  };
}

function repositoriesFrom(context) {
  return context?.repositories ?? context?.catalogRepositories ?? null;
}

async function createRuntimeDependencies() {
  const [{ default: db }, { eq }, { administrators, products }, { api }] = await Promise.all([
    import('sdk/db'),
    import('sdk/db'),
    import('../schema.js'),
    import('sdk'),
  ]);
  return {
    api,
    repositories: {
      catalog: {
        findProductById: async (id) => await db.select().from(products).where(eq(products.id, id)).get(),
        updateProduct: async (id, changes) => {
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
    },
  };
}

async function refuse(callbackQuery, api, language, code) {
  const text = getMessage(code === 'ADMIN_NOT_AUTHORIZED' ? 'ADMIN_NOT_AUTHORIZED' : 'INVALID_INPUT', language);
  const chatId = callbackQuery?.message?.chat?.id;
  if (chatId !== undefined) await api.sendMessage({ chat_id: chatId, text });
  return { ok: false, code };
}

/**
 * Process catalog action buttons. Dependencies are injectable so this module
 * can be tested without loading the platform SDK.
 */
export async function handleCallbackQuery(callbackQuery, ctx = {}, dependencies = {}) {
  const inquiryAction = parseInquiryCallbackData(callbackQuery?.data);
  if (inquiryAction) {
    const api = dependencies.api ?? (await import('sdk')).api;
    const repository = dependencies.inquiryRepository
      ?? repositoriesFrom(ctx)?.inquiry
      ?? dependencies.repositories?.inquiry
      ?? await createInquiryRepository();
    return handleInquiryCallbackQuery(callbackQuery, {
      api,
      repository,
      now: dependencies.now,
    });
  }

  const api = dependencies.api ?? (await createRuntimeDependencies()).api;
  await api.answerCallbackQuery({ callback_query_id: callbackQuery?.id });

  const action = parseCatalogCallbackData(callbackQuery?.data);
  const language = selectLocale(callbackQuery?.from?.language_code ?? dependencies.language);
  if (!action) return refuse(callbackQuery, api, language, 'INVALID_INPUT');

  let actor;
  try {
    actor = getHandlerTelegramId(callbackQuery, ctx);
  } catch {
    return refuse(callbackQuery, api, language, 'ADMIN_NOT_AUTHORIZED');
  }

  let runtime;
  const repositories = repositoriesFrom(ctx) ?? dependencies.repositories;
  if (!repositories && !dependencies.catalogService) runtime = await createRuntimeDependencies();
  const selectedRepositories = repositories ?? runtime?.repositories;
  const administratorRepository = selectedRepositories?.administrator
    ?? selectedRepositories?.administratorRepository
    ?? dependencies.administratorRepository;
  const service = dependencies.catalogService ?? (
    selectedRepositories && createCatalogAdminService({
      catalogRepository: selectedRepositories.catalog ?? selectedRepositories.catalogRepository,
      administratorRepository: selectedRepositories.administrator ?? selectedRepositories.administratorRepository,
      logger: dependencies.logger,
    })
  );

  try {
    if (!administratorRepository) throw new CatalogError('RUNTIME_ADAPTER_PENDING');
    await requireActiveHandlerAdministrator(
      callbackQuery,
      ctx,
      administratorRepository,
    );
    if (!service) throw new CatalogError('RUNTIME_ADAPTER_PENDING');
    const result = await service.execute(actor, action);
    dependencies.logger?.audit?.('catalog_callback', {
      command: action.command,
      entity_type: 'product',
      entity_id: action.product_id,
      result_category: 'success',
    });
    return result;
  } catch (error) {
    const code = error?.code ?? 'INVALID_PRODUCT_DATA';
    dependencies.logger?.audit?.('catalog_callback', {
      command: action.command,
      entity_type: 'product',
      entity_id: action.product_id,
      result_category: 'failure',
      failure_code: code,
    });
    return refuse(callbackQuery, api, language, code);
  }
}

export default async function (callbackQuery, ctx) {
  return handleCallbackQuery(callbackQuery, ctx);
}
