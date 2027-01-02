import test from 'node:test';
import assert from 'node:assert/strict';

import { isConfirmedInquiryOutcome } from '../../src/state/inquiry.ts';

function outcome(overrides = {}) {
  return {
    inquiry_id: 'inquiry-1',
    status: 'open',
    items: [{
      product_id: '2000000000008',
      name: 'Dress',
      attributes: {},
      quantity: 1,
      unit_price_kzt: 1000,
      line_total_kzt: 1000,
    }],
    total_kzt: 1000,
    submission_id: 'submission-1',
    replayed: false,
    publication: {
      publication_state: 'unknown',
      customer_control_state: 'delivered',
      administrator_notifications: {
        attempted: 1,
        delivered: 1,
        failed: 0,
        unknown: 0,
        skipped: 0,
      },
    },
    ...overrides,
  };
}

test('accepts a persisted inquiry with an explicit partial publication outcome', () => {
  assert.equal(isConfirmedInquiryOutcome(outcome(), 'submission-1'), true);
});

test('does not confirm malformed outcomes or an outcome for a different submission', () => {
  assert.equal(isConfirmedInquiryOutcome(outcome({ status: 'pending' }), 'submission-1'), false);
  assert.equal(isConfirmedInquiryOutcome(outcome({ publication: undefined }), 'submission-1'), false);
  assert.equal(isConfirmedInquiryOutcome(outcome({ submission_id: 'other' }), 'submission-1'), false);
  assert.equal(isConfirmedInquiryOutcome(outcome({ items: [] }), 'submission-1'), false);
  assert.equal(isConfirmedInquiryOutcome(outcome({
    publication: {
      publication_state: 'delivered',
      customer_control_state: 'not_needed',
      administrator_notifications: { attempted: -1 },
    },
  }), 'submission-1'), false);
});
