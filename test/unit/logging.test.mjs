import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createCorrelationId,
  createLogger,
  logEvent,
  redact,
} from '../../tgcloud/lib/logging.js';

function sink() {
  const calls = [];
  const loggerSink = {};
  for (const level of ['log', 'info', 'warn', 'error']) {
    loggerSink[level] = (line) => calls.push({ level, record: JSON.parse(line) });
  }
  return { calls, loggerSink };
}

test('creates correlation IDs with a stable prefix and unique suffix', () => {
  const first = createCorrelationId();
  const second = createCorrelationId('request');

  assert.match(first, /^corr-/);
  assert.match(second, /^request-/);
  assert.notEqual(first, second);
});

test('redacts authentication material and customer/order payloads', () => {
  const result = redact({
    correlation_id: 'corr-1',
    actor_category: 'customer',
    raw_init_data: 'auth-date=secret',
    token: 'bot-token',
    phone: '+77001234567',
    order: { order_id: 'ord-1', total_kzt: 1000 },
    total_kzt: 1000,
    failure_code: 'INVALID_INPUT',
  });

  assert.deepEqual(result, {
    correlation_id: 'corr-1',
    actor_category: 'customer',
    failure_code: 'INVALID_INPUT',
  });
});

test('writes a structured record with a shared correlation ID', () => {
  const { calls, loggerSink } = sink();
  const logger = createLogger({
    correlationId: 'corr-fixed',
    sink: loggerSink,
    clock: () => '2026-12-27T00:00:00.000Z',
  });

  logger.audit('order.created', {
    actor_id: 1001,
    order_id: 'ord-1',
    status: 'created',
    customer: { phone: '+77001234567' },
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].level, 'info');
  assert.deepEqual(calls[0].record, {
    timestamp: '2026-12-27T00:00:00.000Z',
    level: 'info',
    event: 'order.created',
    correlation_id: 'corr-fixed',
    actor_id: 1001,
    order_id: 'ord-1',
    status: 'created',
    result_category: 'audit',
  });
});

test('supports child fields and standalone event logging', () => {
  const { calls, loggerSink } = sink();
  const logger = createLogger({ correlationId: 'corr-child', sink: loggerSink });
  logger.child({ command: 'catalog.publish' }).info('catalog.updated', {
    product_id: '2001234567893',
    result_category: 'success',
  });
  logEvent('warn', 'notification.failed', {
    order_id: 'ord-2',
    failure_code: 'BOT_API',
    payload: { phone: '+77001234567' },
  }, { correlationId: 'corr-standalone', sink: loggerSink });

  assert.equal(calls[0].record.command, 'catalog.publish');
  assert.equal(calls[0].record.correlation_id, 'corr-child');
  assert.equal(calls[1].record.correlation_id, 'corr-standalone');
  assert.equal(calls[1].record.payload, undefined);
});
