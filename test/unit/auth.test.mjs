import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../../tgcloud/lib/auth.js', import.meta.url), 'utf8');
const auth = await import(`data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`);

const verified = (id = 1001) => ({ initData: { user: { id } } });

function repository({ customer, administrator } = {}) {
  return {
    async findCustomerByTelegramId(id) {
      return customer?.telegram_id === id ? customer : undefined;
    },
    async findAdministratorByTelegramId(id) {
      return administrator?.telegram_id === id ? administrator : undefined;
    },
  };
}

test('extracts identity only from verified initData', () => {
  assert.equal(auth.getVerifiedTelegramId(verified(1001)), 1001);
  for (const context of [
    {},
    { user_id: 1001 },
    { initData: { user: { id: '1001' } } },
    { initData: { user: { id: 0 } } },
    { initData: { user: { id: 1.5 } } },
  ]) {
    assert.throws(
      () => auth.getVerifiedTelegramId(context),
      (error) => error.code === 'AUTHENTICATION_REQUIRED',
    );
  }
});

test('extracts handler identity from real message and callback-query shapes', () => {
  const message = { message_id: 1, from: { id: 1001 }, text: '/status' };
  const callbackQuery = { id: 'query-1', from: { id: 2001 }, data: 'confirm' };
  assert.equal(auth.getHandlerTelegramId(message, {}), 1001);
  assert.equal(auth.getHandlerTelegramId({}, { update: { callback_query: callbackQuery } }), 2001);
  for (const input of [
    [{ message_id: 1, from: { id: '1001' } }, {}],
    [{ message_id: 1, from: { id: 0 } }, {}],
    [{ user_id: 1001 }, { update: { message: { from: { id: '1001' } } } }],
    [{}, {}],
  ]) {
    assert.throws(
      () => auth.getHandlerTelegramId(...input),
      (error) => error.code === 'AUTHENTICATION_REQUIRED',
    );
  }
});

test('resolves a customer using only the verified Telegram ID', async () => {
  const customer = { id: 7, telegram_id: 1001, language: 'ru' };
  const calls = [];
  const repo = {
    async findCustomerByTelegramId(id) {
      calls.push(id);
      return customer;
    },
  };
  assert.deepEqual(await auth.resolveCustomer(verified(), repo), customer);
  assert.deepEqual(calls, [1001]);
});

test('customer resolution has stable failures and rejects mismatched records', async () => {
  await assert.rejects(
    auth.resolveCustomer(verified(), repository()),
    (error) => error.code === 'CUSTOMER_NOT_FOUND' && error.message === 'Customer is not available.',
  );
  const mismatchedRepository = {
    async findCustomerByTelegramId() {
      return { id: 7, telegram_id: 2002 };
    },
  };
  await assert.rejects(
    auth.resolveCustomer(verified(), mismatchedRepository),
    (error) => error.code === 'CUSTOMER_NOT_FOUND',
  );
});

test('authorizes only an active administrator matching verified identity', async () => {
  const administrator = { telegram_id: 1001, is_active: true };
  const result = await auth.requireActiveAdministrator(verified(), repository({ administrator }));
  assert.deepEqual(result, { actor_telegram_id: 1001, administrator });
  assert.equal(auth.authorizeAdministrator, auth.requireActiveAdministrator);

  for (const record of [
    undefined,
    { telegram_id: 1001, is_active: false },
    { telegram_id: 2002, is_active: true },
  ]) {
    await assert.rejects(
      auth.requireActiveAdministrator(verified(), repository({ administrator: record })),
      (error) => error.code === 'ADMIN_NOT_AUTHORIZED' && error.message === 'You are not authorized as an administrator.',
    );
  }
});

test('authorizes handler senders through the explicit handler adapter', async () => {
  const message = { message_id: 1, from: { id: 1001 }, text: '/status' };
  const callbackQuery = { id: 'query-1', from: { id: 2001 }, data: 'confirm' };
  const messageResult = await auth.requireActiveHandlerAdministrator(
    message,
    { update: { message } },
    repository({ administrator: { telegram_id: 1001, is_active: true } }),
  );
  const callbackResult = await auth.requireActiveAdministrator(
    { payload: {}, context: { update: { callback_query: callbackQuery } } },
    repository({ administrator: { telegram_id: 2001, is_active: true } }),
    auth.handlerIdentityAdapter,
  );
  assert.equal(messageResult.actor_telegram_id, 1001);
  assert.equal(callbackResult.actor_telegram_id, 2001);
});

test('authorization rejects malformed identity before repository access', async () => {
  let called = false;
  const repo = {
    async findAdministratorByTelegramId() {
      called = true;
    },
  };
  await assert.rejects(
    auth.requireActiveAdministrator({ initData: { user: { id: '1001' } } }, repo),
    (error) => error.code === 'AUTHENTICATION_REQUIRED',
  );
  assert.equal(called, false);
});
