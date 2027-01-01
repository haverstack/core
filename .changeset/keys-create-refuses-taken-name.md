---
'@haverstack/keys': minor
---

`KeyStore.create()` never replaces a key. When anything is already stored under the name, it rejects with `KeyStoreError`, code `key-exists`, and so do `createIdentity()` and `delegateDevice()` for a taken `deviceName`.

- To replace a key, call `delete()` before `create()`, `createIdentity()` or `delegateDevice()`.
- A custom `KeyStore` must refuse a taken name the same way, in one atomic step where its backend can.
- `FileKeyStore` creates the key's file in place, so a crash in the middle of `create()` can leave an incomplete file. `delete()` it before creating the key again.
