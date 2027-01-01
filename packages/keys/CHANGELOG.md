# @haverstack/keys

## 0.2.0

### Minor Changes

- [#555](https://github.com/haverstack/core/pull/555) [`174c364`](https://github.com/haverstack/core/commit/174c36412decd6ee67f09994ddfad4b3b155b93e) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - `KeyStore.create()` never replaces a key. When anything is already stored under the name, it rejects with `KeyStoreError`, code `key-exists`, and so do `createIdentity()` and `delegateDevice()` for a taken `deviceName`.
  - To replace a key, call `delete()` before `create()`, `createIdentity()` or `delegateDevice()`.
  - A custom `KeyStore` must refuse a taken name the same way, in one atomic step where its backend can.
  - `FileKeyStore` creates the key's file in place, so a crash in the middle of `create()` can leave an incomplete file. `delete()` it before creating the key again.

### Patch Changes

- [#550](https://github.com/haverstack/core/pull/550) [`3e8b8fd`](https://github.com/haverstack/core/commit/3e8b8fdaee452c389acbf7aa6a6e78e5ad7d5397) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - Correct the README: a succession moves ownership of a stack to the new identity when the old one owned it. Clients and apps configured with the old owner's DID must be updated to the new one.

## 0.1.1

### Patch Changes

- [#546](https://github.com/haverstack/core/pull/546) [`09ed994`](https://github.com/haverstack/core/commit/09ed994a3671cf442506d4ad19236c0ad147913b) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - README links to the spec and to other packages are absolute URLs, so they work on npm.

- [#549](https://github.com/haverstack/core/pull/549) [`a55f1e3`](https://github.com/haverstack/core/commit/a55f1e372cf01250505a6b6472439c64c4d0258d) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - The README now appears on npm for every package, and a release is refused if any package lacks one.

## 0.1.0

### Minor Changes

- [#536](https://github.com/haverstack/core/pull/536) [`c158caa`](https://github.com/haverstack/core/commit/c158caa2bdbfa685a90697c2c99ea088c2117a14) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - Create an identity whose key stays offline, and recover it by succession. `createIdentity({ store, deviceName, shares? })` generates an identity and a successor key, signs the commitment to the successor, and delegates to a new device key in the store. It returns both written-down keys as SLIP-39 phrases and stores neither. `delegateDevice({ identityPhrases, store, deviceName, expectedDid? })` adds a device later. `recoverIdentity({ phrases, commitment, newDid, exp? })` rebuilds the successor key and returns the `[commitment, succession]` chain the new identity presents to `succeed()`. The device delegation names no record families, so a session's chain needs a further link, signed by the device, that does. A recovered identity can't commit to another successor. The package now depends on `@haverstack/ucan`.

- [#534](https://github.com/haverstack/core/pull/534) [`afafd0b`](https://github.com/haverstack/core/commit/afafd0b5bae5e44189d8f1a745ef07ee5e672805) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - Keep a device's own key in a store you can replace. The new `KeyStore` interface creates, gets and deletes a named Ed25519 key, handing back `{ did, sign }` and never the key, and `credentialFromStore(store, name)` returns the credential `APIAdapter` and `@haverstack/ucan` take. Both are exported from the new `@haverstack/keys/store`, which a browser can import without polyfills, along with `IndexedDBKeyStore`, the browser default, which keeps a non-extractable key in IndexedDB. The new `@haverstack/keys/node` exports `FileKeyStore`, the Node default, which keeps each key in an unencrypted JWK file with mode `0600`. A failure is a `KeyStoreError` with the code `no-key` or `invalid-key`. Identity and successor keys are written down as phrases and never go in a store.

- [#533](https://github.com/haverstack/core/pull/533) [`8c874e1`](https://github.com/haverstack/core/commit/8c874e16f1a73bfbcd8e3e91d2daf289d33a1b81) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - New package: write a key down as words and rebuild it. `toRecoveryPhrases(seed, { threshold, shares })` writes a 32-byte Ed25519 seed as SLIP-39 phrases with an empty passphrase, 1-of-1 for a recovery kit or an offline identity key and k-of-n for social-recovery shares. `fromRecoveryPhrases(phrases, { expectedDid })` rebuilds it, and throws `RecoveryError` with a `code` for too few or too many shares, shares from different splits, a corrupted phrase, or a key whose did:key is not the expected one. `keypairFromSeed()`, `seedFromPrivateKey()` and `didFromSeed()` convert between a seed and the keypair forms `@haverstack/core/did` uses. It runs in Node; a browser app needs a bundler that polyfills Node's `crypto` and `Buffer`.

### Patch Changes

- [#538](https://github.com/haverstack/core/pull/538) [`7da5404`](https://github.com/haverstack/core/commit/7da5404d550a698625132ade681432091ecc03c8) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - README: split a group's sealing key into shares with `toRecoveryPhrases()`, and check a rebuilt one by its key id.
- Updated dependencies [[`8c874e1`](https://github.com/haverstack/core/commit/8c874e16f1a73bfbcd8e3e91d2daf289d33a1b81), [`a6b9e2d`](https://github.com/haverstack/core/commit/a6b9e2dcca8a497db459d3b0356d791faf2b6a87), [`9a33fc9`](https://github.com/haverstack/core/commit/9a33fc97564ea426f5a9727a7b88c106640c6e24), [`0e9ab13`](https://github.com/haverstack/core/commit/0e9ab1303540f06e156bc04740a46cc11b198f05), [`08f0b8a`](https://github.com/haverstack/core/commit/08f0b8acadd40e1da11b7f3d57caa26406feb97c), [`05c9975`](https://github.com/haverstack/core/commit/05c99758ff7a86df60b8fc6010b0297f8c31d654), [`93359fb`](https://github.com/haverstack/core/commit/93359fb131afabed3a793ac18a6789849c40735a), [`2d6f6c4`](https://github.com/haverstack/core/commit/2d6f6c4711cdb904d4b8f9cdb342fb86e9ae84fa), [`0212878`](https://github.com/haverstack/core/commit/02128783e39bc16e311dfc96f582e114591428c9), [`7da5404`](https://github.com/haverstack/core/commit/7da5404d550a698625132ade681432091ecc03c8), [`c190558`](https://github.com/haverstack/core/commit/c190558980d96f312dd55d45098c715d49add89b), [`b086b67`](https://github.com/haverstack/core/commit/b086b67ac31099534e2d4bd3b7b1c179efcaffec), [`14b97a8`](https://github.com/haverstack/core/commit/14b97a832a6854e1238de3de94ec20498f15a6db), [`bd28628`](https://github.com/haverstack/core/commit/bd286286edffa0816a374ad2ebf751c9821fa49a), [`9bc052b`](https://github.com/haverstack/core/commit/9bc052b94c26d2eae2b9510fbd9d71f76c7f8d72), [`0212878`](https://github.com/haverstack/core/commit/02128783e39bc16e311dfc96f582e114591428c9), [`bd28628`](https://github.com/haverstack/core/commit/bd286286edffa0816a374ad2ebf751c9821fa49a), [`a6b9e2d`](https://github.com/haverstack/core/commit/a6b9e2dcca8a497db459d3b0356d791faf2b6a87)]:
  - @haverstack/core@0.50.0
  - @haverstack/ucan@0.3.0
