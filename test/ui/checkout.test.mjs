import test from 'node:test';
import assert from 'node:assert/strict';

import { validateCheckoutDraft } from '../../src/state/checkout.ts';

const validPickup = {
  phone: '+7 700 123-45-67',
  phoneConsentConfirmed: true,
  fulfilmentType: 'pickup',
  address: '',
  comment: '',
};

test('accepts valid pickup and delivery drafts', () => {
  assert.equal(validateCheckoutDraft(validPickup), null);
  assert.equal(validateCheckoutDraft({
    ...validPickup,
    fulfilmentType: 'delivery',
    address: 'ул. Абая, 10, кв. 3',
  }), null);
});

test('validates phone, explicit consent, fulfilment, and delivery address by field', () => {
  assert.equal(validateCheckoutDraft({ ...validPickup, phone: '123' }), 'phone');
  assert.equal(validateCheckoutDraft({ ...validPickup, phoneConsentConfirmed: false }), 'phoneConsentConfirmed');
  assert.equal(validateCheckoutDraft({ ...validPickup, fulfilmentType: 'other' }), 'fulfilmentType');
  assert.equal(validateCheckoutDraft({
    ...validPickup,
    fulfilmentType: 'delivery',
    address: '  ',
  }), 'address');
});

test('keeps form drafts as ordinary in-memory values without transforming content', () => {
  const draft = {
    ...validPickup,
    fulfilmentType: 'delivery',
    address: 'Алматы, <script>not markup</script>',
    comment: 'Позвонить по приезде',
  };
  assert.equal(validateCheckoutDraft(draft), null);
  assert.equal(draft.address, 'Алматы, <script>not markup</script>');
});
