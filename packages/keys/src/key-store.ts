/**
 * The key-store seam
 * -------------------------------------------------------
 * A store creates a key and signs with it, and never hands the key over.
 * Everything else takes a KeyStore, so replacing one is passing another.
 */

import type { DidCredential } from '@haverstack/core/wire';
import { KeyStoreError } from './errors.js';

/** What a store gives out for a key: its DID and a signer, never the key. */
export type StoredKey = Pick<DidCredential, 'did' | 'sign'>;

/**
 * Holds Ed25519 device keys by name. A name is the app's own label, and means
 * nothing outside the store. What a store backed by a passkey or an OS
 * keychain does in each method: README.md § Writing your own store.
 */
export interface KeyStore {
  /**
   * Generate a key and keep it under `name`. Resolves once the key would
   * survive a restart. A store must refuse a taken name with `KeyStoreError`
   * (`key-exists`), in one atomic step where its backend can; where it can't,
   * the store checks first and accepts the gap. To replace a key, `delete()` it.
   */
  create(name: string): Promise<StoredKey>;
  /**
   * The key under `name`, or null when there is none. `did` is the key's
   * did:key, and `sign` resolves to a raw 64-byte Ed25519 signature over
   * exactly the bytes it was given. Either may prompt the user.
   */
  get(name: string): Promise<StoredKey | null>;
  /**
   * Remove the key under `name`; does nothing when there is none. A StoredKey
   * already handed out may go on signing.
   */
  delete(name: string): Promise<void>;
}

/**
 * The credential `APIAdapter` and `@haverstack/ucan` take, signing with the
 * key `store` holds under `name`. Throws `KeyStoreError` (`no-key`) when it
 * holds none, rather than creating one: a new key is a new DID, which nothing
 * has been delegated to.
 */
export const credentialFromStore = async (
  store: KeyStore,
  name: string,
): Promise<DidCredential> => {
  const key = await store.get(name);
  if (!key) throw new KeyStoreError('no-key', `The key store holds no key named "${name}".`);
  return { did: key.did, sign: (payload) => key.sign(payload) };
};
