const SENSITIVE_KEYS = new Set([
  'initdata',
  'rawinitdata',
  'token',
  'access_token',
  'refresh_token',
  'bot_token',
  'secret',
  'password',
  'credential',
  'credentials',
  'authorization',
  'cookie',
  'phone',
  'phone_number',
  'address',
  'comment',
  'items',
  'items_snapshot',
  'customer',
  'customer_id',
  'order',
  'order_payload',
  'payload',
]);

const SAFE_KEYS = new Set([
  'correlation_id',
  'event',
  'level',
  'timestamp',
  'actor_category',
  'actor_id',
  'command',
  'entity_type',
  'entity_id',
  'order_id',
  'notification_id',
  'product_id',
  'submission_id',
  'result',
  'result_category',
  'status',
  'target_status',
  'failure_code',
  'error_code',
  'retryable',
  'duplicate_risk',
  'selected_count',
  'processed_count',
  'attempt_count',
]);

function keyName(key) {
  return String(key).toLowerCase().replace(/[-\s]/g, '_');
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null);
}

function redactValue(value, key) {
  const normalizedKey = keyName(key);
  if (SENSITIVE_KEYS.has(normalizedKey) || normalizedKey.includes('init_data')) {
    return undefined;
  }

  if (typeof value === 'string' || typeof value === 'number' ||
      typeof value === 'boolean' || value === null) {
    return value;
  }

  if (Array.isArray(value)) {
    return undefined;
  }

  if (isPlainObject(value)) {
    return redactFields(value);
  }

  return undefined;
}

function redactFields(fields) {
  if (!isPlainObject(fields)) return {};

  const result = {};
  for (const [key, value] of Object.entries(fields)) {
    const normalizedKey = keyName(key);
    if (!SAFE_KEYS.has(normalizedKey) || SENSITIVE_KEYS.has(normalizedKey)) continue;
    const redacted = redactValue(value, normalizedKey);
    if (redacted !== undefined) result[normalizedKey] = redacted;
  }
  return result;
}

export function redact(fields) {
  return redactFields(fields);
}

export function createCorrelationId(prefix = 'corr') {
  const randomUuid = globalThis.crypto && globalThis.crypto.randomUUID;
  const suffix = typeof randomUuid === 'function'
    ? randomUuid.call(globalThis.crypto)
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${suffix}`;
}

function writeLog(sink, level, event, fields, correlationId, clock) {
  const record = {
    timestamp: clock(),
    level,
    event,
    correlation_id: correlationId,
    ...redactFields(fields),
  };
  const output = JSON.stringify(record);
  const writer = typeof sink[level] === 'function' ? sink[level] : sink.log;
  writer.call(sink, output);
  return record;
}

export function createLogger({
  correlationId = createCorrelationId(),
  sink = console,
  clock = () => new Date().toISOString(),
} = {}) {
  const log = (level, event, fields = {}) =>
    writeLog(sink, level, event, fields, correlationId, clock);

  return {
    correlationId,
    log,
    info: (event, fields) => log('info', event, fields),
    warn: (event, fields) => log('warn', event, fields),
    error: (event, fields) => log('error', event, fields),
    audit: (event, fields) => log('info', event, {
      ...fields,
      result_category: fields && fields.result_category ? fields.result_category : 'audit',
    }),
    child: (fields = {}) => createLogger({
      correlationId,
      sink,
      clock,
    }).with(fields),
    with: (baseFields = {}) => ({
      correlationId,
      log: (level, event, fields = {}) => log(level, event, { ...baseFields, ...fields }),
      info: (event, fields) => log('info', event, { ...baseFields, ...fields }),
      warn: (event, fields) => log('warn', event, { ...baseFields, ...fields }),
      error: (event, fields) => log('error', event, { ...baseFields, ...fields }),
      audit: (event, fields) => log('info', event, {
        ...baseFields,
        ...fields,
        result_category: fields && fields.result_category ? fields.result_category : 'audit',
      }),
    }),
  };
}

export function logEvent(level, event, fields = {}, options = {}) {
  return createLogger(options).log(level, event, fields);
}
