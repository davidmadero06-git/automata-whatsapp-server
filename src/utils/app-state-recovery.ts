import type { BaileysEventEmitter, SignalKeyStore, WAMessage } from 'baileys';
import { proto } from 'baileys';
import { createHmac, hkdfSync } from 'crypto';
import { gunzipSync } from 'zlib';

export interface RecoverySocket {
  ev: Pick<BaileysEventEmitter, 'on' | 'off'>;
  authState: { keys: SignalKeyStore };
  sendPeerDataOperationMessage: (request: proto.Message.IPeerDataOperationRequestMessage) => Promise<string>;
}

// The protobuf fields of one message, by field number: numbers for varints, bytes for everything length-delimited.
function fields(bytes: Uint8Array): Map<number, (number | Buffer)[]> {
  const buffer = Buffer.from(bytes);
  const found = new Map<number, (number | Buffer)[]>();
  let at = 0;
  const varint = () => {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      if (at >= buffer.length) throw new Error('Truncated app-state recovery data');
      const byte = buffer[at++];
      value += (byte & 0x7f) * scale;
      if (byte < 0x80) return value;
    }
  };
  while (at < buffer.length) {
    const tag = varint();
    const wireType = tag & 7;
    if (wireType !== 0 && wireType !== 2) throw new Error('Unexpected app-state recovery data');
    let value: number | Buffer = varint();
    if (wireType === 2) {
      if (at + value > buffer.length) throw new Error('Truncated app-state recovery data');
      value = buffer.subarray(at, (at += value));
    }
    found.set(tag >>> 3, [...(found.get(tag >>> 3) ?? []), value]);
  }
  return found;
}

/**
 * Stores the collection state from the phone's unencrypted copy (`SyncdSnapshotRecovery`, as in whatsmeow):
 * 1 version, 2 collectionName, 3 mutationRecords (1 SyncActionData, 2 keyID, 3 value MAC), 4 collectionLthash.
 */
async function storeRecovery(keys: SignalKeyStore, collection: string, data: Uint8Array): Promise<void> {
  const recovery = fields(data);
  const bytes = (message: Map<number, (number | Buffer)[]>, field: number) => message.get(field)?.[0] as Buffer;
  const version = fields(bytes(recovery, 1) ?? Buffer.alloc(0)).get(1)?.[0] as number;
  const hash = bytes(recovery, 4);
  if (bytes(recovery, 2)?.toString() !== collection || !version || hash?.length !== 128) {
    throw new Error('The phone sent an unusable copy of the app-state collection');
  }

  const indexKeys = new Map<string, Buffer>();
  const indexValueMap: Record<string, { valueMac: Buffer }> = {};
  for (const item of recovery.get(3) ?? []) {
    const record = fields(item as Buffer);
    const keyId = bytes(record, 2).toString('base64');
    let indexKey = indexKeys.get(keyId);
    if (!indexKey) {
      const { [keyId]: key } = await keys.get('app-state-sync-key', [keyId]);
      if (!key?.keyData) throw new Error(`The app-state sync key ${keyId} is missing`);
      indexKey = Buffer.from(hkdfSync('sha256', key.keyData, Buffer.alloc(0), 'WhatsApp Mutation Keys', 32));
      indexKeys.set(keyId, indexKey);
    }
    const { index } = proto.SyncActionData.decode(bytes(record, 1));
    const indexMac = createHmac('sha256', indexKey).update(index).digest('base64');
    indexValueMap[indexMac] = { valueMac: Buffer.from(bytes(record, 3)) };
  }

  await keys.set({ 'app-state-sync-version': { [collection]: { version, hash: Buffer.from(hash), indexValueMap } } });
}

/**
 * Asks our own phone for an unencrypted copy of an app-state collection that WhatsApp's server copy can no longer be
 * decrypted from, and stores it as the synced state. This is WhatsApp's own recovery, which Baileys lacks.
 */
export async function recoverAppState(socket: RecoverySocket, collection: string, timeoutMs = 45_000): Promise<void> {
  let requestId: string | undefined;
  const early: proto.Message.IPeerDataOperationRequestResponseMessage[] = [];
  let received: (data: Buffer) => void;
  let failed: (error: Error) => void;
  const answer = new Promise<Buffer>((resolve, reject) => {
    received = resolve;
    failed = reject;
  });

  const handle = (response: proto.Message.IPeerDataOperationRequestResponseMessage) => {
    if (response.stanzaId !== requestId) return;
    const result = response.peerDataOperationResult?.[0]?.syncdSnapshotFatalRecoveryResponse;
    if (!result?.collectionSnapshot?.length) {
      return failed(new Error('The phone answered without a copy of the app-state collection'));
    }
    try {
      const data = Buffer.from(result.collectionSnapshot);
      received(result.isCompressed ? gunzipSync(data) : data);
    } catch (error) {
      failed(error as Error);
    }
  };

  const listener = ({ messages }: { messages: WAMessage[] }) => {
    for (const { key, message } of messages) {
      // Only our own account may hand us state.
      const response = key.fromMe && message?.protocolMessage?.peerDataOperationRequestResponseMessage;
      if (!response) continue;
      if (requestId) handle(response);
      else early.push(response);
    }
  };

  socket.ev.on('messages.upsert', listener);
  const timer = setTimeout(
    () => failed(new Error('The phone did not answer: keep WhatsApp open on it and try again')),
    timeoutMs,
  );
  try {
    requestId = await socket.sendPeerDataOperationMessage({
      peerDataOperationRequestType: proto.Message.PeerDataOperationRequestType.COMPANION_SYNCD_SNAPSHOT_FATAL_RECOVERY,
      syncdCollectionFatalRecoveryRequest: { collectionName: collection, timestamp: Math.floor(Date.now() / 1000) },
    });
    early.forEach(handle);
    await storeRecovery(socket.authState.keys, collection, await answer);
  } finally {
    clearTimeout(timer);
    socket.ev.off('messages.upsert', listener);
  }
}
