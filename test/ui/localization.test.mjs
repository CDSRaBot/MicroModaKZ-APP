import test from 'node:test';
import assert from 'node:assert/strict';

import { messages } from '../../src/i18n/messages.ts';

test('inquiry checkout and conversation messages exist in every supported locale', () => {
  const keys = [
    'inquiryCheckout',
    'inquiryDisclosure',
    'inquiryRelayDisclosure',
    'submitInquiry',
    'retryInquiry',
    'inquirySending',
    'inquiryRecoveryNotice',
    'inquiryError',
    'inquiryUncertain',
    'inquiryModeChanged',
    'activeInquiry',
    'inquiryEmptyCart',
    'inquiryItems',
    'inquiryTotal',
    'inquirySaved',
    'inquiryId',
    'inquiryPublished',
    'inquirySavedControl',
    'inquirySavedNoChat',
    'inquiryAdminNotified',
    'inquiryAdminDelayed',
    'inquiryConversationNote',
    'checkoutConfigError',
  ];

  for (const locale of ['kk', 'ru', 'en']) {
    for (const key of keys) {
      assert.equal(typeof messages[locale][key], 'string', `${locale}.${key}`);
      assert.ok(messages[locale][key].trim(), `${locale}.${key} must not be empty`);
    }
  }
});
