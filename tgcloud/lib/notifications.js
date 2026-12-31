import { selectLocale } from './localization.js';

const LABELS = Object.freeze({
  kk: { title: 'Жаңа тапсырыс', order: 'Тапсырыс', status: 'Мәртебе', customer: 'Клиент', phone: 'Телефон', fulfilment: 'Алу түрі', pickup: 'Өзі алып кету', delivery: 'Жеткізу', address: 'Мекенжай', comment: 'Түсініктеме', items: 'Тауарлар', total: 'Барлығы', quantity: 'саны' },
  ru: { title: 'Новый заказ', order: 'Заказ', status: 'Статус', customer: 'Клиент', phone: 'Телефон', fulfilment: 'Получение', pickup: 'Самовывоз', delivery: 'Доставка', address: 'Адрес', comment: 'Комментарий', items: 'Товары', total: 'Итого', quantity: 'кол-во' },
  en: { title: 'New order', order: 'Order', status: 'Status', customer: 'Customer', phone: 'Phone', fulfilment: 'Fulfilment', pickup: 'Pickup', delivery: 'Delivery', address: 'Address', comment: 'Comment', items: 'Items', total: 'Total', quantity: 'qty' },
});

const DELIVERY_LEASE_MS = 60 * 1000;
const MAX_NOTIFICATION_RETRY_BATCH_SIZE = 100;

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
  const username = typeof customer?.username === 'string' ? customer.username.trim() : '';
  const identity = typeof customer?.display_name === 'string' && customer.display_name.trim()
    ? customer.display_name
    : username
      ? `@${username.replace(/^@/u, '')}`
      : Number.isSafeInteger(customer?.telegram_id)
        ? String(customer.telegram_id)
        : null;
  if (!identity) throw new NotificationRenderError('INVALID_NOTIFICATION_DATA', 'customer.identity');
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
    `${labels.customer}: ${text(identity, 'customer.identity')}`,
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
  logger,
} = {}) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new TypeError('Notification delivery now must be a valid Date.');
  }
  const updateNotification = deliveryRepositoryMethod(repository);
  const priorAttemptCount = Number.isSafeInteger(notification?.attempt_count) && notification.attempt_count >= 0
    ? notification.attempt_count
    : 0;
  const attemptCount = priorAttemptCount + 1;
  if (!Number.isSafeInteger(attemptCount)) {
    throw new TypeError('Notification attempt count must remain a safe integer.');
  }
  const expectedStatus = notification?.status ?? 'pending';
  const claim = retryRepositoryMethod(repository, 'claimNotificationAttempt');
  const leaseExpiresAt = new Date(now.getTime() + DELIVERY_LEASE_MS);
  let claimed;
  try {
    claimed = await claim(notification.id, {
      expected_status: expectedStatus,
      expected_attempt_count: priorAttemptCount,
      attempt_count: attemptCount,
      last_error: 'DELIVERY_OUTCOME_UNKNOWN',
      updated_at: now,
      next_attempt_at: leaseExpiresAt,
    });
  } catch (error) {
    logger?.error?.('notification_attempt_claim_failed', {
      event: 'notification_attempt_claim_failed',
      order_id: order?.order_id,
      notification_id: notification?.id,
      failure_code: 'NOTIFICATION_STATE_PERSISTENCE_FAILED',
      attempt_count: attemptCount,
    });
    throw error;
  }
  if (!claimed) {
    return {
      ok: false,
      status: 'skipped',
      failure_category: 'NOTIFICATION_ALREADY_CLAIMED',
    };
  }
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
    logger?.error?.('notification_delivery_failed', {
      event: 'notification_delivery_failed',
      order_id: order?.order_id,
      notification_id: notification?.id,
      failure_code: category,
      retryable,
      attempt_count: attemptCount,
    });
    try {
      const persisted = await updateNotification(notification.id, {
        status: 'failed',
        attempt_count: attemptCount,
        last_error: category,
        sent_at: null,
        updated_at: now,
        next_attempt_at: nextAttemptAt,
      }, {
        expected_status: 'pending',
        expected_attempt_count: attemptCount,
      });
      if (persisted !== true) {
        return supersededAttempt(logger, order?.order_id, notification?.id, attemptCount);
      }
    } catch (persistenceError) {
      logger?.error?.('notification_failure_state_persistence_failed', {
        event: 'notification_failure_state_persistence_failed',
        order_id: order?.order_id,
        notification_id: notification?.id,
        failure_code: 'NOTIFICATION_STATE_PERSISTENCE_FAILED',
        attempt_count: attemptCount,
      });
      throw persistenceError;
    }
    return {
      ok: false,
      status: 'failed',
      attempt_count: attemptCount,
      failure_category: category,
      retryable,
      next_attempt_at: nextAttemptAt,
    };
  }
  try {
    const persisted = await updateNotification(notification.id, {
      status: 'delivered',
      attempt_count: attemptCount,
      last_error: null,
      sent_at: now,
      updated_at: now,
      next_attempt_at: null,
    }, {
      expected_status: 'pending',
      expected_attempt_count: attemptCount,
    });
    if (persisted !== true) {
      return supersededAttempt(logger, order?.order_id, notification?.id, attemptCount);
    }
  } catch (persistenceError) {
    logger?.error?.('notification_delivery_state_persistence_failed', {
      event: 'notification_delivery_state_persistence_failed',
      order_id: order?.order_id,
      notification_id: notification?.id,
      failure_code: 'NOTIFICATION_STATE_PERSISTENCE_FAILED',
      result_category: 'unknown',
      duplicate_risk: true,
      attempt_count: attemptCount,
    });
    throw persistenceError;
  }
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

function supersededAttempt(logger, orderId, notificationId, attemptCount) {
  logger?.warn?.('notification_attempt_superseded', {
    event: 'notification_attempt_superseded',
    order_id: orderId,
    notification_id: notificationId,
    attempt_count: attemptCount,
    result_category: 'stale_attempt',
  });
  return {
    ok: false,
    status: 'skipped',
    failure_category: 'NOTIFICATION_ATTEMPT_SUPERSEDED',
  };
}

function retryEligible(notification, now) {
  const failedRetryable = notification.status === 'failed'
    && RETRYABLE_FAILURES.has(notification.last_error)
    && notification.next_attempt_at instanceof Date
    && notification.next_attempt_at.getTime() <= now.getTime();
  const uncertainAttempt = notification.status === 'pending'
    && notification.attempt_count > 0
    && notification.last_error === 'DELIVERY_OUTCOME_UNKNOWN'
    && notification.next_attempt_at instanceof Date
    && notification.next_attempt_at.getTime() <= now.getTime();
  const unclaimedPending = notification.status === 'pending'
    && notification.attempt_count === 0
    && notification.last_error == null;
  return failedRetryable || uncertainAttempt || unclaimedPending;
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
    const findCandidates = retryRepositoryMethod(repository, 'findNotificationRetryCandidates');
    const findAdministrator = retryRepositoryMethod(repository, 'findAdministratorByTelegramId');
    const eligible = [];
    let afterId = 0;
    while (eligible.length < MAX_NOTIFICATION_RETRY_BATCH_SIZE) {
      const pageSize = Math.min(
        MAX_NOTIFICATION_RETRY_BATCH_SIZE,
        MAX_NOTIFICATION_RETRY_BATCH_SIZE - eligible.length,
      );
      const notifications = await findCandidates(
        orderId?.trim() ?? null,
        now,
        afterId,
        pageSize,
      );
      if (!Array.isArray(notifications)) {
        throw new TypeError('Notification repository must return an array of retry candidates.');
      }
      if (notifications.length === 0) break;

      for (const notification of notifications) {
        if (!Number.isSafeInteger(notification?.id) || notification.id <= afterId) {
          throw new TypeError('Notification retry candidates must have increasing integer IDs.');
        }
        afterId = notification.id;
        if (!retryEligible(notification, now)) continue;
        const administrator = await findAdministrator(notification.administrator_telegram_id);
        if (administrator?.is_active === true) eligible.push(notification);
        if (eligible.length >= MAX_NOTIFICATION_RETRY_BATCH_SIZE) break;
      }
      if (notifications.length < pageSize) break;
    }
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
        logger,
      });
      processedCount += result.status === 'skipped' ? 0 : 1;
    }
    return {
      ok: true,
      command: 'notification.retry',
      order_id: orderId?.trim() ?? null,
      selected_count: eligible.length,
      processed_count: processedCount,
    };
}
