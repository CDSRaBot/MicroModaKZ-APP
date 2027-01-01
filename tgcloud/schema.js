import {
  table,
  integer,
  text,
  boolean,
  json,
  index,
  uniqueIndex,
  check,
  sql,
} from 'sdk/db';

const now = (name) => integer(name, { mode: 'timestamp' }).default(sql`(unixepoch())`).notNull();

export const customers = table('customers', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  telegram_id: integer('telegram_id').notNull().unique(),
  username: text('username'),
  display_name: text('display_name'),
  phone: text('phone'),
  phone_consent_source: text('phone_consent_source'),
  language: text('language').notNull(),
  created_at: now('created_at'),
  updated_at: now('updated_at'),
}, (t) => ({
  languageCheck: check('customers_language_check', sql`${t.language} IN ('kk', 'ru', 'en')`),
  phoneConsentCheck: check(
    'customers_phone_consent_check',
    sql`(${t.phone} IS NULL AND ${t.phone_consent_source} IS NULL) OR (${t.phone} IS NOT NULL AND ${t.phone_consent_source} IN ('telegram_contact', 'explicit'))`,
  ),
  telegramIndex: index('idx_customers_telegram_id').on(t.telegram_id),
}));

export const administrators = table('administrators', {
  telegram_id: integer('telegram_id').primaryKey(),
  is_active: boolean('is_active').notNull().default(true),
  created_at: now('created_at'),
  updated_at: now('updated_at'),
}, (t) => ({
  activeIndex: index('idx_administrators_active').on(t.is_active),
}));

export const products = table('products', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  images: json('images').notNull().default([]),
  price_kzt: integer('price_kzt').notNull(),
  attributes: json('attributes').notNull().default({}),
  is_published: boolean('is_published').notNull().default(false),
  availability_status: text('availability_status').notNull().default('in_stock'),
  created_at: now('created_at'),
  updated_at: now('updated_at'),
}, (t) => ({
  eanCheck: check(
    'products_ean_check',
    sql`length(${t.id}) = 13 AND ${t.id} NOT GLOB '*[^0-9]*' AND CAST(substr(${t.id}, 13, 1) AS INTEGER) = ((10 - ((CAST(substr(${t.id}, 1, 1) AS INTEGER) + CAST(substr(${t.id}, 3, 1) AS INTEGER) + CAST(substr(${t.id}, 5, 1) AS INTEGER) + CAST(substr(${t.id}, 7, 1) AS INTEGER) + CAST(substr(${t.id}, 9, 1) AS INTEGER) + CAST(substr(${t.id}, 11, 1) AS INTEGER) + 3 * (CAST(substr(${t.id}, 2, 1) AS INTEGER) + CAST(substr(${t.id}, 4, 1) AS INTEGER) + CAST(substr(${t.id}, 6, 1) AS INTEGER) + CAST(substr(${t.id}, 8, 1) AS INTEGER) + CAST(substr(${t.id}, 10, 1) AS INTEGER) + CAST(substr(${t.id}, 12, 1) AS INTEGER))) % 10)) % 10)`,
  ),
  priceCheck: check('products_price_check', sql`${t.price_kzt} >= 0`),
  availabilityCheck: check('products_availability_check', sql`${t.availability_status} = 'in_stock'`),
  imagesShapeCheck: check('products_images_shape_check', sql`json_valid(${t.images}) AND json_type(${t.images}) = 'array'`),
  attributesShapeCheck: check('products_attributes_shape_check', sql`json_valid(${t.attributes}) AND json_type(${t.attributes}) = 'object'`),
  publicationIndex: index('idx_products_published').on(t.is_published),
  availabilityIndex: index('idx_products_availability').on(t.availability_status),
}));

export const carts = table('carts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  customer_id: integer('customer_id').notNull().unique(),
  updated_at: now('updated_at'),
}, (t) => ({
  customerIndex: index('idx_carts_customer_id').on(t.customer_id),
}));

export const cart_items = table('cart_items', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  cart_id: integer('cart_id').notNull(),
  product_id: text('product_id').notNull(),
  quantity: integer('quantity').notNull(),
}, (t) => ({
  quantityCheck: check('cart_items_quantity_check', sql`${t.quantity} > 0`),
  cartProductUnique: uniqueIndex('uidx_cart_items_cart_product').on(t.cart_id, t.product_id),
  productIndex: index('idx_cart_items_product_id').on(t.product_id),
}));

export const orders = table('orders', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  order_id: text('order_id').notNull().unique(),
  customer_id: integer('customer_id').notNull(),
  submission_id: text('submission_id').notNull(),
  status: text('status').notNull().default('created'),
  fulfilment_type: text('fulfilment_type').notNull(),
  phone: text('phone').notNull(),
  delivery_address: text('delivery_address'),
  delivery_comment: text('delivery_comment'),
  items_snapshot: json('items_snapshot').notNull(),
  total_kzt: integer('total_kzt').notNull(),
  created_at: now('created_at'),
  updated_at: now('updated_at'),
}, (t) => ({
  statusCheck: check('orders_status_check', sql`${t.status} IN ('created', 'confirmed', 'completed', 'cancelled')`),
  fulfilmentCheck: check('orders_fulfilment_check', sql`${t.fulfilment_type} IN ('pickup', 'delivery')`),
  totalCheck: check('orders_total_check', sql`${t.total_kzt} >= 0`),
  deliveryAddressCheck: check('orders_delivery_address_check', sql`${t.fulfilment_type} = 'pickup' OR (${t.delivery_address} IS NOT NULL AND length(trim(${t.delivery_address})) > 0)`),
  submissionUnique: uniqueIndex('uidx_orders_customer_submission').on(t.customer_id, t.submission_id),
  customerIndex: index('idx_orders_customer_id').on(t.customer_id),
  statusIndex: index('idx_orders_status').on(t.status),
}));

export const order_status_history = table('order_status_history', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  order_id: text('order_id').notNull(),
  previous_status: text('previous_status').notNull(),
  next_status: text('next_status').notNull(),
  actor_telegram_id: integer('actor_telegram_id').notNull(),
  reason: text('reason'),
  created_at: now('created_at'),
}, (t) => ({
  previousStatusCheck: check('order_history_previous_status_check', sql`${t.previous_status} IN ('created', 'confirmed', 'completed', 'cancelled')`),
  nextStatusCheck: check('order_history_next_status_check', sql`${t.next_status} IN ('created', 'confirmed', 'completed', 'cancelled')`),
  orderIndex: index('idx_order_history_order_id').on(t.order_id),
}));

export const notification_deliveries = table('notification_deliveries', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  order_id: text('order_id').notNull(),
  administrator_telegram_id: integer('administrator_telegram_id').notNull(),
  status: text('status').notNull().default('pending'),
  attempt_count: integer('attempt_count').notNull().default(0),
  next_attempt_at: integer('next_attempt_at', { mode: 'timestamp' }),
  last_error: text('last_error'),
  sent_at: integer('sent_at', { mode: 'timestamp' }),
  created_at: now('created_at'),
  updated_at: now('updated_at'),
}, (t) => ({
  statusCheck: check('notification_status_check', sql`${t.status} IN ('pending', 'delivered', 'failed')`),
  attemptCheck: check('notification_attempt_check', sql`${t.attempt_count} >= 0`),
  orderAdministratorUnique: uniqueIndex('uidx_notification_order_administrator').on(t.order_id, t.administrator_telegram_id),
  retryIndex: index('idx_notification_retry').on(t.status, t.next_attempt_at),
}));

export const store_settings = table('store_settings', {
  key: text('key').primaryKey(),
  value: boolean('value').notNull().default(false),
  updated_by_telegram_id: integer('updated_by_telegram_id').notNull(),
  updated_at: now('updated_at'),
}, (t) => ({
  inquiryModeKeyCheck: check('store_settings_key_check', sql`${t.key} = 'inquiry_mode'`),
}));

export const cart_inquiries = table('cart_inquiries', {
  inquiry_id: text('inquiry_id').primaryKey(),
  customer_id: integer('customer_id').notNull(),
  submission_id: text('submission_id').notNull(),
  items_snapshot: json('items_snapshot').notNull(),
  total_kzt: integer('total_kzt').notNull(),
  status: text('status').notNull().default('open'),
  created_at: now('created_at'),
  closed_at: integer('closed_at', { mode: 'timestamp' }),
  closed_by_telegram_id: integer('closed_by_telegram_id'),
}, (t) => ({
  inquiryIdCheck: check('cart_inquiries_id_check', sql`length(trim(${t.inquiry_id})) > 0`),
  submissionIdCheck: check('cart_inquiries_submission_id_check', sql`length(trim(${t.submission_id})) > 0`),
  itemsSnapshotCheck: check(
    'cart_inquiries_items_snapshot_check',
    sql`json_valid(${t.items_snapshot}) AND json_type(${t.items_snapshot}) = 'array'`,
  ),
  totalCheck: check('cart_inquiries_total_check', sql`${t.total_kzt} >= 0`),
  statusCheck: check('cart_inquiries_status_check', sql`${t.status} IN ('open', 'closed')`),
  closureCheck: check(
    'cart_inquiries_closure_check',
    sql`(${t.status} = 'open' AND ${t.closed_at} IS NULL AND ${t.closed_by_telegram_id} IS NULL) OR (${t.status} = 'closed' AND ${t.closed_at} IS NOT NULL AND ${t.closed_by_telegram_id} IS NOT NULL)`,
  ),
  customerSubmissionUnique: uniqueIndex('uidx_cart_inquiries_customer_submission').on(t.customer_id, t.submission_id),
  customerStatusIndex: index('idx_cart_inquiries_customer_status').on(t.customer_id, t.status),
  createdIndex: index('idx_cart_inquiries_created_at').on(t.created_at),
}));

export const inquiry_threads = table('inquiry_threads', {
  customer_id: integer('customer_id').primaryKey(),
  inquiry_id: text('inquiry_id'),
  status: text('status').notNull().default('closed'),
  updated_at: now('updated_at'),
}, (t) => ({
  statusCheck: check('inquiry_threads_status_check', sql`${t.status} IN ('open', 'closed')`),
  pointerCheck: check(
    'inquiry_threads_pointer_check',
    sql`(${t.status} = 'open' AND ${t.inquiry_id} IS NOT NULL) OR (${t.status} = 'closed' AND ${t.inquiry_id} IS NULL)`,
  ),
  inquiryIndex: index('idx_inquiry_threads_inquiry_id').on(t.inquiry_id),
  statusUpdatedIndex: index('idx_inquiry_threads_status_updated').on(t.status, t.updated_at),
}));

export const inquiry_deliveries = table('inquiry_deliveries', {
  delivery_key: text('delivery_key').primaryKey(),
  inquiry_id: text('inquiry_id').notNull(),
  kind: text('kind').notNull(),
  recipient_telegram_id: integer('recipient_telegram_id').notNull(),
  source_chat_id: integer('source_chat_id'),
  source_message_id: integer('source_message_id'),
  telegram_message_id: integer('telegram_message_id'),
  status: text('status').notNull().default('pending'),
  attempt_count: integer('attempt_count').notNull().default(0),
  last_error: text('last_error'),
  updated_at: now('updated_at'),
}, (t) => ({
  deliveryKeyCheck: check('inquiry_deliveries_key_check', sql`length(trim(${t.delivery_key})) > 0`),
  kindCheck: check(
    'inquiry_deliveries_kind_check',
    sql`${t.kind} IN ('web_app_result', 'admin_notification', 'customer_control', 'relayed_message')`,
  ),
  statusCheck: check(
    'inquiry_deliveries_status_check',
    sql`${t.status} IN ('pending', 'in_flight', 'delivered', 'failed', 'unknown')`,
  ),
  attemptCheck: check('inquiry_deliveries_attempt_check', sql`${t.attempt_count} >= 0`),
  sourceReferenceCheck: check(
    'inquiry_deliveries_source_reference_check',
    sql`(${t.source_chat_id} IS NULL AND ${t.source_message_id} IS NULL) OR (${t.source_chat_id} IS NOT NULL AND ${t.source_message_id} IS NOT NULL)`,
  ),
  relayedMessageSourceCheck: check(
    'inquiry_deliveries_relay_source_check',
    sql`${t.kind} != 'relayed_message' OR (${t.source_chat_id} IS NOT NULL AND ${t.source_message_id} IS NOT NULL)`,
  ),
  inquiryIndex: index('idx_inquiry_deliveries_inquiry_id').on(t.inquiry_id),
  retryIndex: index('idx_inquiry_deliveries_retry').on(t.status, t.updated_at),
  replyIndex: index('idx_inquiry_deliveries_reply').on(t.telegram_message_id, t.recipient_telegram_id),
}));
