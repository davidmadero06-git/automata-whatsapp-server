import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';

import { encodeSyncdPatch, proto } from 'baileys';

import { recoverAppState, RecoverySocket } from '../src/utils/app-state-recovery';

const field = (number: number, value: Buffer | number): Buffer => {
  const varint = (n: number) => {
    const out: number[] = [];
    for (; n >= 0x80; n = Math.floor(n / 128)) out.push(n % 128 | 0x80);
    return Buffer.from([...out, n]);
  };
  return typeof value === 'number'
    ? Buffer.concat([varint(number * 8), varint(value)])
    : Buffer.concat([varint(number * 8 + 2), varint(value.length), value]);
};

const keyId = Buffer.from([0, 0, 0, 0, 0, 1]);
const keyData = Buffer.alloc(32, 7);
const index = ['label_jid', '1', '123@lid'];
const write = {
  type: 'regular' as const,
  index,
  syncAction: { labelAssociationAction: { labeled: true } },
  apiVersion: 3,
  operation: proto.SyncdMutation.SyncdOperation.SET,
};
const getKey = async () => ({ keyData });

const fakeSocket = (answer: (requestId: string) => proto.Message.IPeerDataOperationRequestResponseMessage) => {
  const saved: Record<string, any> = {};
  const ev = new EventEmitter();
  const socket = {
    ev,
    authState: {
      keys: {
        get: async (_type: string, ids: string[]) => ({ [ids[0]]: { keyData } }),
        set: async (data: any) => void Object.assign(saved, data['app-state-sync-version']),
      },
    },
    sendPeerDataOperationMessage: async () => {
      setImmediate(() =>
        ev.emit('messages.upsert', {
          messages: [
            {
              key: { fromMe: true },
              message: { protocolMessage: { peerDataOperationRequestResponseMessage: answer('req') } },
            },
          ],
        }),
      );
      return 'req';
    },
  };
  return { saved, socket: socket as unknown as RecoverySocket, ev };
};

test("the phone's copy becomes the state Baileys would have synced, so a label write can be encoded on it", async () => {
  // the state after one label write, as Baileys itself computes it
  const empty = { version: 0, hash: Buffer.alloc(128), indexValueMap: {} };
  const synced = (await encodeSyncdPatch(write, keyId.toString('base64'), empty, getKey as any)).state;
  const [[, { valueMac }]] = Object.entries(synced.indexValueMap);
  const action = Buffer.from(proto.SyncActionData.encode({ index: Buffer.from(JSON.stringify(index)) }).finish());
  const copy = Buffer.concat([
    field(1, field(1, 300)),
    field(2, Buffer.from('regular')),
    field(3, Buffer.concat([field(1, action), field(2, keyId), field(3, Buffer.from(valueMac))])),
    field(4, synced.hash),
  ]);
  const { socket, saved, ev } = fakeSocket((stanzaId) => ({
    stanzaId,
    peerDataOperationResult: [
      { syncdSnapshotFatalRecoveryResponse: { collectionSnapshot: gzipSync(copy), isCompressed: true } },
    ],
  }));

  await recoverAppState(socket, 'regular');

  assert.equal(saved.regular.version, 300);
  assert.deepEqual(saved.regular.hash, synced.hash);
  assert.deepEqual(Object.keys(saved.regular.indexValueMap), Object.keys(synced.indexValueMap));
  assert.deepEqual(Object.values<any>(saved.regular.indexValueMap)[0].valueMac, Buffer.from(valueMac));
  assert.equal(ev.listenerCount('messages.upsert'), 0);
});

test('a phone that answers without a copy, or not at all, is an error and stores nothing', async () => {
  const refused = fakeSocket((stanzaId) => ({ stanzaId, peerDataOperationResult: [{}] }));
  await assert.rejects(recoverAppState(refused.socket, 'regular'), /without a copy/);
  const silent = fakeSocket(() => ({ stanzaId: 'another request' }));
  await assert.rejects(recoverAppState(silent.socket, 'regular', 50), /did not answer/);
  assert.deepEqual([refused.saved, silent.saved], [{}, {}]);
});
