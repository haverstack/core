/**
 * The browser default: a non-extractable key in IndexedDB
 * -------------------------------------------------------
 * IndexedDB holds a CryptoKey as it is, so the key is never exported and no
 * script on the page, this one included, can read its bytes. A script can
 * still sign with it while it runs on the page.
 */

import type { DeepReadonly } from '@haverstack/core';
import { didFromPublicKey } from '@haverstack/core/did';
import type { DidKeypair } from '@haverstack/core/did';
import { didCredentialFromKeypair } from '@haverstack/core/wire';
import { KeyStoreError } from './errors.js';
import type { KeyStore, StoredKey } from './key-store.js';

const OBJECT_STORE = 'keys';

export type IndexedDBKeyStoreOptions = {
  /** The IndexedDB database, which should hold nothing else. Defaults to `haverstack-keys`. */
  database?: string;
};

export class IndexedDBKeyStore implements KeyStore {
  private readonly database: string;

  constructor(options: DeepReadonly<IndexedDBKeyStoreOptions> = {}) {
    this.database = options.database ?? 'haverstack-keys';
  }

  async create(name: string): Promise<StoredKey> {
    // Not generateDidKeypair(), whose keys are extractable.
    const { publicKey, privateKey } = (await crypto.subtle.generateKey('Ed25519', false, [
      'sign',
      'verify',
    ])) as CryptoKeyPair;
    const keypair: DidKeypair = { did: await didFromPublicKey(publicKey), publicKey, privateKey };
    try {
      await this.run('readwrite', (keys) => keys.add(keypair, name));
    } catch (err) {
      if ((err as DOMException | null)?.name !== 'ConstraintError') throw err;
      throw new KeyStoreError('key-exists', `The key store already holds "${name}".`);
    }
    return didCredentialFromKeypair(keypair);
  }

  async get(name: string): Promise<StoredKey | null> {
    const keypair: DidKeypair | undefined = await this.run('readonly', (keys) => keys.get(name));
    return keypair ? didCredentialFromKeypair(keypair) : null;
  }

  async delete(name: string): Promise<void> {
    await this.run('readwrite', (keys) => keys.delete(name));
  }

  /** One request in a transaction of its own, resolved when the transaction completes. */
  private async run<T>(
    mode: IDBTransactionMode,
    request: (keys: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const db = await this.open();
    try {
      return await new Promise<T>((resolve, reject) => {
        // Browsers default to relaxed durability, which can lose a completed
        // write to a power cut. A lost key can't be made again.
        const transaction = db.transaction(OBJECT_STORE, mode, { durability: 'strict' });
        const pending = request(transaction.objectStore(OBJECT_STORE));
        transaction.oncomplete = () => resolve(pending.result);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      db.close();
    }
  }

  private open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.database, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(OBJECT_STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
}
