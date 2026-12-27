// Authentication and authorization at the platform identity boundary.
// Repositories are injected so this module remains deterministic in local tests.

const AUTHENTICATION_FAILURE = Object.freeze({
  code: 'AUTHENTICATION_REQUIRED',
  message: 'Authentication is required.',
});
const CUSTOMER_FAILURE = Object.freeze({
  code: 'CUSTOMER_NOT_FOUND',
  message: 'Customer is not available.',
});
const ADMIN_FAILURE = Object.freeze({
  code: 'ADMIN_NOT_AUTHORIZED',
  message: 'You are not authorized as an administrator.',
});

export class AuthError extends Error {
  constructor({ code, message }) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
    this.category = 'authentication';
  }
}

function fail(failure) {
  throw new AuthError(failure);
}

function validateTelegramId(id) {
  if (!Number.isSafeInteger(id) || id <= 0) fail(AUTHENTICATION_FAILURE);
  return Number(id);
}

/** Read only the identity in platform-verified Mini App init data. */
export function getVerifiedTelegramId(ctx) {
  return validateTelegramId(ctx?.initData?.user?.id);
}

/**
 * Read a handler sender from a Telegram update payload or its update context.
 * The accepted shapes are Message.from and CallbackQuery.from only.
 */
export function getHandlerTelegramId(payload, context) {
  const update = context?.update;
  const sender = payload?.from
    ?? update?.message?.from
    ?? update?.callback_query?.from;
  return validateTelegramId(sender?.id);
}

/** Explicit adapter for endpoint callers. */
export const endpointIdentityAdapter = Object.freeze({
  getTelegramId: getVerifiedTelegramId,
});

/** Explicit adapter for handler callers: { payload, context }. */
export const handlerIdentityAdapter = Object.freeze({
  getTelegramId: ({ payload, context }) => getHandlerTelegramId(payload, context),
});

function requireRepositoryMethod(repository, method) {
  if (!repository || typeof repository[method] !== 'function') {
    throw new TypeError(`Auth repository must implement ${method}().`);
  }
  return repository[method].bind(repository);
}

/** Resolve the customer belonging to the verified Mini App user. */
export async function resolveCustomer(ctx, repository) {
  const telegramId = getVerifiedTelegramId(ctx);
  const findCustomer = requireRepositoryMethod(repository, 'findCustomerByTelegramId');
  const customer = await findCustomer(telegramId);
  if (!customer || customer.telegram_id !== telegramId) fail(CUSTOMER_FAILURE);
  return customer;
}

/**
 * Require an active administrator using the supplied identity adapter.
 * The default adapter is the endpoint's verified init-data boundary.
 */
export async function requireActiveAdministrator(input, repository, adapter = endpointIdentityAdapter) {
  const identityAdapter = adapter?.getTelegramId;
  if (typeof identityAdapter !== 'function') {
    throw new TypeError('Auth identity adapter must implement getTelegramId().');
  }
  const telegramId = validateTelegramId(identityAdapter(input));
  const findAdministrator = requireRepositoryMethod(repository, 'findAdministratorByTelegramId');
  const administrator = await findAdministrator(telegramId);
  if (
    !administrator ||
    administrator.telegram_id !== telegramId ||
    administrator.is_active !== true
  ) {
    fail(ADMIN_FAILURE);
  }
  return {
    actor_telegram_id: telegramId,
    administrator,
  };
}

/** Handler convenience wrapper with no endpoint identity fallback. */
export async function requireActiveHandlerAdministrator(payload, context, repository) {
  return requireActiveAdministrator({ payload, context }, repository, handlerIdentityAdapter);
}

export const authorizeAdministrator = requireActiveAdministrator;
