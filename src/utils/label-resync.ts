import type { SignalKeyStore } from 'baileys';

const NOT_SYNCHRONIZED = 'app-state collection is not synchronized';

/**
 * Runs a label write and, if WhatsApp refuses the stored version of the collection that holds labels, forgets that
 * version and runs it once more, so that Baileys downloads the collection again from a snapshot.
 *
 * The stored version can stop existing on WhatsApp's side (`item-not-found`), for example when the signal keys of an
 * earlier pairing outlive it. Baileys 7.3.1 keeps asking for that version, so every write would fail for good.
 */
export async function withLabelResync(keys: SignalKeyStore, write: () => Promise<void>): Promise<void> {
  try {
    await write();
  } catch (error) {
    if ((error as Error)?.message !== NOT_SYNCHRONIZED) {
      throw error;
    }
    await keys.set({ 'app-state-sync-version': { regular: null } });
    await write();
  }
}
