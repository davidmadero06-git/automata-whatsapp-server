import assert from 'node:assert/strict';
import { test } from 'node:test';

import { withLabelResync } from '../src/utils/label-resync';

const fakeKeys = () => {
  const sets: unknown[] = [];
  return { sets, keys: { get: async () => ({}), set: async (data: unknown) => void sets.push(data) } };
};

test('a label write on a refused collection version drops it and runs again', async () => {
  const { sets, keys } = fakeKeys();
  let calls = 0;
  await withLabelResync(
    keys,
    async () => {
      if (++calls === 1) throw new Error('app-state collection is not synchronized');
    },
    async () => assert.fail('the phone was asked'),
  );
  assert.equal(calls, 2);
  assert.deepEqual(sets, [{ 'app-state-sync-version': { regular: null } }]);
});

test('any other error is thrown without touching the stored state', async () => {
  const { sets, keys } = fakeKeys();
  await assert.rejects(
    withLabelResync(
      keys,
      async () => {
        throw new Error('Connection Closed');
      },
      async () => assert.fail('the phone was asked'),
    ),
    /Connection Closed/,
  );
  assert.equal(sets.length, 0);
});

test('when the snapshot fails too, the phone is asked and the write runs once more', async () => {
  const { keys } = fakeKeys();
  let recovered = false;
  let calls = 0;
  await withLabelResync(
    keys,
    async () => {
      calls++;
      if (!recovered) throw new Error('app-state collection is not synchronized');
    },
    async () => void (recovered = true),
  );
  assert.equal(calls, 3);
});
