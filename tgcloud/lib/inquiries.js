import {
  validateProductId,
  validateQuantity,
  validateSubmissionId,
} from './validation.js';

const SETTING_KEY = 'inquiry_mode';
const DELIVERY_LABELS = Object.freeze({
  kk: Object.freeze({
    customerTitle: 'Себет бойынша өтініш',
    adminTitle: 'Жаңа өтініш',
    inquiryId: 'Өтініш ID',
    telegramId: 'Telegram ID',
    items: 'Тауарлар',
    total: 'Барлығы',
    quantity: 'саны',
    reply: 'Жауап беру',
    replyHint: 'Жауап беру үшін осы хабарламаға Reply арқылы жауап беріңіз.',
    retry: 'Қайталау',
    close: 'Өтінішті жабу',
    savedNotDelivered: 'Өтініш сақталды, бірақ оны чатта жариялау расталмады.',
  }),
  ru: Object.freeze({
    customerTitle: 'Запрос по корзине',
    adminTitle: 'Новый запрос',
    inquiryId: 'ID запроса',
    telegramId: 'Telegram ID',
    items: 'Товары',
    total: 'Итого',
    quantity: 'шт.',
    reply: 'Ответить',
    replyHint: 'Чтобы ответить покупателю, используйте Reply на это сообщение.',
    retry: 'Повторить отправку',
    close: 'Закрыть запрос',
    savedNotDelivered: 'Запрос сохранён, но его публикация в чате не подтверждена.',
  }),
  en: Object.freeze({
    customerTitle: 'Cart inquiry',
    adminTitle: 'New inquiry',
    inquiryId: 'Inquiry ID',
    telegramId: 'Telegram ID',
    items: 'Items',
    total: 'Total',
    quantity: 'qty',
    reply: 'Reply',
    replyHint: 'Reply to this message to respond to the customer.',
    retry: 'Retry notification',
    close: 'Close inquiry',
    savedNotDelivered: 'The inquiry was saved, but its chat publication was not confirmed.',
  }),
});

export class InquiryError extends Error {
  constructor(code, field) {
    super(code);
    this.name = 'InquiryError';
    this.code = code;
    this.field = field;
  }
}

function repositoryMethod(repository, name) {
  if (!repository || typeof repository[name] !== 'function') {
    throw new TypeError(`Inquiry repository must implement ${name}().`);
  }
  return repository[name].bind(repository);
}

function validTelegramId(telegramId) {
  if (!Number.isSafeInteger(telegramId) || telegramId <= 0) {
    throw new InquiryError('AUTHENTICATION_REQUIRED');
  }
  return telegramId;
}

function assertCustomer(customer, telegramId) {
  if (!customer || customer.telegram_id !== telegramId) {
    throw new InquiryError('CUSTOMER_NOT_FOUND');
  }
  return customer;
}

function conflictSignal(error) {
  const code = String(error?.code ?? '').toUpperCase();
  const message = String(error?.message ?? '');
  return code === 'CONFLICT'
    || code.includes('UNIQUE')
    || code.includes('PRIMARYKEY')
    || code.includes('PRIMARY_KEY')
    || /(?:UNIQUE|PRIMARY KEY) constraint failed/iu.test(message);
}

function currentTime(options) {
  return options.now instanceof Date ? options.now : new Date();
}

function makeInquiryId() {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return `inq_${uuid}`;
  return `inq_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
}

function inquiryResponse(inquiry, replayed) {
  return {
    inquiry_id: inquiry.inquiry_id,
    status: inquiry.status,
    items: inquiry.items_snapshot,
    total_kzt: inquiry.total_kzt,
    submission_id: inquiry.submission_id,
    replayed,
  };
}

async function findActiveInquiry(repository, customerId, now) {
  const thread = await repositoryMethod(repository, 'findInquiryThreadByCustomerId')(customerId);
  if (!thread || thread.status !== 'open') return null;

  const inquiry = await repositoryMethod(repository, 'findInquiryById')(thread.inquiry_id);
  if (!inquiry) throw new InquiryError('INQUIRY_DATA_INCONSISTENT');
  if (inquiry.status === 'closed') {
    const released = await repositoryMethod(repository, 'releaseActiveThread')(
      customerId,
      inquiry.inquiry_id,
      now,
    );
    if (!released) {
      const currentThread = await repositoryMethod(repository, 'findInquiryThreadByCustomerId')(customerId);
      if (currentThread?.status === 'open' && currentThread.inquiry_id === inquiry.inquiry_id) {
        throw new InquiryError('INQUIRY_THREAD_CONFLICT');
      }
    }
    return null;
  }
  return inquiry;
}

async function claimExistingInquiry(repository, inquiry, now) {
  if (inquiry.status !== 'open') return inquiryResponse(inquiry, true);

  const claimed = await repositoryMethod(repository, 'claimActiveThread')(
    inquiry.customer_id,
    inquiry.inquiry_id,
    now,
  );
  if (claimed) return inquiryResponse(inquiry, true);

  const active = await findActiveInquiry(repository, inquiry.customer_id, now);
  if (active?.inquiry_id === inquiry.inquiry_id) return inquiryResponse(inquiry, true);
  throw new InquiryError('ACTIVE_INQUIRY');
}

async function resolveCustomer(repository, telegramId) {
  const customerId = validTelegramId(telegramId);
  const customer = await repositoryMethod(repository, 'findCustomerByTelegramId')(customerId);
  return assertCustomer(customer, customerId);
}

export async function getInquiryMode(repository) {
  const setting = await repositoryMethod(repository, 'findStoreSetting')(SETTING_KEY);
  return setting?.value === true;
}

export async function setInquiryMode(repository, actorTelegramId, enabled, options = {}) {
  const actorId = validTelegramId(actorTelegramId);
  if (typeof enabled !== 'boolean') throw new InquiryError('INVALID_INQUIRY_MODE');

  const administrator = await repositoryMethod(repository, 'findAdministratorByTelegramId')(actorId);
  if (!administrator || administrator.telegram_id !== actorId || administrator.is_active !== true) {
    throw new InquiryError('ADMIN_NOT_AUTHORIZED');
  }

  const now = currentTime(options);
  const setting = await repositoryMethod(repository, 'upsertStoreSetting')({
    key: SETTING_KEY,
    value: enabled,
    updated_by_telegram_id: actorId,
    updated_at: now,
  });
  if (!setting || setting.value !== enabled || setting.updated_by_telegram_id !== actorId) {
    throw new InquiryError('SETTING_PERSISTENCE_FAILED');
  }
  return { mode: setting.value, updated_at: setting.updated_at };
}

function snapshotAttributes(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return JSON.parse(JSON.stringify(value));
}

async function buildInquirySnapshot(repository, customerId) {
  const cart = await repositoryMethod(repository, 'findCartByCustomerId')(customerId);
  if (!cart || cart.customer_id !== customerId) throw new InquiryError('EMPTY_CART');

  const cartItems = await repositoryMethod(repository, 'findCartItemsByCartId')(cart.id);
  if (!Array.isArray(cartItems) || cartItems.length === 0) throw new InquiryError('EMPTY_CART');

  const items = [];
  for (const cartItem of cartItems) {
    try {
      validateProductId(cartItem.product_id);
      validateQuantity(cartItem.quantity);
    } catch {
      throw new InquiryError('INVALID_CART');
    }

    const product = await repositoryMethod(repository, 'findProductById')(cartItem.product_id);
    if (!product) throw new InquiryError('PRODUCT_NOT_FOUND', 'product_id');
    if (product.is_published !== true || product.availability_status !== 'in_stock') {
      throw new InquiryError('PRODUCT_UNAVAILABLE', 'product_id');
    }
    if (!Number.isSafeInteger(product.price_kzt) || product.price_kzt < 0) {
      throw new InquiryError('INVALID_CART');
    }

    const lineTotal = product.price_kzt * cartItem.quantity;
    if (!Number.isSafeInteger(lineTotal)) throw new InquiryError('INVALID_CART');
    items.push({
      product_id: product.id,
      name: String(product.name),
      attributes: snapshotAttributes(product.attributes),
      quantity: cartItem.quantity,
      unit_price_kzt: product.price_kzt,
      line_total_kzt: lineTotal,
    });
  }

  const total = items.reduce((sum, item) => sum + item.line_total_kzt, 0);
  if (!Number.isSafeInteger(total)) throw new InquiryError('INVALID_CART');
  return { items, total_kzt: total };
}

async function removeUnclaimedInquiry(repository, inquiryId) {
  const removed = await repositoryMethod(repository, 'deleteInquiry')(inquiryId);
  if (!removed) throw new InquiryError('INQUIRY_PERSISTENCE_FAILED');
}

export async function submitInquiry(repository, telegramId, input = {}, options = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new InquiryError('INVALID_INPUT');
  }
  for (const field of ['customer_id', 'telegram_id', 'user_id', 'userId', 'telegramId']) {
    if (Object.hasOwn(input, field)) throw new InquiryError('INVALID_INPUT', field);
  }

  let submissionId;
  try {
    submissionId = validateSubmissionId(input.submission_id);
  } catch {
    throw new InquiryError('INVALID_SUBMISSION', 'submission_id');
  }
  const customer = await resolveCustomer(repository, telegramId);
  const now = currentTime(options);
  const findBySubmission = repositoryMethod(repository, 'findInquiryByCustomerSubmission');
  const existing = await findBySubmission(customer.id, submissionId);
  if (existing) return claimExistingInquiry(repository, existing, now);

  if (!(await getInquiryMode(repository))) throw new InquiryError('INQUIRY_MODE_DISABLED');
  const activeInquiry = await findActiveInquiry(repository, customer.id, now);
  if (activeInquiry) throw new InquiryError('ACTIVE_INQUIRY');

  const snapshot = await buildInquirySnapshot(repository, customer.id);
  const inquiry = {
    inquiry_id: (options.idFactory ?? makeInquiryId)(),
    customer_id: customer.id,
    submission_id: submissionId,
    items_snapshot: snapshot.items,
    total_kzt: snapshot.total_kzt,
    status: 'open',
    created_at: now,
    closed_at: null,
    closed_by_telegram_id: null,
  };

  let savedInquiry;
  try {
    savedInquiry = await repositoryMethod(repository, 'insertInquiry')(inquiry);
  } catch (error) {
    if (!conflictSignal(error)) throw error;
    const concurrentInquiry = await findBySubmission(customer.id, submissionId);
    if (concurrentInquiry) return claimExistingInquiry(repository, concurrentInquiry, now);
    throw new InquiryError('INQUIRY_PERSISTENCE_CONFLICT');
  }
  if (!savedInquiry) {
    const concurrentInquiry = await findBySubmission(customer.id, submissionId);
    if (concurrentInquiry) return claimExistingInquiry(repository, concurrentInquiry, now);
    throw new InquiryError('INQUIRY_PERSISTENCE_CONFLICT');
  }

  let claimed;
  try {
    claimed = await repositoryMethod(repository, 'claimActiveThread')(
      customer.id,
      savedInquiry.inquiry_id,
      now,
    );
  } catch (error) {
    await removeUnclaimedInquiry(repository, savedInquiry.inquiry_id);
    throw error;
  }
  if (!claimed) {
    await removeUnclaimedInquiry(repository, savedInquiry.inquiry_id);
    const active = await findActiveInquiry(repository, customer.id, now);
    if (active?.submission_id === submissionId) return inquiryResponse(active, true);
    throw new InquiryError('ACTIVE_INQUIRY');
  }

  return inquiryResponse(savedInquiry, false);
}

export async function closeInquiry(repository, actorTelegramId, inquiryId, actorType, options = {}) {
  const actorId = validTelegramId(actorTelegramId);
  if (typeof inquiryId !== 'string' || !inquiryId.trim()) {
    throw new InquiryError('INVALID_INQUIRY_ID', 'inquiry_id');
  }
  if (actorType !== 'customer' && actorType !== 'admin') {
    throw new InquiryError('INVALID_ACTOR');
  }

  const findInquiry = repositoryMethod(repository, 'findInquiryById');
  const inquiry = await findInquiry(inquiryId.trim());
  if (!inquiry) throw new InquiryError('INQUIRY_NOT_FOUND', 'inquiry_id');

  if (actorType === 'customer') {
    const customer = await resolveCustomer(repository, actorId);
    if (customer.id !== inquiry.customer_id) throw new InquiryError('INQUIRY_NOT_OWNED');
  } else {
    const administrator = await repositoryMethod(repository, 'findAdministratorByTelegramId')(actorId);
    if (!administrator || administrator.telegram_id !== actorId || administrator.is_active !== true) {
      throw new InquiryError('ADMIN_NOT_AUTHORIZED');
    }
  }

  const now = currentTime(options);
  const updatedInquiry = await repositoryMethod(repository, 'markInquiryClosed')(
    inquiry.inquiry_id,
    actorId,
    now,
  );
  const currentInquiry = updatedInquiry ?? await findInquiry(inquiry.inquiry_id);
  if (!currentInquiry || currentInquiry.status !== 'closed') {
    throw new InquiryError('INQUIRY_CLOSE_CONFLICT');
  }

  const released = await repositoryMethod(repository, 'releaseActiveThread')(
    inquiry.customer_id,
    inquiry.inquiry_id,
    now,
  );
  if (!released) {
    const thread = await repositoryMethod(repository, 'findInquiryThreadByCustomerId')(inquiry.customer_id);
    if (thread?.status === 'open' && thread.inquiry_id === inquiry.inquiry_id) {
      throw new InquiryError('INQUIRY_CLOSE_CONFLICT');
    }
  }

  return {
    inquiry_id: currentInquiry.inquiry_id,
    status: currentInquiry.status,
    closed_at: currentInquiry.closed_at,
    closed_by_telegram_id: currentInquiry.closed_by_telegram_id,
  };
}

function deliveryLabels(language) {
  const locale = ['kk', 'ru', 'en'].includes(language) ? language : 'ru';
  return DELIVERY_LABELS[locale];
}

function messageText(value, field) {
  if (typeof value !== 'string' || !value.trim()) throw new InquiryError('INVALID_INQUIRY_DATA', field);
  return value.replace(/[\r\n]+/gu, ' ').trim();
}

function formatInquiryMoney(value, language) {
  if (!Number.isSafeInteger(value) || value < 0) throw new InquiryError('INVALID_INQUIRY_DATA', 'total_kzt');
  const locale = language === 'kk' ? 'kk-KZ' : language === 'en' ? 'en-US' : 'ru-KZ';
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value);
}

function inquiryLines(inquiry, language) {
  if (!Array.isArray(inquiry?.items_snapshot) || inquiry.items_snapshot.length === 0) {
    throw new InquiryError('INVALID_INQUIRY_DATA', 'items_snapshot');
  }
  const labels = deliveryLabels(language);
  const itemLines = inquiry.items_snapshot.map((item, index) => {
    if (!item || typeof item !== 'object'
      || !Number.isSafeInteger(item.quantity) || item.quantity <= 0
      || !Number.isSafeInteger(item.unit_price_kzt) || item.unit_price_kzt < 0
      || !Number.isSafeInteger(item.line_total_kzt) || item.line_total_kzt < 0) {
      throw new InquiryError('INVALID_INQUIRY_DATA', `items_snapshot[${index}]`);
    }
    const name = messageText(item.name, `items_snapshot[${index}].name`);
    const productId = messageText(item.product_id, `items_snapshot[${index}].product_id`);
    return `- ${name} (${productId}) — ${item.quantity} ${labels.quantity} × `
      + `${formatInquiryMoney(item.unit_price_kzt, language)} KZT = `
      + `${formatInquiryMoney(item.line_total_kzt, language)} KZT`;
  });
  return [
    `${labels.inquiryId}: ${messageText(inquiry.inquiry_id, 'inquiry_id')}`,
    `${labels.items}:`,
    ...itemLines,
    `${labels.total}: ${formatInquiryMoney(inquiry.total_kzt, language)} KZT`,
  ];
}

function callbackData(action, inquiryId) {
  const value = `inquiry.${action}:${inquiryId}`;
  if (value.length > 64) throw new InquiryError('INVALID_INQUIRY_ID', 'inquiry_id');
  return value;
}

export function renderCustomerInquiryMessage(inquiry, language) {
  const labels = deliveryLabels(language);
  return [labels.customerTitle, ...inquiryLines(inquiry, language)].join('\n');
}

export function renderAdminInquiryNotification(inquiry, customer, language) {
  const labels = deliveryLabels(language);
  if (!Number.isSafeInteger(customer?.telegram_id) || customer.telegram_id <= 0) {
    throw new InquiryError('INVALID_INQUIRY_DATA', 'customer.telegram_id');
  }
  const identity = typeof customer.username === 'string' && customer.username.trim()
    ? `@${customer.username.trim().replace(/^@/u, '')}`
    : typeof customer.display_name === 'string' && customer.display_name.trim()
      ? messageText(customer.display_name, 'customer.display_name')
      : String(customer.telegram_id);
  return [
    labels.adminTitle,
    ...inquiryLines(inquiry, language),
    `${labels.telegramId}: ${customer.telegram_id}`,
    identity,
    labels.replyHint,
  ].join('\n');
}

function inquiryKeyboard(action, inquiry, language) {
  const labels = deliveryLabels(language);
  const inquiryId = messageText(inquiry.inquiry_id, 'inquiry_id');
  if (action === 'customer') {
    return {
      inline_keyboard: [[{
        text: labels.close,
        callback_data: callbackData('customer_close', inquiryId),
      }]],
    };
  }
  return {
    inline_keyboard: [[
      { text: labels.reply, callback_data: callbackData('admin_reply', inquiryId) },
      { text: labels.close, callback_data: callbackData('admin_close', inquiryId) },
      { text: labels.retry, callback_data: callbackData('admin_retry', inquiryId) },
    ]],
  };
}

function requiredDeliveryMethod(repository, name) {
  return repositoryMethod(repository, name);
}

async function findOrCreateDelivery(repository, row) {
  const findDelivery = requiredDeliveryMethod(repository, 'findInquiryDeliveryByKey');
  const existing = await findDelivery(row.delivery_key);
  if (existing) return existing;
  const inserted = await requiredDeliveryMethod(repository, 'insertInquiryDelivery')(row);
  if (inserted) return inserted;
  const concurrent = await findDelivery(row.delivery_key);
  if (concurrent) return concurrent;
  throw new InquiryError('INQUIRY_DELIVERY_PERSISTENCE_FAILED');
}

async function claimDelivery(repository, delivery, now, allowFailed = false) {
  const retryableFailure = allowFailed
    && delivery.status === 'failed'
    && ['BOT_API_RATE_LIMIT', 'BOT_API_FORBIDDEN'].includes(delivery.last_error);
  if (delivery.status !== 'pending' && !retryableFailure) return { delivery, claimed: false };
  if (!Number.isSafeInteger(delivery.attempt_count) || delivery.attempt_count < 0
    || !Number.isSafeInteger(delivery.attempt_count + 1)) {
    throw new InquiryError('INQUIRY_DELIVERY_PERSISTENCE_FAILED');
  }
  const claimed = await requiredDeliveryMethod(repository, 'claimInquiryDelivery')(
    delivery.delivery_key,
    delivery.status,
    delivery.attempt_count,
    now,
  );
  if (!claimed) {
    const current = await requiredDeliveryMethod(repository, 'findInquiryDeliveryByKey')(delivery.delivery_key);
    if (!current) throw new InquiryError('INQUIRY_DELIVERY_PERSISTENCE_FAILED');
    return { delivery: current, claimed: false };
  }
  return {
    delivery: {
      ...delivery,
      status: 'in_flight',
      attempt_count: delivery.attempt_count + 1,
      updated_at: now,
    },
    claimed: true,
  };
}

function deliveryFailure(error) {
  const code = error?.code;
  if (code === 429) return { status: 'failed', last_error: 'BOT_API_RATE_LIMIT' };
  if (code === 403) return { status: 'failed', last_error: 'BOT_API_FORBIDDEN' };
  if (code === 400 || code === 401) return { status: 'failed', last_error: 'BOT_API_REJECTED' };
  if (Number.isSafeInteger(code) && code >= 500) {
    return { status: 'unknown', last_error: 'BOT_API_SERVER_OUTCOME_UNKNOWN' };
  }
  if (Number.isSafeInteger(code) && code >= 400) {
    return { status: 'failed', last_error: 'BOT_API_REJECTED' };
  }
  return { status: 'unknown', last_error: 'BOT_API_OUTCOME_UNKNOWN' };
}

async function finishDelivery(repository, delivery, changes, now) {
  const updated = await requiredDeliveryMethod(repository, 'updateInquiryDelivery')(
    delivery.delivery_key,
    delivery.attempt_count,
    { ...changes, updated_at: now },
  );
  if (!updated) throw new InquiryError('INQUIRY_DELIVERY_PERSISTENCE_CONFLICT');
}

async function attemptDelivery({
  api,
  repository,
  row,
  send,
  needsMessageId = false,
  now,
  allowFailedRetry = false,
}) {
  const delivery = await findOrCreateDelivery(repository, row);
  const attempt = await claimDelivery(repository, delivery, now, allowFailedRetry);
  if (!attempt.claimed) return { status: attempt.delivery.status, attempted: false };

  let changes;
  try {
    const result = await send();
    if (needsMessageId && !Number.isSafeInteger(result?.message_id)) {
      throw new Error('Bot API response did not contain a message ID.');
    }
    changes = {
      status: 'delivered',
      last_error: null,
      ...(needsMessageId ? { telegram_message_id: result.message_id } : {}),
    };
  } catch (error) {
    changes = deliveryFailure(error);
  }

  await finishDelivery(repository, attempt.delivery, changes, now);
  return { status: changes.status, attempted: true };
}

async function recordMissingQueryId(repository, row, now) {
  const existing = await requiredDeliveryMethod(repository, 'findInquiryDeliveryByKey')(row.delivery_key);
  if (existing) return existing;
  const delivery = await requiredDeliveryMethod(repository, 'insertInquiryDelivery')({
    ...row,
    status: 'failed',
    attempt_count: 0,
    last_error: 'WEB_APP_QUERY_ID_MISSING',
    updated_at: now,
  });
  if (delivery) return delivery;
  const concurrent = await requiredDeliveryMethod(repository, 'findInquiryDeliveryByKey')(row.delivery_key);
  if (concurrent) return concurrent;
  throw new InquiryError('INQUIRY_DELIVERY_PERSISTENCE_FAILED');
}

export async function retryInquiryNotifications({
  api,
  repository,
  actorTelegramId,
  inquiryId,
  language,
  now = new Date(),
} = {}) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new TypeError('Inquiry delivery now must be a valid Date.');
  }
  if (!api || typeof api.sendMessage !== 'function') {
    throw new TypeError('Inquiry delivery retry API must implement sendMessage().');
  }
  const actorId = validTelegramId(actorTelegramId);
  const administrator = await requiredDeliveryMethod(repository, 'findAdministratorByTelegramId')(actorId);
  if (!administrator || administrator.telegram_id !== actorId || administrator.is_active !== true) {
    throw new InquiryError('ADMIN_NOT_AUTHORIZED');
  }
  if (typeof inquiryId !== 'string' || !inquiryId.trim()) {
    throw new InquiryError('INVALID_INQUIRY_ID', 'inquiry_id');
  }

  const inquiry = await requiredDeliveryMethod(repository, 'findInquiryById')(inquiryId.trim());
  if (!inquiry) throw new InquiryError('INQUIRY_NOT_FOUND', 'inquiry_id');
  const customer = await requiredDeliveryMethod(repository, 'findCustomerById')(inquiry.customer_id);
  if (!customer || customer.id !== inquiry.customer_id) throw new InquiryError('CUSTOMER_NOT_FOUND');
  const deliveries = await requiredDeliveryMethod(repository, 'findRetryableInquiryDeliveries')(inquiry.inquiry_id);
  if (!Array.isArray(deliveries)) {
    throw new TypeError('Inquiry repository must return retryable deliveries as an array.');
  }

  const counts = { attempted: 0, delivered: 0, failed: 0, unknown: 0, skipped: 0 };
  for (const delivery of deliveries) {
    if (!['admin_notification', 'relayed_message'].includes(delivery.kind)
      || delivery.status !== 'failed'
      || !['BOT_API_RATE_LIMIT', 'BOT_API_FORBIDDEN'].includes(delivery.last_error)) {
      counts.skipped += 1;
      continue;
    }
    let send;
    let needsMessageId = false;
    if (delivery.kind === 'admin_notification') {
      const recipient = await requiredDeliveryMethod(repository, 'findAdministratorByTelegramId')(
        delivery.recipient_telegram_id,
      );
      if (!recipient || recipient.telegram_id !== delivery.recipient_telegram_id || recipient.is_active !== true) {
        counts.skipped += 1;
        continue;
      }
      send = () => api.sendMessage({
        chat_id: recipient.telegram_id,
        text: renderAdminInquiryNotification(inquiry, customer, language),
        reply_markup: inquiryKeyboard('admin', inquiry, language),
      });
      needsMessageId = true;
    } else {
      if (typeof api.copyMessage !== 'function'
        || !Number.isSafeInteger(delivery.source_chat_id)
        || delivery.source_chat_id <= 0
        || !Number.isSafeInteger(delivery.source_message_id)
        || delivery.source_message_id <= 0
        || inquiry.status !== 'open') {
        counts.skipped += 1;
        continue;
      }
      const recipient = await requiredDeliveryMethod(repository, 'findAdministratorByTelegramId')(
        delivery.recipient_telegram_id,
      );
      const isActiveAdministrator = recipient
        && recipient.telegram_id === delivery.recipient_telegram_id
        && recipient.is_active === true;
      const isOwnAdministratorReply = delivery.recipient_telegram_id === customer.telegram_id
        && delivery.source_chat_id === actorId;
      if (!isActiveAdministrator && !isOwnAdministratorReply) {
        counts.skipped += 1;
        continue;
      }
      send = async () => {
        await api.sendMessage({
          chat_id: delivery.recipient_telegram_id,
          text: `${deliveryLabels(language).inquiryId}: ${inquiry.inquiry_id}`,
        });
        return api.copyMessage({
          chat_id: delivery.recipient_telegram_id,
          from_chat_id: delivery.source_chat_id,
          message_id: delivery.source_message_id,
        });
      };
      needsMessageId = true;
    }
    const result = await attemptDelivery({
      api,
      repository,
      row: delivery,
      allowFailedRetry: true,
      needsMessageId,
      now,
      send,
    });
    if (result.attempted) counts.attempted += 1;
    else counts.skipped += 1;
    if (result.status === 'delivered') counts.delivered += 1;
    else if (result.status === 'failed') counts.failed += 1;
    else if (result.status === 'unknown') counts.unknown += 1;
  }
  return counts;
}

export async function getRetryableInquiryIds(repository, actorTelegramId) {
  const actorId = validTelegramId(actorTelegramId);
  const administrator = await requiredDeliveryMethod(repository, 'findAdministratorByTelegramId')(actorId);
  if (!administrator || administrator.telegram_id !== actorId || administrator.is_active !== true) {
    throw new InquiryError('ADMIN_NOT_AUTHORIZED');
  }
  const deliveries = await requiredDeliveryMethod(repository, 'findRetryableInquiryDeliveries')();
  if (!Array.isArray(deliveries)) {
    throw new TypeError('Inquiry repository must return retryable deliveries as an array.');
  }
  return [...new Set(deliveries
    .filter((delivery) => ['admin_notification', 'relayed_message'].includes(delivery.kind)
      && delivery.status === 'failed'
      && ['BOT_API_RATE_LIMIT', 'BOT_API_FORBIDDEN'].includes(delivery.last_error))
    .map((delivery) => delivery.inquiry_id))].slice(0, 10);
}

function deliveryRow(inquiry, kind, recipientId, now) {
  return {
    delivery_key: `${kind}:${inquiry.inquiry_id}:${recipientId}`,
    inquiry_id: inquiry.inquiry_id,
    kind,
    recipient_telegram_id: recipientId,
    source_chat_id: null,
    source_message_id: null,
    telegram_message_id: null,
    status: 'pending',
    attempt_count: 0,
    last_error: null,
    updated_at: now,
  };
}

export async function deliverInquiry({
  api,
  repository,
  inquiryId,
  telegramId,
  queryId,
  language,
  now = new Date(),
} = {}) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new TypeError('Inquiry delivery now must be a valid Date.');
  }
  if (!api || typeof api.answerWebAppQuery !== 'function' || typeof api.sendMessage !== 'function') {
    throw new TypeError('Inquiry delivery API must implement answerWebAppQuery() and sendMessage().');
  }
  const inquiry = await requiredDeliveryMethod(repository, 'findInquiryById')(inquiryId);
  if (!inquiry) throw new InquiryError('INQUIRY_NOT_FOUND', 'inquiry_id');
  const customer = await requiredDeliveryMethod(repository, 'findCustomerByTelegramId')(telegramId);
  if (!customer || customer.id !== inquiry.customer_id || customer.telegram_id !== telegramId) {
    throw new InquiryError('CUSTOMER_NOT_FOUND');
  }
  if (inquiry.status !== 'open') {
    return {
      publication_state: 'not_attempted',
      customer_control_state: 'not_attempted',
      administrator_notifications: { attempted: 0, delivered: 0, failed: 0, unknown: 0, skipped: 0 },
    };
  }
  const labels = deliveryLabels(language);
  const customerMessage = renderCustomerInquiryMessage(inquiry, language);
  const customerKeyboard = inquiryKeyboard('customer', inquiry, language);
  const adminMessage = renderAdminInquiryNotification(inquiry, customer, language);
  const adminKeyboard = inquiryKeyboard('admin', inquiry, language);
  const resultKeyRow = deliveryRow(inquiry, 'web_app_result', customer.telegram_id, now);
  let webAppDelivery;
  if (typeof queryId !== 'string' || !queryId.trim()) {
    webAppDelivery = await recordMissingQueryId(repository, resultKeyRow, now);
  } else {
    webAppDelivery = await attemptDelivery({
      api,
      repository,
      row: resultKeyRow,
      send: () => api.answerWebAppQuery({
        web_app_query_id: queryId,
        result: {
          type: 'article',
          id: inquiry.inquiry_id,
          title: labels.customerTitle,
          input_message_content: {
            message_text: customerMessage,
          },
          reply_markup: customerKeyboard,
        },
      }),
      now,
    });
  }

  let customerControl = { status: 'not_needed', attempted: false };
  if (webAppDelivery.status !== 'delivered') {
    const controlRow = deliveryRow(inquiry, 'customer_control', customer.telegram_id, now);
    customerControl = await attemptDelivery({
      api,
      repository,
      row: controlRow,
      send: () => api.sendMessage({
        chat_id: customer.telegram_id,
        text: `${labels.savedNotDelivered}\n${labels.inquiryId}: ${inquiry.inquiry_id}`,
        reply_markup: customerKeyboard,
      }),
      needsMessageId: true,
      now,
    });
  }

  const administrators = await requiredDeliveryMethod(repository, 'findActiveAdministrators')();
  if (!Array.isArray(administrators)) throw new TypeError('Inquiry repository must return administrators as an array.');
  const counts = { attempted: 0, delivered: 0, failed: 0, unknown: 0, skipped: 0 };
  for (const administrator of administrators) {
    if (administrator.is_active !== true) continue;
    if (!Number.isSafeInteger(administrator.telegram_id) || administrator.telegram_id <= 0) {
      throw new InquiryError('INVALID_ADMINISTRATOR_DATA');
    }
    const noticeRow = deliveryRow(inquiry, 'admin_notification', administrator.telegram_id, now);
    const notification = await attemptDelivery({
      api,
      repository,
      row: noticeRow,
      send: () => api.sendMessage({
        chat_id: administrator.telegram_id,
        text: adminMessage,
        reply_markup: adminKeyboard,
      }),
      needsMessageId: true,
      now,
    });
    if (notification.attempted) counts.attempted += 1;
    else counts.skipped += 1;
    if (notification.status === 'delivered') counts.delivered += 1;
    else if (notification.status === 'failed') counts.failed += 1;
    else if (notification.status === 'unknown') counts.unknown += 1;
  }

  return {
    publication_state: webAppDelivery.status,
    customer_control_state: customerControl.status,
    administrator_notifications: counts,
  };
}

export function createInquiryService(repository, options = {}) {
  return {
    getMode: () => getInquiryMode(repository),
    setMode: (actorTelegramId, enabled) => setInquiryMode(repository, actorTelegramId, enabled, options),
    submit: (telegramId, input) => submitInquiry(repository, telegramId, input, options),
    close: (actorTelegramId, inquiryId, actorType) =>
      closeInquiry(repository, actorTelegramId, inquiryId, actorType, options),
  };
}

export async function createInquiryRepository() {
  const [{ default: db, and, eq, inArray }, schema] = await Promise.all([
    import('sdk/db'),
    import('../schema.js'),
  ]);
  const {
    administrators,
    cart_inquiries,
    cart_items,
    carts,
    customers,
    inquiry_deliveries,
    inquiry_threads,
    products,
    store_settings,
  } = schema;

  return {
    findStoreSetting: async (key) => await db.select().from(store_settings)
      .where(eq(store_settings.key, key)).get(),
    upsertStoreSetting: async (row) => {
      const [setting] = await db.insert(store_settings).values(row)
        .onConflictDoUpdate({
          target: store_settings.key,
          set: {
            value: row.value,
            updated_by_telegram_id: row.updated_by_telegram_id,
            updated_at: row.updated_at,
          },
        })
        .returning()
        .run();
      return setting;
    },
    findAdministratorByTelegramId: async (id) => await db.select().from(administrators)
      .where(eq(administrators.telegram_id, id)).get(),
    findCustomerByTelegramId: async (id) => await db.select().from(customers)
      .where(eq(customers.telegram_id, id)).get(),
    findCustomerById: async (id) => await db.select().from(customers)
      .where(eq(customers.id, id)).get(),
    findCartByCustomerId: async (id) => await db.select().from(carts)
      .where(eq(carts.customer_id, id)).get(),
    findCartItemsByCartId: async (id) => await db.select().from(cart_items)
      .where(eq(cart_items.cart_id, id)).all(),
    findProductById: async (id) => await db.select().from(products)
      .where(eq(products.id, id)).get(),
    findInquiryByCustomerSubmission: async (customerId, submissionId) =>
      await db.select().from(cart_inquiries).where(and(
        eq(cart_inquiries.customer_id, customerId),
        eq(cart_inquiries.submission_id, submissionId),
      )).get(),
    findInquiryById: async (id) => await db.select().from(cart_inquiries)
      .where(eq(cart_inquiries.inquiry_id, id)).get(),
    findInquiryThreadByCustomerId: async (id) => await db.select().from(inquiry_threads)
      .where(eq(inquiry_threads.customer_id, id)).get(),
    findActiveAdministrators: async () => await db.select().from(administrators)
      .where(eq(administrators.is_active, true)).all(),
    insertInquiry: async (row) => {
      const [inquiry] = await db.insert(cart_inquiries).values(row).returning().run();
      return inquiry;
    },
    claimActiveThread: async (customerId, inquiryId, now) => {
      const result = await db.run(
        'INSERT INTO inquiry_threads (customer_id, inquiry_id, status, updated_at) '
          + "VALUES (:customer_id, :inquiry_id, 'open', :updated_at) "
          + 'ON CONFLICT(customer_id) DO UPDATE SET '
          + "inquiry_id = excluded.inquiry_id, status = 'open', updated_at = excluded.updated_at "
          + "WHERE inquiry_threads.status = 'closed' "
          + "OR (inquiry_threads.status = 'open' AND inquiry_threads.inquiry_id = excluded.inquiry_id)",
        {
          ':customer_id': customerId,
          ':inquiry_id': inquiryId,
          ':updated_at': Math.floor(now.getTime() / 1000),
        },
      );
      return result.rowsAffected === 1;
    },
    releaseActiveThread: async (customerId, inquiryId, now) => {
      const result = await db.run(
        "UPDATE inquiry_threads SET status = 'closed', inquiry_id = NULL, updated_at = :updated_at "
          + "WHERE customer_id = :customer_id AND inquiry_id = :inquiry_id AND status = 'open'",
        {
          ':customer_id': customerId,
          ':inquiry_id': inquiryId,
          ':updated_at': Math.floor(now.getTime() / 1000),
        },
      );
      return result.rowsAffected === 1;
    },
    deleteInquiry: async (id) => {
      const result = await db.delete(cart_inquiries).where(eq(cart_inquiries.inquiry_id, id)).run();
      return result.rowsAffected === 1;
    },
    markInquiryClosed: async (id, actorId, now) => {
      const [inquiry] = await db.update(cart_inquiries)
        .set({ status: 'closed', closed_at: now, closed_by_telegram_id: actorId })
        .where(and(
          eq(cart_inquiries.inquiry_id, id),
          eq(cart_inquiries.status, 'open'),
        ))
        .returning()
        .run();
      return inquiry;
    },
    findInquiryDeliveryByKey: async (key) => await db.select().from(inquiry_deliveries)
      .where(eq(inquiry_deliveries.delivery_key, key)).get(),
    findInquiryDeliveryByMessageId: async (messageId, recipientTelegramId) =>
      await db.select().from(inquiry_deliveries).where(and(
        eq(inquiry_deliveries.telegram_message_id, messageId),
        eq(inquiry_deliveries.recipient_telegram_id, recipientTelegramId),
        eq(inquiry_deliveries.kind, 'admin_notification'),
        eq(inquiry_deliveries.status, 'delivered'),
      )).get(),
    findRetryableInquiryDeliveries: async (inquiryId) => {
      const filters = [
        inArray(inquiry_deliveries.kind, ['admin_notification', 'relayed_message']),
        eq(inquiry_deliveries.status, 'failed'),
        inArray(inquiry_deliveries.last_error, ['BOT_API_RATE_LIMIT', 'BOT_API_FORBIDDEN']),
      ];
      if (inquiryId) filters.unshift(eq(inquiry_deliveries.inquiry_id, inquiryId));
      return await db.select().from(inquiry_deliveries)
        .where(and(...filters))
        .limit(50)
        .all();
    },
    insertInquiryDelivery: async (row) => {
      const [delivery] = await db.insert(inquiry_deliveries).values(row)
        .onConflictDoNothing({ target: inquiry_deliveries.delivery_key })
        .returning()
        .run();
      return delivery ?? null;
    },
    claimInquiryDelivery: async (key, expectedStatus, expectedAttemptCount, now) => {
      const result = await db.update(inquiry_deliveries)
        .set({
          status: 'in_flight',
          attempt_count: expectedAttemptCount + 1,
          last_error: 'DELIVERY_OUTCOME_UNKNOWN',
          updated_at: now,
        })
        .where(and(
          eq(inquiry_deliveries.delivery_key, key),
          eq(inquiry_deliveries.status, expectedStatus),
          eq(inquiry_deliveries.attempt_count, expectedAttemptCount),
        ))
        .run();
      return result.rowsAffected === 1;
    },
    updateInquiryDelivery: async (key, expectedAttemptCount, changes) => {
      const result = await db.update(inquiry_deliveries)
        .set(changes)
        .where(and(
          eq(inquiry_deliveries.delivery_key, key),
          eq(inquiry_deliveries.status, 'in_flight'),
          eq(inquiry_deliveries.attempt_count, expectedAttemptCount),
        ))
        .run();
      return result.rowsAffected === 1;
    },
  };
}
