import { selectLocale } from './localization.js';

const LABELS = Object.freeze({
  kk: { title: 'Жаңа тапсырыс', order: 'Тапсырыс', status: 'Мәртебе', phone: 'Телефон', fulfilment: 'Алу түрі', pickup: 'Өзі алып кету', delivery: 'Жеткізу', address: 'Мекенжай', comment: 'Түсініктеме', items: 'Тауарлар', total: 'Барлығы', quantity: 'саны' },
  ru: { title: 'Новый заказ', order: 'Заказ', status: 'Статус', phone: 'Телефон', fulfilment: 'Получение', pickup: 'Самовывоз', delivery: 'Доставка', address: 'Адрес', comment: 'Комментарий', items: 'Товары', total: 'Итого', quantity: 'кол-во' },
  en: { title: 'New order', order: 'Order', status: 'Status', phone: 'Phone', fulfilment: 'Fulfilment', pickup: 'Pickup', delivery: 'Delivery', address: 'Address', comment: 'Comment', items: 'Items', total: 'Total', quantity: 'qty' },
});

export class NotificationRenderError extends Error {
  constructor(code, field) {
    super(code);
    this.name = 'NotificationRenderError';
    this.code = code;
    this.field = field;
  }
}

function text(value, field) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new NotificationRenderError('INVALID_NOTIFICATION_DATA', field);
  }
  return value.replace(/[\r\n]+/gu, ' ').trim();
}

function money(value, locale) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new NotificationRenderError('INVALID_NOTIFICATION_DATA', 'total_kzt');
  }
  return new Intl.NumberFormat(locale === 'kk' ? 'kk-KZ' : locale === 'ru' ? 'ru-KZ' : 'en-US', {
    maximumFractionDigits: 0,
  }).format(value);
}

function snapshotItems(order) {
  if (!Array.isArray(order?.items_snapshot) || order.items_snapshot.length === 0) {
    throw new NotificationRenderError('INVALID_NOTIFICATION_DATA', 'items_snapshot');
  }
  return order.items_snapshot.map((item, index) => {
    if (!item || typeof item !== 'object'
      || typeof item.name !== 'string'
      || !Number.isSafeInteger(item.quantity) || item.quantity <= 0
      || !Number.isSafeInteger(item.unit_price_kzt) || item.unit_price_kzt < 0
      || !Number.isSafeInteger(item.line_total_kzt) || item.line_total_kzt < 0) {
      throw new NotificationRenderError('INVALID_NOTIFICATION_DATA', `items_snapshot[${index}]`);
    }
    return {
      name: text(item.name, `items_snapshot[${index}].name`),
      quantity: item.quantity,
      unit_price_kzt: item.unit_price_kzt,
      line_total_kzt: item.line_total_kzt,
      attributes: item.attributes && typeof item.attributes === 'object' && !Array.isArray(item.attributes)
        ? structuredClone(item.attributes)
        : {},
    };
  });
}

export function renderOrderNotification({ order, customer, language } = {}) {
  const locale = selectLocale(language ?? customer?.language);
  const labels = LABELS[locale];
  const orderId = text(order?.order_id, 'order_id');
  const phone = text(customer?.phone ?? order?.phone, 'phone');
  const fulfilmentType = order?.fulfilment_type;
  if (!['pickup', 'delivery'].includes(fulfilmentType)) {
    throw new NotificationRenderError('INVALID_NOTIFICATION_DATA', 'fulfilment_type');
  }
  const items = snapshotItems(order);
  const itemLines = items.map((item) => {
    const attributes = Object.keys(item.attributes).length > 0
      ? ` (${JSON.stringify(item.attributes)})`
      : '';
    return `- ${item.name}${attributes} — ${item.quantity} ${labels.quantity} × `
      + `${money(item.unit_price_kzt, locale)} KZT = ${money(item.line_total_kzt, locale)} KZT`;
  });
  const lines = [
    labels.title,
    `${labels.order}: ${orderId}`,
    `${labels.status}: ${text(order.status ?? 'created', 'status')}`,
    `${labels.phone}: ${phone}`,
    `${labels.fulfilment}: ${labels[fulfilmentType]}`,
    `${labels.items}:`,
    ...itemLines,
    `${labels.total}: ${money(order.total_kzt, locale)} KZT`,
  ];
  if (fulfilmentType === 'delivery') {
    lines.push(`${labels.address}: ${text(order.delivery_address, 'delivery_address')}`);
  }
  if (order.delivery_comment) lines.push(`${labels.comment}: ${text(order.delivery_comment, 'delivery_comment')}`);
  return lines.join('\n');
}

export const renderFulfilmentNotification = renderOrderNotification;

function deliveryRepositoryMethod(repository) {
  const method = ['updateNotification', 'updateNotificationDelivery']
    .find((candidate) => typeof repository?.[candidate] === 'function');
  if (!method) throw new TypeError('Notification repository must implement updateNotification().');
  return repository[method].bind(repository);
}

function retryAfter(error, now) {
  const seconds = Number(error?.parameters?.retry_after);
  if (Number.isSafeInteger(seconds) && seconds > 0 && seconds <= 86400) {
    return new Date(now.getTime() + seconds * 1000);
  }
  return new Date(now.getTime() + 60 * 1000);
}

function failureCategory(error) {
  if (error?.code === 'INVALID_NOTIFICATION_DATA') return 'INVALID_NOTIFICATION_DATA';
  if (error?.code === 429) return 'BOT_API_RATE_LIMIT';
  if (error?.code === 403) return 'BOT_API_BLOCKED';
  if (error?.code === 400) return 'BOT_API_INVALID_REQUEST';
  if (Number.isInteger(error?.code) && error.code >= 500) return 'BOT_API_UNAVAILABLE';
  return 'BOT_API_UNKNOWN';
}

function isRetryable(category) {
  return ['BOT_API_RATE_LIMIT', 'BOT_API_UNAVAILABLE', 'BOT_API_UNKNOWN'].includes(category);
}

export async function deliverNotification({
  api,
  repository,
  notification,
  order,
  customer,
  language,
  now = new Date(),
} = {}) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new TypeError('Notification delivery now must be a valid Date.');
  }
  const updateNotification = deliveryRepositoryMethod(repository);
  const attemptCount = Number.isSafeInteger(notification?.attempt_count) && notification.attempt_count >= 0
    ? notification.attempt_count + 1
    : 1;
  let message;
  try {
    if (!api || typeof api.sendMessage !== 'function') throw new TypeError('Notification API must implement sendMessage().');
    message = renderOrderNotification({ order, customer, language });
    await api.sendMessage({
      chat_id: notification?.administrator_telegram_id,
      text: message,
    });
  } catch (error) {
    const category = failureCategory(error);
    const retryable = isRetryable(category);
    const nextAttemptAt = retryable ? retryAfter(error, now) : null;
    await updateNotification(notification.id, {
      status: 'failed',
      attempt_count: attemptCount,
      last_error: category,
      sent_at: null,
      updated_at: now,
      next_attempt_at: nextAttemptAt,
    });
    return {
      ok: false,
      status: 'failed',
      attempt_count: attemptCount,
      failure_category: category,
      retryable,
      next_attempt_at: nextAttemptAt,
    };
  }
  await updateNotification(notification.id, {
    status: 'delivered',
    attempt_count: attemptCount,
    last_error: null,
    sent_at: now,
    updated_at: now,
    next_attempt_at: null,
  });
  return {
    ok: true,
    status: 'delivered',
    attempt_count: attemptCount,
    message,
  };
}

export class NotificationRetryError extends Error {
    constructor(code, field) {
      super(code);
      this.name = 'NotificationRetryError';
      this.code = code;
      this.field = field;
    }
  }

function retryRepositoryMethod(repository, ...names) {
    const name = names.find((candidate) => typeof repository?.[candidate] === 'function');
    if (!name) throw new TypeError(`Notification repository must implement ${names[0]}().`);
    return repository[name].bind(repository);
  }

const RETRYABLE_FAILURES = new Set([
    'BOT_API_RATE_LIMIT',
    'BOT_API_UNAVAILABLE',
    'BOT_API_UNKNOWN',
  ]);

export async function retryFailedNotifications({
    api,
    repository,
    order_id: orderId = null,
    now = new Date(),
    language,
    logger,
} = {}) {
    if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
      throw new TypeError('Notification retry now must be a valid Date.');
    }
    if (orderId !== null && (typeof orderId !== 'string' || !orderId.trim())) {
      throw new NotificationRetryError('ORDER_NOT_FOUND', 'order_id');
    }
    const findOrder = retryRepositoryMethod(repository, 'findOrderById');
    let selectedOrder = null;
    if (orderId !== null) {
      selectedOrder = await findOrder(orderId.trim());
      if (!selectedOrder) throw new NotificationRetryError('ORDER_NOT_FOUND', 'order_id');
    }
    const findFailed = retryRepositoryMethod(repository, 'findFailedNotifications');
    const notifications = await findFailed(orderId?.trim() ?? null);
    const eligible = (notifications ?? []).filter((notification) =>
      notification.status === 'failed'
      && RETRYABLE_FAILURES.has(notification.last_error)
      && notification.next_attempt_at instanceof Date
      && notification.next_attempt_at.getTime() <= now.getTime());
    if (eligible.length === 0) throw new NotificationRetryError('NO_RETRYABLE_DELIVERIES');
    const findCustomer = retryRepositoryMethod(repository, 'findCustomerById');
    let processedCount = 0;
    for (const notification of eligible) {
      const order = selectedOrder ?? await findOrder(notification.order_id);
      if (!order) {
        logger?.warn?.('notification_retry_order_missing', {
          event: 'notification_retry_order_missing',
          order_id: notification.order_id,
          result_category: 'failure',
        });
        continue;
      }
      const customer = await findCustomer(order.customer_id);
      const result = await deliverNotification({
        api,
        repository,
        notification,
        order,
        customer,
        language: language ?? customer?.language,
        now,
      });
      processedCount += result.ok || result.status === 'failed' ? 1 : 0;
    }
    return {
      ok: true,
      command: 'notification.retry',
      order_id: orderId?.trim() ?? null,
      selected_count: eligible.length,
      processed_count: processedCount,
    };
}
