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
