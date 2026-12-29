import { useMultiFileAuthStateRedisDb } from '@utils/use-multi-file-auth-state-redis-db';
import { BufferJSON, proto } from 'baileys';
import assert from 'node:assert/strict';
import test from 'node:test';

test('a stored app-state sync key is read back with the same bytes', async () => {
  const stored = new Map<string, string>();
  const cache = {
    hSet: async (_: string, key: string, data: unknown) =>
      void stored.set(key, JSON.stringify(data, BufferJSON.replacer)),
    hGet: async (_: string, key: string) =>
      stored.has(key) ? JSON.parse(stored.get(key), BufferJSON.reviver) : null,
  };
  const { state } = await useMultiFileAuthStateRedisDb('i', cache as any);
  const keyData = Buffer.alloc(32, 7);

  await state.keys.set({ 'app-state-sync-key': { k: proto.Message.AppStateSyncKeyData.create({ keyData }) } });
  const { k } = await state.keys.get('app-state-sync-key', ['k']);

  assert.deepEqual(Buffer.from(k.keyData), keyData);
});
