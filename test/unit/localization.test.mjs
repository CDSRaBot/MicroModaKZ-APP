import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DISPLAY_TIME_ZONE,
  getMessage,
  getPrimaryProductText,
  formatDisplayTime,
  localizeProduct,
  selectLocale,
} from '../../tgcloud/lib/localization.js';

test('selects supported customer languages and falls back safely', () => {
  assert.equal(selectLocale('kk'), 'kk');
  assert.equal(selectLocale('RU-ru'), 'ru');
  assert.equal(selectLocale(undefined, ['xx', 'en-US']), 'en');
  assert.equal(selectLocale('de'), 'ru');
});

test('renders the same system message key in all supported languages', () => {
  const messages = ['kk', 'ru', 'en'].map((language) =>
    getMessage('PRODUCT_NOT_FOUND', language),
  );
  assert.equal(new Set(messages).size, 3);
  assert.equal(getMessage('INVALID_DELIVERY_ADDRESS', 'en'), 'Delivery address is required.');
  assert.equal(getMessage('UNKNOWN_CODE', 'en'), 'Please check the submitted data.');
});

test('formats display times in the Almaty time zone', () => {
  const displayed = formatDisplayTime('2026-01-15T12:30:00.000Z', 'en');
  const attemptedUtcOverride = formatDisplayTime(
    '2026-01-15T12:30:00.000Z',
    'en',
    { timeZone: 'UTC' },
  );
  assert.match(displayed, /Jan 15, 2026/);
  assert.match(displayed, /17:30/);
  assert.equal(attemptedUtcOverride, displayed);
  assert.equal(DISPLAY_TIME_ZONE, 'Asia/Almaty');
});

test('returns primary-language product text without inventing translations', () => {
  const product = {
    id: '2001234567893',
    name: 'Көйлек',
    description: undefined,
    price_kzt: 12000,
  };
  assert.deepEqual(getPrimaryProductText(product), {
    name: 'Көйлек',
    description: null,
  });
  assert.deepEqual(localizeProduct(product), { ...product, description: null });
});
