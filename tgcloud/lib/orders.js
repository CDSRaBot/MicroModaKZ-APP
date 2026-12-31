import { selectLocale } from './localization.js';
import { validateSubmissionId } from './validation.js';

const PHONE_RE = /^\+7\d{10}$/u;
const FULFILMENT_TYPES = ['pickup', 'delivery'];
const ORDER_STATUSES = new Set(['created', 'confirmed', 'completed', 'cancelled']);
const ALLOWED_STATUS_TRANSITIONS = new Map([
  ['created', new Set(['confirmed', 'cancelled'])],
  ['confirmed', new Set(['completed', 'cancelled'])],
  ['completed', new Set()],
  ['cancelled', new Set()],
]);

export class OrderValidationError extends Error {
  constructor(code, field) {
    super(code);
    this.name = 'OrderValidationError';
    this.code = code;
    this.field = field;
  }
}

export class OrderStatusError extends Error {
  constructor(code, field) {
    super(code);
    this.name = 'OrderStatusError';
    this.code = code;
    this.field = field;
  }
}

function required(repository, name) {
  if (!repository || typeof repository[name] !== 'function') {
    throw new TypeError(`Order repository must implement ${name}().`);
  }
  return repository[name].bind(repository);
}

function available(repository, names) {
  const name = names.find((candidate) => typeof repository?.[candidate] === 'function');
  if (!name) throw new TypeError(`Order repository must implement ${names.join(' or ')}().`);
  return repository[name].bind(repository);
}

function normalizePhone(value) {
  if (typeof value !== 'string') throw new OrderValidationError('INVALID_PHONE', 'phone');
  const digits = value.replace(/[\s().-]/gu, '');
  const normalized = digits.startsWith('8') && digits.length === 11
    ? `+7${digits.slice(1)}`
    : digits.startsWith('7') && digits.length === 11 ? `+${digits}` : digits;
  if (!PHONE_RE.test(normalized)) throw new OrderValidationError('INVALID_PHONE', 'phone');
  return normalized;
}

export function normalizeOrderInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new OrderValidationError('INVALID_INPUT');
  }
  for (const field of ['customer_id', 'telegram_id', 'user_id', 'userId', 'telegramId']) {
    if (Object.hasOwn(input, field)) throw new OrderValidationError('INVALID_INPUT', field);
  }
  let submissionId;
  try {
    submissionId = validateSubmissionId(input.submission_id);
  } catch {
    // Keep the order service's established public code and field contract.
    throw new OrderValidationError('INVALID_SUBMISSION', 'submission_id');
  }
  const consent = input.phone_consent;
  if (!consent || consent.confirmed !== true || consent.source !== 'explicit') {
    throw new OrderValidationError('INVALID_PHONE_CONSENT', 'phone_consent');
  }
  const fulfilment = input.fulfilment;
  if (!fulfilment || !FULFILMENT_TYPES.includes(fulfilment.type)) {
    throw new OrderValidationError('INVALID_FULFILMENT', 'fulfilment.type');
  }
  const address = typeof fulfilment.address === 'string' ? fulfilment.address.trim() : '';
  if (fulfilment.type === 'delivery' && !address) {
    throw new OrderValidationError('INVALID_DELIVERY_ADDRESS', 'fulfilment.address');
  }
  const comment = fulfilment.comment == null ? null : String(fulfilment.comment).trim();
  return {
    submission_id: submissionId,
    phone: normalizePhone(input.phone),
    phone_consent_source: consent.source,
    language: selectLocale(input.language),
    fulfilment_type: fulfilment.type,
    delivery_address: fulfilment.type === 'delivery' ? address : null,
    delivery_comment: comment || null,
  };
}

function makeOrderId() {
  const random = Math.random().toString(36).slice(2);
  return `ord_${Date.now().toString(36)}_${random}`;
}

function conflictSignal(error) {
  return error?.code === 'CONFLICT'
    || error?.code === 'UNIQUE_CONSTRAINT'
    || error?.conflict === true
    || error?.isConflict === true;
}

function statusRepositoryMethod(repository, ...methods) {
  const method = methods.find((candidate) => typeof repository?.[candidate] === 'function');
  if (!method) throw new TypeError(`Order repository must implement ${methods[0]}().`);
  return repository[method].bind(repository);
}

function normalizeStatusRequest(actorTelegramId, input) {
  if (!Number.isSafeInteger(actorTelegramId) || actorTelegramId <= 0) {
    throw new OrderStatusError('ADMIN_NOT_AUTHORIZED');
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new OrderStatusError('INVALID_STATUS');
  }
  const orderId = typeof input.order_id === 'string' ? input.order_id.trim() : '';
  if (!orderId) throw new OrderStatusError('ORDER_NOT_FOUND', 'order_id');
  if (typeof input.target_status !== 'string' || !ORDER_STATUSES.has(input.target_status)) {
    throw new OrderStatusError('INVALID_STATUS', 'target_status');
  }
  const reason = input.reason == null ? null : String(input.reason).trim() || null;
  return { order_id: orderId, target_status: input.target_status, reason };
}

export async function transitionOrderStatus(repository, actorTelegramId, input, options = {}) {
  const request = normalizeStatusRequest(actorTelegramId, input);
  const findOrder = statusRepositoryMethod(repository, 'findOrderById', 'getOrderById');
  const order = await findOrder(request.order_id);
  if (!order) throw new OrderStatusError('ORDER_NOT_FOUND', 'order_id');
  const previousStatus = order.status;
  if (!ORDER_STATUSES.has(previousStatus)
    || !ALLOWED_STATUS_TRANSITIONS.get(previousStatus)?.has(request.target_status)) {
    throw new OrderStatusError('INVALID_STATUS_TRANSITION', 'target_status');
  }
  const now = options.now instanceof Date ? options.now : new Date();
  const updateOrder = statusRepositoryMethod(repository, 'updateOrderStatus');
  const insertHistory = statusRepositoryMethod(repository, 'insertOrderStatusHistory');
  let updatedOrder;
  try {
    updatedOrder = await updateOrder(
      request.order_id,
      request.target_status,
      now,
      previousStatus,
    );
  } catch (error) {
    if (conflictSignal(error)) throw new OrderStatusError('ORDER_STATUS_CONFLICT');
    throw error;
  }
  if (!updatedOrder) throw new OrderStatusError('ORDER_STATUS_CONFLICT');

  try {
    const historyRecord = await insertHistory({
      order_id: request.order_id,
      previous_status: previousStatus,
      next_status: request.target_status,
      actor_telegram_id: actorTelegramId,
      reason: request.reason,
      created_at: now,
    });
    if (!historyRecord) throw new Error('Order status history insert returned no record.');
  } catch (historyError) {
    try {
      const restoredOrder = await updateOrder(
        request.order_id,
        previousStatus,
        now,
        request.target_status,
      );
      if (!restoredOrder) throw new Error('Order changed before status compensation.');
    } catch (compensationError) {
      options.logger?.error?.('order_status_recovery_failed', {
        event: 'order_status_recovery_failed',
        order_id: request.order_id,
        actor_id: actorTelegramId,
        status: request.target_status,
        failure_code: 'STATUS_PERSISTENCE_FAILED',
      });
      const failure = new OrderStatusError('STATUS_PERSISTENCE_FAILED');
      failure.cause = compensationError;
      throw failure;
    }
    const failure = new OrderStatusError('STATUS_PERSISTENCE_FAILED');
    failure.cause = historyError;
    throw failure;
  }
  return {
    ok: true,
    command: 'order.status',
    order_id: request.order_id,
    status: request.target_status,
    history_recorded: true,
  };
}

function assertCustomer(customer, telegramId) {
  if (!customer || customer.telegram_id !== telegramId) {
    const error = new Error('Customer is not available.');
    error.code = 'CUSTOMER_NOT_FOUND';
    throw error;
  }
  return customer;
}

async function buildSnapshot(repository, cart, language) {
  const rows = await required(repository, 'findCartItemsByCartId')(cart.id);
  if (!Array.isArray(rows) || rows.length === 0) throw new OrderValidationError('EMPTY_CART');
  const items = [];
  for (const row of rows) {
    const product = await required(repository, 'findProductById')(row.product_id);
    if (!product) throw new OrderValidationError('PRODUCT_NOT_FOUND', 'product_id');
    if (product.is_published !== true) throw new OrderValidationError('PRODUCT_HIDDEN', 'product_id');
    if (!Number.isSafeInteger(row.quantity) || row.quantity <= 0 || !Number.isSafeInteger(product.price_kzt) || product.price_kzt < 0) {
      throw new OrderValidationError('INVALID_INPUT');
    }
    const lineTotal = product.price_kzt * row.quantity;
    if (!Number.isSafeInteger(lineTotal)) throw new OrderValidationError('INVALID_INPUT');
    items.push({
      product_id: product.id,
      name: String(product.name),
      attributes: product.attributes && typeof product.attributes === 'object' ? product.attributes : {},
      quantity: row.quantity,
      unit_price_kzt: product.price_kzt,
      line_total_kzt: lineTotal,
    });
  }
  const total = items.reduce((sum, item) => sum + item.line_total_kzt, 0);
  if (!Number.isSafeInteger(total)) throw new OrderValidationError('INVALID_INPUT');
  return { items, total_kzt: total, language };
}

function orderResponse(order, request, fallbackSnapshot) {
  return {
    order_id: order.order_id,
    status: order.status ?? 'created',
    items: order.items_snapshot ?? fallbackSnapshot?.items,
    total_kzt: order.total_kzt ?? fallbackSnapshot?.total_kzt,
    fulfilment: {
      type: order.fulfilment_type ?? request.fulfilment_type,
      address: order.delivery_address ?? request.delivery_address,
      comment: order.delivery_comment ?? request.delivery_comment,
    },
    submission_id: order.submission_id ?? request.submission_id,
  };
}

export async function createOrder(repository, telegramId, input, options = {}) {
  const request = normalizeOrderInput(input);
  const customer = assertCustomer(
    await required(repository, 'findCustomerByTelegramId')(telegramId),
    telegramId,
  );
  const findOrderBySubmission = required(repository, 'findOrderByCustomerSubmission');
  const existingOrder = await findOrderBySubmission(customer.id, request.submission_id);
  if (existingOrder) return orderResponse(existingOrder, request);

  const cart = await required(repository, 'findCartByCustomerId')(customer.id);
  if (!cart || cart.customer_id !== customer.id) throw new OrderValidationError('EMPTY_CART');
  const snapshot = await buildSnapshot(repository, cart, request.language);
  const now = options.now instanceof Date ? options.now : new Date();
  const row = {
    order_id: (options.idFactory ?? makeOrderId)(),
    customer_id: customer.id,
    submission_id: request.submission_id,
    status: 'created',
    fulfilment_type: request.fulfilment_type,
    phone: request.phone,
    delivery_address: request.delivery_address,
    delivery_comment: request.delivery_comment,
    items_snapshot: snapshot.items,
    total_kzt: snapshot.total_kzt,
    created_at: now,
    updated_at: now,
  };
  let order;
  try {
    order = await available(repository, ['insertOrder', 'createOrder'])(row);
  } catch (error) {
    if (conflictSignal(error)) {
      order = await findOrderBySubmission(customer.id, request.submission_id);
      if (!order) throw error;
      return orderResponse(order, request);
    } else {
      throw error;
    }
  }
  if (!order) order = row;
  if (typeof repository.updateCustomer === 'function') {
    await repository.updateCustomer(customer.id, {
      phone: request.phone,
      phone_consent_source: request.phone_consent_source,
      language: request.language,
    });
  }
  if (typeof repository.findActiveAdministrators === 'function' && typeof repository.insertNotification === 'function') {
    const administrators = await repository.findActiveAdministrators();
    for (const administrator of administrators ?? []) {
      const existingNotification = typeof repository.findNotificationByOrderAdmin === 'function'
        ? await repository.findNotificationByOrderAdmin(order.order_id, administrator.telegram_id)
        : null;
      if (existingNotification) continue;
      try {
        const notificationRow = {
          order_id: order.order_id,
          administrator_telegram_id: administrator.telegram_id,
          status: 'pending',
          attempt_count: 0,
          next_attempt_at: null,
          last_error: null,
          sent_at: null,
        };
        const notification = await repository.insertNotification(notificationRow) ?? notificationRow;
        if (typeof repository.deliverNotification === 'function') {
          await repository.deliverNotification({
            notification,
            order,
            customer,
            language: request.language,
            now,
          });
        }
      } catch (error) {
        if (!conflictSignal(error)) throw error;
      }
    }
  }
  return orderResponse(order, request, snapshot);
}

export function createOrderService(repository, options = {}) {
  return { create: (telegramId, input) => createOrder(repository, telegramId, input, options) };
}
