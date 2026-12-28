import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ValidationError,
  normalizePhone,
  validateDelivery,
  validateFulfilmentType,
  validateImages,
  validateLanguage,
  validatePhoneConsent,
  validatePrice,
  validateProductId,
  validateQuantity,
  validateSubmissionId,
} from '../../tgcloud/lib/validation.js';

const validEan = '2000000000008';

function errorCode(fn, code) {
  assert.throws(fn, (error) => error instanceof ValidationError && error.code === code);
}

test('normalizes and validates Kazakhstan phones with explicit consent', () => {
  assert.deepEqual(validatePhoneConsent('+7 (700) 123-45-67', {
    confirmed: true,
    source: 'explicit',
  }), { phone: '+77001234567', phone_consent_source: 'explicit' });
  errorCode(() => normalizePhone('+87001234567'), 'INVALID_PHONE');
  errorCode(() => validatePhoneConsent('+77001234567', { confirmed: false, source: 'explicit' }), 'PHONE_CONSENT_REQUIRED');
});

test('validates constrained scalar fields and EAN-13 prefixes', () => {
  assert.equal(validateLanguage('kk'), 'kk');
  assert.equal(validateProductId(validEan), validEan);
  assert.equal(validatePrice(0), 0);
  assert.equal(validateQuantity(2), 2);
  assert.equal(validateSubmissionId(' submission-1 '), 'submission-1');
  assert.equal(validateSubmissionId('x'.repeat(200)), 'x'.repeat(200));
  errorCode(() => validateSubmissionId('x'.repeat(201)), 'INVALID_SUBMISSION_ID');
  errorCode(() => validateLanguage('de'), 'INVALID_LANGUAGE');
  errorCode(() => validateProductId('2000000000007'), 'INVALID_PRODUCT_ID');
  errorCode(() => validateProductId('4006381333931'), 'INVALID_PRODUCT_ID');
  errorCode(() => validatePrice(-1), 'INVALID_PRICE');
  errorCode(() => validateQuantity(0), 'INVALID_QUANTITY');
  errorCode(() => validateSubmissionId(''), 'INVALID_SUBMISSION_ID');
});

test('validates image source, metadata, and path trust boundaries', () => {
  const images = validateImages([{
    url: 'https://cdn.example/item.webp',
    mime_type: 'image/webp',
    width: 1200,
    height: 1200,
    file_id: 'telegram-file',
  }, {
    storage_key: 'products/item.jpg',
    mime_type: 'image/jpeg',
    width: 1,
    height: 10000,
  }]);
  assert.equal(images.length, 2);
  errorCode(() => validateImages([{
    url: 'http://cdn.example/item.webp',
    mime_type: 'image/webp',
    width: 1,
    height: 1,
  }]), 'INVALID_PRODUCT_IMAGE');
  errorCode(() => validateImages([{
    storage_key: '../item.jpg',
    mime_type: 'image/jpeg',
    width: 1,
    height: 1,
  }]), 'INVALID_PRODUCT_IMAGE');
});

test('requires an address only for delivery and normalizes delivery fields', () => {
  assert.deepEqual(validateDelivery({ type: 'pickup' }), { type: 'pickup' });
  assert.deepEqual(validateDelivery({
    type: 'delivery',
    address: '  Abay 10  ',
    comment: '  Call first ',
  }), { type: 'delivery', address: 'Abay 10', comment: 'Call first' });
  errorCode(() => validateDelivery({ type: 'delivery' }), 'INVALID_DELIVERY_ADDRESS');
  errorCode(() => validateFulfilmentType('courier'), 'INVALID_FULFILMENT_TYPE');
});
