import { getMessage, selectLocale } from './localization.js';

const COPYABLE_MESSAGE_FIELDS = Object.freeze([
  'text',
  'photo',
  'video',
  'document',
  'audio',
  'voice',
  'video_note',
  'animation',
  'sticker',
  'contact',
  'location',
  'venue',
  'poll',
  'dice',
  'game',
]);

function requiredMethod(repository, name) {
  if (!repository || typeof repository[name] !== 'function') {
    throw new TypeError(`Inquiry relay repository must implement ${name}().`);
  }
  return repository[name].bind(repository);
}

function validTelegramId(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function supportedMessage(message) {
  return COPYABLE_MESSAGE_FIELDS.some((field) => message?.[field] !== undefined);
}

export function isInquiryRelayCandidate(message) {
  return message?.chat?.type === 'private'
    && validTelegramId(message?.from?.id)
    && message.chat.id === message.from.id
    && Number.isSafeInteger(message.message_id)
    && message.message_id > 0
    && supportedMessage(message);
}

function errorCategory(error) {
  const code = error?.code;
  if (code === 429) return 'BOT_API_RATE_LIMIT';
  if (code === 403) return 'BOT_API_FORBIDDEN';
  if (code === 400 || code === 401) return 'BOT_API_REJECTED';
  if (Number.isSafeInteger(code) && code >= 500) return 'BOT_API_SERVER_OUTCOME_UNKNOWN';
  if (Number.isSafeInteger(code) && code >= 400) return 'BOT_API_REJECTED';
  return 'BOT_API_OUTCOME_UNKNOWN';
}

function deliveryKey(inquiryId, sourceChatId, sourceMessageId, recipientTelegramId) {
  return `relayed_message:${inquiryId}:${sourceChatId}:${sourceMessageId}:${recipientTelegramId}`;
}

async function findCustomerThread(repository, customerTelegramId) {
  const customer = await requiredMethod(repository, 'findCustomerByTelegramId')(customerTelegramId);
  if (!customer || customer.telegram_id !== customerTelegramId) return null;
  const thread = await requiredMethod(repository, 'findInquiryThreadByCustomerId')(customer.id);
  if (!thread || thread.status !== 'open' || !thread.inquiry_id) return null;
  const inquiry = await requiredMethod(repository, 'findInquiryById')(thread.inquiry_id);
  if (!inquiry || inquiry.status !== 'open' || inquiry.customer_id !== customer.id) return null;
  return { customer, inquiry };
}

async function findAdministratorReply(repository, administratorTelegramId, repliedMessageId) {
  const administrator = await requiredMethod(repository, 'findAdministratorByTelegramId')(
    administratorTelegramId,
  );
  if (!administrator
    || administrator.telegram_id !== administratorTelegramId
    || administrator.is_active !== true) return null;

  const notification = await requiredMethod(repository, 'findInquiryDeliveryByMessageId')(
    repliedMessageId,
    administratorTelegramId,
  );
  if (!notification
    || notification.kind !== 'admin_notification'
    || notification.status !== 'delivered'
    || notification.recipient_telegram_id !== administratorTelegramId) return null;

  const inquiry = await requiredMethod(repository, 'findInquiryById')(notification.inquiry_id);
  if (!inquiry || inquiry.status !== 'open') return null;
  const customer = await requiredMethod(repository, 'findCustomerById')(inquiry.customer_id);
  if (!customer
    || customer.id !== inquiry.customer_id
    || !validTelegramId(customer.telegram_id)) return null;
  return { administrator, notification, inquiry, customer };
}

async function findOrCreateDelivery(repository, row) {
  const findDelivery = requiredMethod(repository, 'findInquiryDeliveryByKey');
  const existing = await findDelivery(row.delivery_key);
  if (existing) return existing;
  const inserted = await requiredMethod(repository, 'insertInquiryDelivery')(row);
  if (inserted) return inserted;
  const concurrent = await findDelivery(row.delivery_key);
  if (concurrent) return concurrent;
  throw new Error('Inquiry relay delivery persistence failed.');
}

async function relayToRecipient({
  api,
  repository,
  message,
  inquiry,
  recipientTelegramId,
  direction,
  language,
  now,
}) {
  const row = {
    delivery_key: deliveryKey(
      inquiry.inquiry_id,
      message.chat.id,
      message.message_id,
      recipientTelegramId,
    ),
    inquiry_id: inquiry.inquiry_id,
    kind: 'relayed_message',
    recipient_telegram_id: recipientTelegramId,
    source_chat_id: message.chat.id,
    source_message_id: message.message_id,
    telegram_message_id: null,
    status: 'pending',
    attempt_count: 0,
    last_error: null,
    updated_at: now,
  };
  const delivery = await findOrCreateDelivery(repository, row);
  const retryableFailure = delivery.status === 'failed'
    && ['BOT_API_RATE_LIMIT', 'BOT_API_FORBIDDEN'].includes(delivery.last_error);
  if (delivery.status !== 'pending' && !retryableFailure) {
    return { status: delivery.status, attempted: false };
  }
  if (!Number.isSafeInteger(delivery.attempt_count)
    || delivery.attempt_count < 0
    || !Number.isSafeInteger(delivery.attempt_count + 1)) {
    throw new Error('Inquiry relay delivery attempt count is invalid.');
  }

  const claim = await requiredMethod(repository, 'claimInquiryDelivery')(
    delivery.delivery_key,
    delivery.status,
    delivery.attempt_count,
    now,
  );
  if (!claim) {
    const current = await requiredMethod(repository, 'findInquiryDeliveryByKey')(delivery.delivery_key);
    if (!current) throw new Error('Inquiry relay delivery persistence failed.');
    return { status: current.status, attempted: false };
  }

  const attempt = {
    ...delivery,
    status: 'in_flight',
    attempt_count: delivery.attempt_count + 1,
  };
  const currentInquiry = await requiredMethod(repository, 'findInquiryById')(inquiry.inquiry_id);
  if (!currentInquiry || currentInquiry.status !== 'open') {
    const updated = await requiredMethod(repository, 'updateInquiryDelivery')(
      delivery.delivery_key,
      attempt.attempt_count,
      {
        status: 'failed',
        last_error: 'INQUIRY_CLOSED_BEFORE_RELAY',
        updated_at: now,
      },
    );
    if (!updated) throw new Error('Inquiry relay delivery state update conflicted.');
    return { status: 'failed', attempted: false };
  }

  let changes;
  try {
    await api.sendMessage({
      chat_id: recipientTelegramId,
      text: getMessage('INQUIRY_RELAY_TAG', language, { inquiryId: inquiry.inquiry_id }),
    });
    const copied = await api.copyMessage({
      chat_id: recipientTelegramId,
      from_chat_id: message.chat.id,
      message_id: message.message_id,
    });
    if (!Number.isSafeInteger(copied?.message_id)) {
      changes = { status: 'unknown', last_error: 'BOT_API_OUTCOME_UNKNOWN' };
    } else {
      changes = {
        status: 'delivered',
        last_error: null,
        telegram_message_id: copied.message_id,
      };
    }
  } catch (error) {
    const category = errorCategory(error);
    changes = {
      status: category === 'BOT_API_OUTCOME_UNKNOWN' || category.startsWith('BOT_API_SERVER_')
        ? 'unknown'
        : 'failed',
      last_error: category,
    };
  }

  const updated = await requiredMethod(repository, 'updateInquiryDelivery')(
    delivery.delivery_key,
    attempt.attempt_count,
    { ...changes, updated_at: now },
  );
  if (!updated) throw new Error('Inquiry relay delivery state update conflicted.');
  return { status: changes.status, attempted: true };
}

export async function relayInquiryMessage({
  api,
  repository,
  message,
  now = new Date(),
} = {}) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new TypeError('Inquiry relay now must be a valid Date.');
  }
  if (!api || typeof api.sendMessage !== 'function' || typeof api.copyMessage !== 'function') {
    throw new TypeError('Inquiry relay API must implement sendMessage() and copyMessage().');
  }
  if (!isInquiryRelayCandidate(message)) {
    return { handled: false, code: 'UNSUPPORTED_MESSAGE' };
  }

  const telegramId = message.from.id;
  const language = selectLocale(message.from.language_code);
  let inquiry;
  let recipients;

  const repliedMessageId = message.reply_to_message?.message_id;
  const adminReply = Number.isSafeInteger(repliedMessageId) && repliedMessageId > 0
    ? await findAdministratorReply(repository, telegramId, repliedMessageId)
    : null;
  const customerThread = adminReply ? null : await findCustomerThread(repository, telegramId);
  if (adminReply) {
    inquiry = adminReply.inquiry;
    recipients = [adminReply.customer.telegram_id];
  } else if (customerThread) {
    inquiry = customerThread.inquiry;
    const administrators = await requiredMethod(repository, 'findActiveAdministrators')();
    if (!Array.isArray(administrators)) {
      throw new TypeError('Inquiry relay repository must return administrators as an array.');
    }
    recipients = administrators.filter((admin) => admin?.is_active === true);
    if (recipients.some((admin) => !validTelegramId(admin.telegram_id))) {
      throw new TypeError('Inquiry relay repository returned an invalid active administrator.');
    }
    recipients = recipients.map((admin) => admin.telegram_id);
  } else {
    return { handled: false, code: 'NO_ACTIVE_INQUIRY' };
  }

  const counts = { attempted: 0, delivered: 0, failed: 0, unknown: 0, skipped: 0 };
  for (const recipientTelegramId of recipients) {
    const result = await relayToRecipient({
      api,
      repository,
      message,
      inquiry,
      recipientTelegramId,
      language,
      now,
    });
    if (result.attempted) counts.attempted += 1;
    else counts.skipped += 1;
    if (result.status === 'delivered') counts.delivered += 1;
    else if (result.status === 'failed') counts.failed += 1;
    else if (result.status === 'unknown') counts.unknown += 1;
  }

  return {
    handled: true,
    inquiry_id: inquiry.inquiry_id,
    direction: adminReply ? 'administrator_to_customer' : 'customer_to_administrators',
    deliveries: counts,
  };
}
