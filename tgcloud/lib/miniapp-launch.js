import { getMessage, selectLocale } from './localization.js';
import { createLogger } from './logging.js';
import { CATALOG_NAME, MINI_APP_URL } from './miniapp-config.js';

export function isStartCommand(text) {
  return typeof text === 'string' && /^\/start(?:@[A-Za-z0-9_]+)?(?:\s|$)/u.test(text.trim());
}

function validMiniAppUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:'
      || !/^app[a-z0-9-]+\.tgcloud\.ai$/iu.test(url.hostname)
      || (url.pathname !== '/' && url.pathname !== '')
      || url.search
      || url.hash
      || url.username
      || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

export async function handleMiniAppStart(message, {
  api,
  catalogName = CATALOG_NAME,
  miniAppUrl = MINI_APP_URL,
  logger = createLogger(),
} = {}) {
  if (!api || typeof api.sendMessage !== 'function') {
    throw new TypeError('Mini App launch requires an API client with sendMessage().');
  }
  const language = selectLocale(message?.from?.language_code);
  if (message?.chat?.type !== 'private') {
    await api.sendMessage({
      chat_id: message.chat.id,
      text: getMessage('MINI_APP_PRIVATE_CHAT_REQUIRED', language),
    });
    return { ok: false, code: 'PRIVATE_CHAT_REQUIRED' };
  }

  const url = validMiniAppUrl(miniAppUrl);
  if (!url) {
    logger.warn('miniapp_start_unconfigured', {
      result_category: 'blocked',
      failure_code: 'MINI_APP_URL_NOT_CONFIGURED',
    });
    await api.sendMessage({
      chat_id: message.chat.id,
      text: getMessage('MINI_APP_NOT_CONFIGURED', language),
    });
    return { ok: false, code: 'MINI_APP_URL_NOT_CONFIGURED' };
  }

  await api.sendMessage({
    chat_id: message.chat.id,
    text: getMessage('START_WELCOME', language, { catalogName }),
    reply_markup: {
      inline_keyboard: [[{
        text: getMessage('OPEN_MINI_APP', language),
        web_app: { url },
      }]],
    },
  });
  return { ok: true, command: 'start' };
}
