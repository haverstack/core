# @haverstack/keys

Key custody for [Haverstack](../../README.md): write a key down as words, and rebuild it from them.

`@haverstack/core` stores no private key. It takes a `{ did, sign }` credential and leaves the key behind it to the app. This package is one replaceable answer to backing that key up; nothing in core requires it.

Everything it writes is [SLIP-39](https://github.com/satoshilabs/slips/blob/master/slip-0039.md) with an empty passphrase, so the words work in any SLIP-39 tool without this package. [Recovery material](../../docs/spec/recovery.md) specifies which key each phrase set holds.

> **Status:** Early development. APIs are unstable.

## Installation

```sh
npm install @haverstack/keys
```

It runs in Node. The SLIP-39 library uses Node's `crypto` and `Buffer`, so a browser app needs a bundler that polyfills both.

## Writing a key down

```ts
import { generateDidKeypair } from '@haverstack/core/did';
import { seedFromPrivateKey, toRecoveryPhrases } from '@haverstack/keys';

const successor = await generateDidKeypair();
const seed = await seedFromPrivateKey(successor.privateKey);

// The recovery kit: one phrase, holding the whole key.
const [kit] = toRecoveryPhrases(seed, { threshold: 1, shares: 1 });

// Social-recovery shares: any 3 of these 5 rebuild it.
const shares = toRecoveryPhrases(seed, { threshold: 3, shares: 5 });
```

Write `successor.did` beside the words. It isn't secret, and it is how a rebuilt key is recognized.

**The words alone don't make `successor` a successor.** The identity must also sign a commitment naming it, with `issueSuccessorCommitment()` from [`@haverstack/ucan`](../ucan/README.md), while it still has its key. Record it as the `successor` on the identity's card in each stack, since a stack acts only on [the commitment it recorded](../../docs/spec/identity.md#recording-it-on-a-card). Keep a copy with the kit and with each share too: it isn't secret, and a succession can't be proven without it.

**Neither the kit nor the shares restore the identity.** The successor key can only name a new DID, which is [a different identity](../../docs/spec/identity.md#deferred-key-rotation). A stack records who follows whom with [`succeed()`](../../docs/spec/identity.md#succession), which gives the new DID a card but moves no grant or roster entry to it. To get the same identity back, write its own key down too, as a separate 1-of-1 phrase kept offline.

Each call is a new split, and phrases from two splits never combine, so replacing one lost share means handing out a new set. The old set still rebuilds the key for whoever holds enough of it. SLIP-39 allows up to 16 shares, and a threshold of 1 only with one share.

## Rebuilding it

```ts
import { didCredentialFromKeypair } from '@haverstack/core/wire';
import { fromRecoveryPhrases, keypairFromSeed } from '@haverstack/keys';

const seed = await fromRecoveryPhrases(phrases, { expectedDid });
const credential = didCredentialFromKeypair(await keypairFromSeed(seed)); // { did, sign }
```

Give exactly as many phrases as the threshold, in any order. Pass `expectedDid` whenever you know it: SLIP-39 can't tell that a passphrase was used, or which key a set holds.

A refusal throws `RecoveryError` with a `code`:

| Code              | Why                                                                 |
| ----------------- | ------------------------------------------------------------------- |
| `invalid-phrase`  | An unknown word, a wrong length or a failed checksum                |
| `too-few-shares`  | Fewer phrases than the threshold; one given twice counts once       |
| `too-many-shares` | More phrases than the threshold; SLIP-39 combines exactly that many |
| `mixed-shares`    | The phrases come from different splits                              |
| `wrong-key`       | The rebuilt key's DID is not `expectedDid`                          |
| `invalid-seed`    | Not a 32-byte Ed25519 seed, or a key that has none                  |
| `invalid-split`   | A threshold and share count SLIP-39 doesn't allow                   |

Shares rebuild a key and nothing more. The people holding them sign nothing.

## Seeds and keypairs

A seed is the 32-byte Ed25519 private key.

- `keypairFromSeed(seed)` returns the `{ did, publicKey, privateKey }` that `generateDidKeypair()` does. Core's `exportDidPrivateKeyJwk()` takes the private key from there.
- `seedFromPrivateKey(privateKey)` takes a private key from `generateDidKeypair()` or `importDidPrivateKeyJwk()`. The key must be extractable, as those are.
- `didFromSeed(seed)` returns the seed's `did:key`.

## The SLIP-39 implementation

SLIP-39 is marked **Final** in [the slips repository](https://github.com/satoshilabs/slips/blob/master/slip-0039.md). This package doesn't implement it; it uses [`shamir-mnemonic-ts`](https://github.com/seedcaseio/shamir-mnemonic-ts), a TypeScript port of SatoshiLabs' own Python reference implementation:

- **It passes all 45 official test vectors**, which this package's tests run on every change.
- **It is maintained**, with releases through late 2026. [`slip39`](https://www.npmjs.com/package/slip39) also passes every vector but was last released in June 2024 and reports errors only as text. [`slip39-ts`](https://www.npmjs.com/package/slip39-ts) was last released in October 2024 and its source repository is no longer public.
- **It has no dependencies**, and reports each refusal as a stable code, which `RecoveryError` is built from.

It is young, has one npm maintainer and has had no published audit that we know of. So its version is pinned exactly, and an upgrade is a deliberate change that should be read before it is taken. The vectors cover rebuilding only, so its splitting code (randomness, digest, interpolation) was read against the spec for the pinned version. That reading was not a cryptographer's, and a review by one would be worth having. One file, `src/slip39.ts`, names it.

`tests/slip39-vectors.json` is `vectors.json` from [python-shamir-mnemonic](https://github.com/trezor/python-shamir-mnemonic) (MIT, SatoshiLabs), where the SLIP-39 spec keeps its vectors.
