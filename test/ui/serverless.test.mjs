import test from 'node:test';
import assert from 'node:assert/strict';

import { createServerlessClient } from '../../src/api/serverless.ts';

test('serverless client requires Telegram initialization data and the host bridge', () => {
  assert.equal(createServerlessClient(undefined), null);
  assert.equal(createServerlessClient({ Serverless: { call() {} } }), null);
  assert.equal(createServerlessClient({ initData: 'query_id=demo' }), null);
});

test('serverless client delegates requests through the host callback without forwarding init data', async () => {
  const calls = [];
  const client = createServerlessClient({
    initData: 'query_id=demo',
    Serverless: {
      call(name, input, callback) {
        calls.push({ name, input });
        callback(null, { items: [], total_kzt: 0 });
      },
    },
  });
  assert.ok(client);
  await client.getCart('ru');
  assert.deepEqual(calls, [{ name: 'cart', input: { operation: 'get', language: 'ru' } }]);
});
