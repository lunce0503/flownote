import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSyncBatch, DEVICE_SYNC_HEADER, isDeviceSyncNetworkRequest, runWithDeviceSyncNetwork } from './deviceSyncNetwork.ts';

test('offline reconciliation network access is scoped and requires the private marker', async () => {
  const marked = { [DEVICE_SYNC_HEADER]: '1' };
  assert.equal(isDeviceSyncNetworkRequest(marked), false);
  await runWithDeviceSyncNetwork(async () => {
    assert.equal(isDeviceSyncNetworkRequest({}), false);
    assert.equal(isDeviceSyncNetworkRequest(marked), true);
    assert.equal(isDeviceSyncNetworkRequest(new Headers(marked)), true);
  });
  assert.equal(isDeviceSyncNetworkRequest(marked), false);
});

test('a failed note read drains its sibling and the other collections before retry', async () => {
  const marker = { [DEVICE_SYNC_HEADER]: '1' };
  const pending = Promise.withResolvers();
  const failure = new Error('interrupted note read');
  const sync = runWithDeviceSyncNetwork(() => readSyncBatch([
    readSyncBatch([Promise.reject(failure), pending.promise]),
    Promise.resolve('diary'),
  ]));
  const failed = assert.rejects(sync, error => error === failure);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(isDeviceSyncNetworkRequest(marker), true);
  pending.resolve('second note');
  await failed;
  assert.equal(isDeviceSyncNetworkRequest(marker), false);
  assert.deepEqual(await readSyncBatch([Promise.resolve('first'), Promise.resolve('second')]), ['first', 'second']);
});
