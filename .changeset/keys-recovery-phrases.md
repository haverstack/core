---
'@haverstack/keys': minor
---

New package: write a key down as words and rebuild it. `toRecoveryPhrases(seed, { threshold, shares })` writes a 32-byte Ed25519 seed as SLIP-39 phrases with an empty passphrase, 1-of-1 for a recovery kit or an offline identity key and k-of-n for social-recovery shares. `fromRecoveryPhrases(phrases, { expectedDid })` rebuilds it, and throws `RecoveryError` with a `code` for too few or too many shares, shares from different splits, a corrupted phrase, or a key whose did:key is not the expected one. `keypairFromSeed()`, `seedFromPrivateKey()` and `didFromSeed()` convert between a seed and the keypair forms `@haverstack/core/did` uses. It runs in Node; a browser app needs a bundler that polyfills Node's `crypto` and `Buffer`.
