import test from 'node:test';
import assert from 'node:assert/strict';

import {
  handleMiniAppStart,
  isStartCommand,
} from '../../tgcloud/lib/miniapp-launch.js';

function message(text = '/start', chat = { id: 1001, type: 'private' }) {
  return {
    text,
    chat,
    from: { id: 1001, language_code: 'en' },
  };
}

test('private /start sends a localized inline Web App launch button', async () => {
  const sent = [];
  const result = await handleMiniAppStart(message('/start@MicroModaBot ref'), {
    api: { async sendMessage(payload) { sent.push(payload); } },
    miniAppUrl: 'https://app123456.tgcloud.ai/',
  });

  assert.deepEqual(result, { ok: true, command: 'start' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].text, 'Welcome to the “MicroModa KZ” catalog!');
  assert.deepEqual(sent[0].reply_markup, {
    inline_keyboard: [[{
      text: 'Open shop',
      web_app: { url: 'https://app123456.tgcloud.ai/' },
    }]],
  });
});

test('private /start localizes the launch button for the supported languages', async () => {
  for (const [language, expectedText, expectedButton] of [
    ['kk', 'MicroModa KZ каталогына қош келдіңіз!', 'Дүкенді ашу'],
    ['ru', 'Добро пожаловать в каталог «MicroModa KZ»!', 'Открыть магазин'],
  ]) {
    const sent = [];
    await handleMiniAppStart({
      ...message(),
      from: { id: 1001, language_code: language },
    }, {
      api: { async sendMessage(payload) { sent.push(payload); } },
      miniAppUrl: 'https://app123456.tgcloud.ai/',
    });

    assert.equal(sent[0].text, expectedText);
    assert.equal(sent[0].reply_markup.inline_keyboard[0][0].text, expectedButton);
  }
});

test('does not attach a Web App button in a group chat', async () => {
  const sent = [];
  const result = await handleMiniAppStart(
    message('/start', { id: -2001, type: 'group' }),
    {
      api: { async sendMessage(payload) { sent.push(payload); } },
      miniAppUrl: 'https://app123456.tgcloud.ai/',
    },
  );

  assert.deepEqual(result, { ok: false, code: 'PRIVATE_CHAT_REQUIRED' });
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /private chat/u);
  assert.equal(Object.hasOwn(sent[0], 'reply_markup'), false);
});

test('surfaces missing or invalid Mini App configuration without sending an unsafe URL', async () => {
  const warnings = [];
  const sent = [];
  const result = await handleMiniAppStart(message('/start'), {
    api: { async sendMessage(payload) { sent.push(payload); } },
    miniAppUrl: 'http://example.com/',
    logger: { warn(...args) { warnings.push(args); } },
  });

  assert.deepEqual(result, { ok: false, code: 'MINI_APP_URL_NOT_CONFIGURED' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].text, 'The shop is not available yet. Please try again later.');
  assert.equal(Object.hasOwn(sent[0], 'reply_markup'), false);
  assert.deepEqual(warnings[0], ['miniapp_start_unconfigured', {
    result_category: 'blocked',
    failure_code: 'MINI_APP_URL_NOT_CONFIGURED',
  }]);
});

test('does not treat a longer command beginning with /start as the start command', async () => {
  assert.equal(isStartCommand('/startover'), false);
  assert.equal(isStartCommand('/start@MicroModaBot arg'), true);
});
