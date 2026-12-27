/**
 * @haverstack/keys/store
 * -------------------------------------------------------
 * Where a device key lives, as an interface an app can replace, and the
 * default for browsers. An entry point of its own so a browser can import it
 * without the Node polyfills the SLIP-39 library needs; the Node default is
 * @haverstack/keys/node.
 *
 * Only device keys go in a store. The identity key and the successor key are
 * written down (docs/spec/recovery.md § Keys a device holds).
 */

export { credentialFromStore } from './key-store.js';
export type { KeyStore, StoredKey } from './key-store.js';
export { IndexedDBKeyStore } from './indexeddb.js';
export type { IndexedDBKeyStoreOptions } from './indexeddb.js';
export { KeyStoreError } from './errors.js';
export type { KeyStoreErrorCode } from './errors.js';
