import test from 'node:test';
import assert from 'node:assert/strict';

import {
  handleCallbackQuery,
  parseCatalogCallbackData,
} from '../../tgcloud/handlers/callback_query.js';

function callback(data, id = 1001) {
  return {
    id: 'query-1',
    data,
    from: { id, language_code: 'en' },
    message: { chat: { id: 42 } },
  };
}

test('parses only the stable catalog action format', () => {
  assert.deepEqual(parseCatalogCallbackData('catalog.publish:2000000000008'), {
    command: 'catalog.publish',
    product_id: '2000000000008',
  });
  assert.deepEqual(parseCatalogCallbackData('catalog.hide:2000000000008'), {
    command: 'catalog.hide',
    product_id: '2000000000008',
  });
  assert.equal(parseCatalogCallbackData('catalog.publish 2000000000008'), null);
  assert.equal(parseCatalogCallbackData('catalog.delete:2000000000008'), null);
});

test('acknowledges malformed callbacks and does not invoke the service', async () => {
  const calls = [];
  const result = await handleCallbackQuery(callback('not-an-action'), {}, {
    api: {
      async answerCallbackQuery(input) { calls.push(['answer', input]); },
      async sendMessage(input) { calls.push(['message', input]); },
    },
    catalogService: { async execute() { throw new Error('must not run'); } },
  });
  assert.equal(result.ok, false);
  assert.deepEqual(calls[0], ['answer', { callback_query_id: 'query-1' }]);
  assert.equal(calls[1][0], 'message');
});

test('routes authorized publish and refuses unauthorized callbacks without mutation', async () => {
  const calls = [];
  const service = {
    async execute(actor, action) {
      calls.push([actor, action]);
      if (actor !== 1001) {
        const error = new Error('no');
        error.code = 'ADMIN_NOT_AUTHORIZED';
        throw error;
      }
      return { ok: true, command: action.command, product_id: action.product_id };
    },
  };
  const administratorRepository = {
    async findAdministratorByTelegramId(id) {
      return id === 1001 ? { telegram_id: id, is_active: true } : null;
    },
  };
  const api = {
    async answerCallbackQuery(input) { calls.push(['answer', input]); },
    async sendMessage(input) { calls.push(['message', input]); },
  };

  const success = await handleCallbackQuery(callback('catalog.publish:2000000000008'), {}, {
    api,
    catalogService: service,
    administratorRepository,
  });
  assert.deepEqual(success, { ok: true, command: 'catalog.publish', product_id: '2000000000008' });
  const refused = await handleCallbackQuery(callback('catalog.hide:2000000000008', 2002), {}, {
    api,
    catalogService: service,
    administratorRepository,
  });
  assert.equal(refused.code, 'ADMIN_NOT_AUTHORIZED');
  assert.equal(calls.filter((call) => call[0] === 'answer').length, 2);
  assert.equal(calls.filter((call) => Array.isArray(call) && call[0] === 2002).length, 0);
});
