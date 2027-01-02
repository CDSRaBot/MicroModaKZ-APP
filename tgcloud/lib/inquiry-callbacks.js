import { getHandlerTelegramId, requireActiveHandlerAdministrator } from './auth.js';
import {
  closeInquiry,
  getInquiryMode,
  getRetryableInquiryIds,
  InquiryError,
  retryInquiryNotifications,
  setInquiryMode,
} from './inquiries.js';
import { getMessage, selectLocale } from './localization.js';

const CALLBACK_PATTERN = /^inquiry\.(mode):(on|off)$/u;
const INQUIRY_CALLBACK_PATTERN = /^inquiry\.(admin_close|customer_close|admin_reply|admin_retry):([A-Za-z0-9_-]{1,48})$/u;

export function parseInquiryCallbackData(data) {
  if (typeof data !== 'string' || data.length > 64) return null;
  const modeMatch = data.match(CALLBACK_PATTERN);
  if (modeMatch) return { action: 'mode', enabled: modeMatch[2] === 'on' };

  const inquiryMatch = data.match(INQUIRY_CALLBACK_PATTERN);
  if (!inquiryMatch) return null;
  return { action: inquiryMatch[1], inquiry_id: inquiryMatch[2] };
}

function modeKeyboard(mode, retryableInquiryIds, language) {
  const toggle = mode ? 'off' : 'on';
  return {
    inline_keyboard: [
      [{
        text: getMessage(mode ? 'INQUIRY_MODE_DISABLE' : 'INQUIRY_MODE_ENABLE', language),
        callback_data: `inquiry.mode:${toggle}`,
      }],
      ...retryableInquiryIds.map((inquiryId) => [{
        text: getMessage('INQUIRY_RETRY_BUTTON', language, { inquiryId }),
        callback_data: `inquiry.admin_retry:${inquiryId}`,
      }]),
    ],
  };
}

function modePanelText(mode, language) {
  return getMessage('INQUIRY_MODE_STATUS', language, {
    status: getMessage(mode ? 'INQUIRY_MODE_ON' : 'INQUIRY_MODE_OFF', language),
  });
}

export function isInquirySettingsCommand(text) {
  return typeof text === 'string' && /^\/inquiry(?:@[A-Za-z0-9_]+)?$/u.test(text.trim());
}

export async function showInquirySettings(message, { api, repository } = {}) {
  if (!api || typeof api.sendMessage !== 'function') {
    throw new TypeError('Inquiry settings require an API client with sendMessage().');
  }
  if (!repository) throw new TypeError('Inquiry settings require a repository.');
  const language = selectLocale(message?.from?.language_code);
  if (message?.chat?.type !== 'private') {
    await api.sendMessage({
      chat_id: message.chat.id,
      text: getMessage('INQUIRY_MODE_COMMAND', language),
    });
    return { ok: false, code: 'PRIVATE_CHAT_REQUIRED' };
  }

  try {
    const actorId = getHandlerTelegramId(message);
    await requireActiveHandlerAdministrator(message, {}, repository);
    const mode = await getInquiryMode(repository);
    const retryableInquiryIds = await getRetryableInquiryIds(repository, actorId);
    await api.sendMessage({
      chat_id: message.chat.id,
      text: modePanelText(mode, language),
      reply_markup: modeKeyboard(mode, retryableInquiryIds, language),
    });
    return { ok: true, mode, retryable_count: retryableInquiryIds.length };
  } catch (error) {
    if (error?.code !== 'ADMIN_NOT_AUTHORIZED' && error?.code !== 'AUTHENTICATION_REQUIRED') {
      throw error;
    }
    await api.sendMessage({
      chat_id: message.chat.id,
      text: getMessage('ADMIN_NOT_AUTHORIZED', language),
    });
    return { ok: false, code: 'ADMIN_NOT_AUTHORIZED' };
  }
}

function callbackFailureText(error, language) {
  if (error?.code === 'ADMIN_NOT_AUTHORIZED') return getMessage('ADMIN_NOT_AUTHORIZED', language);
  if (error?.code === 'AUTHENTICATION_REQUIRED') return getMessage('ADMIN_NOT_AUTHORIZED', language);
  if (error?.code === 'INQUIRY_RETRY_NOTHING') return getMessage('INQUIRY_RETRY_NOTHING', language);
  return getMessage('INQUIRY_ACTION_FAILED', language);
}

export async function handleInquiryCallbackQuery(callbackQuery, {
  api,
  repository,
  now,
} = {}) {
  if (!api || typeof api.answerCallbackQuery !== 'function') {
    throw new TypeError('Inquiry callbacks require an API client with answerCallbackQuery().');
  }
  if (!repository) throw new TypeError('Inquiry callbacks require a repository.');
  const language = selectLocale(callbackQuery?.from?.language_code);
  const action = parseInquiryCallbackData(callbackQuery?.data);
  if (!action) {
    await api.answerCallbackQuery({
      callback_query_id: callbackQuery?.id,
      text: getMessage('INQUIRY_ACTION_FAILED', language),
      show_alert: true,
    });
    return { ok: false, code: 'INVALID_INPUT' };
  }

  try {
    const actorId = getHandlerTelegramId(callbackQuery);
    let text;
    if (action.action === 'mode') {
      await requireActiveHandlerAdministrator(callbackQuery, {}, repository);
      await setInquiryMode(repository, actorId, action.enabled, { now });
      text = getMessage('INQUIRY_MODE_UPDATED', language);
    } else if (action.action === 'customer_close') {
      await closeInquiry(repository, actorId, action.inquiry_id, 'customer', { now });
      text = getMessage('INQUIRY_CLOSE_SUCCESS', language);
    } else if (action.action === 'admin_close') {
      await requireActiveHandlerAdministrator(callbackQuery, {}, repository);
      await closeInquiry(repository, actorId, action.inquiry_id, 'admin', { now });
      text = getMessage('INQUIRY_CLOSE_SUCCESS', language);
    } else if (action.action === 'admin_retry') {
      const counts = await retryInquiryNotifications({
        api,
        repository,
        actorTelegramId: actorId,
        inquiryId: action.inquiry_id,
        language,
        now,
      });
      if (counts.attempted === 0) text = getMessage('INQUIRY_RETRY_NOTHING', language);
      else text = getMessage('INQUIRY_RETRY_SUMMARY', language, counts);
    } else {
      await requireActiveHandlerAdministrator(callbackQuery, {}, repository);
      text = getMessage('INQUIRY_ADMIN_REPLY_HINT', language);
    }

    await api.answerCallbackQuery({
      callback_query_id: callbackQuery?.id,
      text,
    });
    return { ok: true, action: action.action };
  } catch (error) {
    if (!(error instanceof InquiryError) && error?.name !== 'AuthError') throw error;
    await api.answerCallbackQuery({
      callback_query_id: callbackQuery?.id,
      text: callbackFailureText(error, language),
      show_alert: true,
    });
    return { ok: false, code: error.code ?? 'INQUIRY_ACTION_FAILED' };
  }
}
