# @haverstack/keys

Key custody for [Haverstack](../../README.md): write a key down as words and rebuild it from them, and keep a device's own key in a store you can replace.

`@haverstack/core` stores no private key. It takes a `{ did, sign }` credential and leaves the key behind it to the app. This package is one replaceable answer to where that key goes; nothing in core requires it.

| Key                                 | Where it goes                                                                     |
| ----------------------------------- | --------------------------------------------------------------------------------- |
| The identity key, the successor key | On paper, as [phrases](#writing-a-key-down). **Never in a store.**                |
| A device key                        | In a [key store](#storing-a-device-key) on that device. It is never written down. |

Every phrase it writes is [SLIP-39](https://github.com/satoshilabs/slips/blob/master/slip-0039.md) with an empty passphrase, so the words work in any SLIP-39 tool without this package. [Recovery material](../../docs/spec/recovery.md) specifies which key each phrase set holds.

> **Status:** Early development. APIs are unstable.

## Installation

```sh
npm install @haverstack/keys
```

| Entry point              | Holds                                                       | Runs in                                                                                                            |
| ------------------------ | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `@haverstack/keys`       | Phrases, seeds and keypairs                                 | Node. The SLIP-39 library uses Node's `crypto` and `Buffer`, so a browser app needs a bundler that polyfills both. |
| `@haverstack/keys/store` | `KeyStore`, `credentialFromStore()` and the browser default | Anywhere, with no polyfill. `IndexedDBKeyStore` needs IndexedDB, and a browser that has Ed25519 in Web Crypto.     |
| `@haverstack/keys/node`  | The Node default                                            | Node                                                                                                               |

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

## Storing a device key

A device key is an ordinary `did:key` that belongs to one device or one app install. It is not the person's identity: the identity [delegates](../ucan/README.md#issuing) to it, and the device authenticates as itself, acting for the identity. If the device is lost, revoke that delegation and delegate to a new key. Nothing needs the old one back.

```ts
import { IndexedDBKeyStore, credentialFromStore } from '@haverstack/keys/store';

const store = new IndexedDBKeyStore();
if (!(await store.get('device'))) await store.create('device'); // first run

const credential = await credentialFromStore(store, 'device'); // { did, sign }
```

`credential` is what `APIAdapter` and `@haverstack/ucan` take. The private key stays in the store. To act for the identity, add the chain it signed: `{ ...credential, delegationChain }`.

`credentialFromStore()` throws `KeyStoreError` with the code `no-key` when the store holds no key of that name. It doesn't create one, because a new key is a new DID that nothing has been delegated to.

**`create()` replaces any key already under the name**, so check with `get()` first, as above. Two tabs doing that at the same moment can both create a key, and the later one wins; hold a [Web Lock](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API) around it if your app opens in several tabs at once.

**Don't put the identity key or the successor key in a store.** A store is as safe as the device it is on, and it is lost with that device. Those two keys have to outlive every device, so they are [written down](#writing-a-key-down). No store has a method that takes an existing key. An app that signs as the identity itself, with no device key, keeps its working copy by the [Key custody](../../README.md#key-custody) recipes instead, and the key is still written down.

### The defaults

**In a browser, `IndexedDBKeyStore`** keeps a non-extractable `CryptoKey` in IndexedDB. Web Crypto refuses to export it, to your code, to an injected script or to the devtools console. A script running on your page can still _sign_ with it while it runs there.

- `new IndexedDBKeyStore({ database })` names the database, `haverstack-keys` by default. Use one that holds nothing else.
- The key belongs to the page's origin, and clearing the site's data deletes it. A browser short of space may also evict it, unless the app asks it not to with `navigator.storage.persist()`.

**In Node, `FileKeyStore`** keeps each key in a JWK file, at a path you choose:

```ts
import { FileKeyStore } from '@haverstack/keys/node';

const store = new FileKeyStore({ path: (name) => `/var/lib/my-app/keys/${name}.jwk.json` });
```

- The file has mode `0600` however it came to be there: `create()` writes a new file and renames it into place, so a wider mode on an existing file doesn't survive. Windows ignores the mode.
- **The key in it is not encrypted.** Any process running as the same user can read it, and so can whoever holds a backup of the disk. This is the floor the [Key custody](../../README.md#key-custody) recipes describe; a desktop app should plug in the OS keychain instead.
- It is the JWK `exportDidPrivateKeyJwk()` returns, and any file holding one works. A file holding anything else throws `KeyStoreError` with the code `invalid-key`.
- `path` receives the name as you gave it. Don't build a name from untrusted input.

### Writing your own store

Everything else takes a `KeyStore`, so to replace a default you pass a different object. Implement three methods:

| Method         | Resolves to                        | Must                                                                                               |
| -------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------- |
| `create(name)` | `{ did, sign }`                    | Generate an Ed25519 key, replace any key under `name`, and resolve once it would survive a restart |
| `get(name)`    | `{ did, sign }`, or `null` if none | Give the same `did` every time, for as long as the key is there                                    |
| `delete(name)` | nothing                            | Remove the key, and do nothing if there is none. A `sign` already handed out may keep working      |

`did` is the key's `did:key`, which `didFromPublicKey()` from `@haverstack/core/did` derives. `sign(payload)` resolves to the raw 64-byte Ed25519 signature over exactly the bytes it is given. It may take as long as it needs, so it can prompt. If the user declines, or the store is locked, reject with an error of your own; the caller sees it unchanged. Don't resolve `get()` to `null` for that, since an app takes `null` to mean it should create a key.

**An OS keychain** stores text, so keep the JWK as the secret and the DID beside it. `keychain` stands for whichever binding your platform has:

```ts
import {
  exportDidPrivateKeyJwk,
  generateDidKeypair,
  importDidPrivateKeyJwk,
  signWithDid,
} from '@haverstack/core/did';
import type { KeyStore } from '@haverstack/keys/store';

const keychainStore: KeyStore = {
  async create(name) {
    const { did, privateKey } = await generateDidKeypair();
    const jwk = await exportDidPrivateKeyJwk(privateKey);
    await keychain.set(name, JSON.stringify({ did, jwk }));
    return { did, sign: (payload) => signWithDid(privateKey, payload) };
  },
  async get(name) {
    const secret = await keychain.get(name);
    if (secret === null) return null;
    const { did, jwk } = JSON.parse(secret);
    const privateKey = await importDidPrivateKeyJwk(jwk);
    return { did, sign: (payload) => signWithDid(privateKey, payload) };
  },
  async delete(name) {
    await keychain.delete(name);
  },
};
```

To ask the user on every signature, read the secret inside `sign` instead, and keep the DID somewhere that needs no prompt.

**A passkey** can't be the key itself. A WebAuthn signature covers the authenticator's own data and a hash of the challenge, never the bytes `sign` is given, so it doesn't verify as one. Use the passkey to _unlock_ an Ed25519 key, with the [PRF extension](https://www.w3.org/TR/webauthn-3/#prf-extension), which gives the same 32 secret bytes for the same passkey and salt:

- `create` registers a passkey with PRF enabled and gets the PRF output. Some authenticators report only that PRF is enabled when they register a passkey, so if the output is missing, ask for it with a `navigator.credentials.get()` for the new passkey, which prompts a second time. `create` then derives an AES-GCM key from the output with HKDF, generates an Ed25519 keypair, and stores the private key encrypted under that AES key, beside the credential ID, the salt and the DID.
- `get` reads the record and returns its DID without prompting.
- `sign` asks for the passkey, decrypts the private key, signs and drops it.
- `delete` removes the record. The passkey itself stays in the user's password manager until they remove it there.

Not every authenticator supports PRF, so check in `create` that registration reports it enabled, and reject if it doesn't.

## The SLIP-39 implementation

SLIP-39 is marked **Final** in [the slips repository](https://github.com/satoshilabs/slips/blob/master/slip-0039.md). This package doesn't implement it; it uses [`shamir-mnemonic-ts`](https://github.com/seedcaseio/shamir-mnemonic-ts), a TypeScript port of SatoshiLabs' own Python reference implementation:

- **It passes all 45 official test vectors**, which this package's tests run on every change.
- **It is maintained**, with releases through late 2026. [`slip39`](https://www.npmjs.com/package/slip39) also passes every vector but was last released in June 2024 and reports errors only as text. [`slip39-ts`](https://www.npmjs.com/package/slip39-ts) was last released in October 2024 and its source repository is no longer public.
- **It has no dependencies**, and reports each refusal as a stable code, which `RecoveryError` is built from.

It is young, has one npm maintainer and has had no published audit that we know of. So its version is pinned exactly, and an upgrade is a deliberate change that should be read before it is taken. The vectors cover rebuilding only, so its splitting code (randomness, digest, interpolation) was read against the spec for the pinned version. That reading was not a cryptographer's, and a review by one would be worth having. One file, `src/slip39.ts`, names it.

`tests/slip39-vectors.json` is `vectors.json` from [python-shamir-mnemonic](https://github.com/trezor/python-shamir-mnemonic) (MIT, SatoshiLabs), where the SLIP-39 spec keeps its vectors.
