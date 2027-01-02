import test from 'node:test';
import assert from 'node:assert/strict';

import { createSubmissionManager } from '../../src/state/submission.ts';

function createStorage(initialEntries = []) {
  const values = new Map(initialEntries);
  return {
    values,
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); },
    removeItem(key) { values.delete(key); },
  };
}

test('reuses the same submission ID until a definitive confirmation clears it', () => {
  const storage = createStorage();
  let generated = 0;
  const manager = createSubmissionManager(storage, () => `submission-${++generated}`);

  assert.equal(manager.getCurrent(), null);
  assert.equal(manager.getOrCreate(), 'submission-1');
  assert.equal(manager.getOrCreate(), 'submission-1');
  assert.deepEqual([...storage.values.entries()], [['micromoda.pending-order.submission-id', 'submission-1']]);
  manager.clear();
  assert.equal(manager.getCurrent(), null);
  assert.equal(storage.values.size, 0);
});

test('recovers an unresolved submission ID after a new app instance is created', () => {
  const storage = createStorage([['micromoda.pending-order.submission-id', 'previous-submission']]);
  let generated = false;
  const manager = createSubmissionManager(storage, () => {
    generated = true;
    return 'unexpected-new-id';
  });

  assert.equal(manager.getCurrent(), 'previous-submission');
  assert.equal(manager.getOrCreate(), 'previous-submission');
  assert.equal(generated, false);
});

test('keeps order and inquiry submission IDs separate', () => {
  const storage = createStorage();
  const order = createSubmissionManager(storage, () => 'order-id');
  const inquiry = createSubmissionManager(storage, () => 'inquiry-id', 'inquiry');

  assert.equal(order.getOrCreate(), 'order-id');
  assert.equal(inquiry.getOrCreate(), 'inquiry-id');
  assert.equal(order.getCurrent(), 'order-id');
  assert.equal(inquiry.getCurrent(), 'inquiry-id');
  order.clear();
  assert.equal(order.getCurrent(), null);
  assert.equal(inquiry.getCurrent(), 'inquiry-id');
});

test('ignores empty malformed stored values and creates a fresh opaque ID', () => {
  const storage = createStorage([['micromoda.pending-order.submission-id', '  ']]);
  const manager = createSubmissionManager(storage, () => 'new-submission');

  assert.equal(manager.getCurrent(), null);
  assert.equal(manager.getOrCreate(), 'new-submission');
});

test('propagates storage failures instead of returning an ID that cannot survive reload', () => {
  const readFailure = createSubmissionManager({
    getItem() { throw new Error('storage unavailable'); },
    setItem() {},
    removeItem() {},
  });
  assert.throws(() => readFailure.getCurrent(), /storage unavailable/);

  const writeFailure = createSubmissionManager({
    getItem() { return null; },
    setItem() { throw new Error('storage unavailable'); },
    removeItem() {},
  }, () => 'not-persisted');
  assert.throws(() => writeFailure.getOrCreate(), /storage unavailable/);
});
