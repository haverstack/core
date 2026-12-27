---
'@haverstack/keys': minor
---

Keep a device's own key in a store you can replace. The new `KeyStore` interface creates, gets and deletes a named Ed25519 key, handing back `{ did, sign }` and never the key, and `credentialFromStore(store, name)` returns the credential `APIAdapter` and `@haverstack/ucan` take. Both are exported from the new `@haverstack/keys/store`, which a browser can import without polyfills, along with `IndexedDBKeyStore`, the browser default, which keeps a non-extractable key in IndexedDB. The new `@haverstack/keys/node` exports `FileKeyStore`, the Node default, which keeps each key in an unencrypted JWK file with mode `0600`. A failure is a `KeyStoreError` with the code `no-key` or `invalid-key`. Identity and successor keys are written down as phrases and never go in a store.
