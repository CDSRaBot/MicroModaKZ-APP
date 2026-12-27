import test from 'node:test';
import assert from 'node:assert/strict';

test('local test runner is available without Serverless access', () => {
  assert.equal(typeof test, 'function');
});
