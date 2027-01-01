import {
  validateProductId,
  validateQuantity,
  validateSubmissionId,
} from './validation.js';

const SETTING_KEY = 'inquiry_mode';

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
  const [{ default: db, and, eq }, schema] = await Promise.all([
    import('sdk/db'),
    import('../schema.js'),
  ]);
  const {
    administrators,
    cart_inquiries,
    cart_items,
    carts,
    customers,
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
  };
}
