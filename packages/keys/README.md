# @haverstack/keys

Key custody for [Haverstack](https://github.com/haverstack/core/blob/main/README.md): create an identity whose key stays offline, write its keys down as words, keep each device's own key in a store you can replace, and name a new identity if the old one is lost.

`@haverstack/core` stores no private key. It takes a `{ did, sign }` credential and leaves the key behind it to the app. This package is one replaceable answer to where that key goes; nothing in core requires it.

| Key                                 | Where it goes                                                                     |
| ----------------------------------- | --------------------------------------------------------------------------------- |
| The identity key, the successor key | On paper, as [phrases](#writing-a-key-down). **Never in a store.**                |
| A device key                        | In a [key store](#storing-a-device-key) on that device. It is never written down. |

Every phrase it writes is [SLIP-39](https://github.com/satoshilabs/slips/blob/master/slip-0039.md) with an empty passphrase, so the words work in any SLIP-39 tool without this package. [Recovery material](https://github.com/haverstack/core/blob/main/docs/spec/recovery.md) specifies which key each phrase set holds.

> **Status:** Early development. APIs are unstable.

## Installation

```sh
npm install @haverstack/keys
```

| Entry point              | Holds                                                       | Runs in                                                                                                            |
| ------------------------ | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `@haverstack/keys`       | Identities, phrases, seeds and keypairs                     | Node. The SLIP-39 library uses Node's `crypto` and `Buffer`, so a browser app needs a bundler that polyfills both. |
| `@haverstack/keys/store` | `KeyStore`, `credentialFromStore()` and the browser default | Anywhere, with no polyfill. `IndexedDBKeyStore` needs IndexedDB, and a browser that has Ed25519 in Web Crypto.     |
| `@haverstack/keys/node`  | The Node default                                            | Node                                                                                                               |

## The model

**One key offline, one successor key written down, and devices that hold only delegations.**

- **The identity key is you.** Your DID is its public half. It is written on its own sheet and kept offline, and comes out only to add a device or to act as the identity itself.
- **The successor key says who comes after you.** When the identity is created it signs a _commitment_: "this other key may name my replacement". That key is written down too, as your recovery kit or as shares held by people you trust, and signs nothing until you need it.
- **Each device has a key of its own.** The identity signs a _delegation_ to it: "this key may act for me". Lose the device and that delegation is revoked; your identity is untouched.

The commitment, the delegations and the succession are all [UCAN delegations](https://github.com/haverstack/core/blob/main/packages/ucan/README.md), and both written-down keys are SLIP-39 phrases. Nothing here has a format of its own.

| What happened                              | What you do                                                                                                                                     |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| You got a new device                       | [Delegate to it](#adding-a-device) with the identity phrase                                                                                     |
| You lost a device                          | Have each stack's owner [revoke its delegation](https://github.com/haverstack/core/blob/main/docs/spec/access-control.md#revoking-a-delegation) |
| The identity phrase is lost or was exposed | [Recover by succession](#recovering-by-succession) with the kit or the shares                                                                   |
| The kit is lost, or too many shares are    | Nothing replaces it: a card's commitment never changes. Guard the identity phrase                                                               |

### Creating an identity

```ts
import { base64urlEncode } from '@haverstack/core/wire';
import { createIdentity } from '@haverstack/keys';

const { did, commitment, device, identityPhrases, recoveryPhrases } = await createIdentity({
  store, // any KeyStore, see "Storing a device key"
  deviceName: 'device',
  shares: { threshold: 3, shares: 5 }, // optional; one phrase holding the whole key without it
});

const successor = base64urlEncode(commitment.bytes); // for ownerProfile.successor, and for cards
```

Show both phrase sets to be written down, and then drop them. **They are returned once and stored nowhere**: the store receives the device key and neither of the others.

- **`identityPhrases`** is one phrase on its own sheet, kept apart from the kit. Write `did` beside it.
- **`recoveryPhrases`** is the kit, or the shares to hand out. Write `commitment.aud`, the successor's DID, beside each, and keep a copy of `successor` with each: it isn't secret, and recovery can't happen without it.
- **Record `successor` on your card in each stack at once**, by passing it in `ownerProfile` for your own. A stack acts only on [the commitment it recorded](https://github.com/haverstack/core/blob/main/docs/spec/identity.md#recording-it-on-a-card), so one that recorded none can't follow you to a new identity.
- **Keep `device.delegation.bytes` on the device.** It isn't secret either, and the device can't act for you without it. Keep `device.delegation.cid` somewhere else as well: a revocation names it, and a lost device can't tell you what it was.

**A `deviceName` the store already holds is refused** with `KeyStoreError`, code `key-exists`, and the stored key stays as it was. If the app is interrupted after the device key was stored but before the phrases were shown, that identity is lost and its device key is still in the store: call `store.delete(deviceName)` before trying again.

### Acting from a device

`device.delegation` covers every record verb and names no families of Records. A stack [accepts a chain only when it names them](https://github.com/haverstack/core/blob/main/docs/spec/access-control.md#signed-delegations), so the device signs one more link that does, to itself or to an app's key. A new app then needs only the device, and the identity key stays offline:

```ts
import { RECORD_COMMAND, issueDelegation } from '@haverstack/ucan';

const { credential, delegation } = device;
const families = await issueDelegation({
  issuer: credential,
  subject: did,
  audience: credential.did, // or an app's DID
  cmd: RECORD_COMMAND,
  pol: [['==', '.baseId', 'commons/note']],
  exp: Math.floor(Date.now() / 1000) + 30 * 24 * 3600,
});

// What APIAdapter takes as its `credential`:
const session = { ...credential, delegationChain: [delegation.bytes, families.bytes] };
```

**So a device you delegate to can choose any family you can reach.** The delegation never expires, and revoking its CID ends every chain the device extended from it. What a delegation never carries is what the identity does alone, such as granting, revoking and managing groups.

### Adding a device

```ts
import { delegateDevice } from '@haverstack/keys';

const { credential, delegation } = await delegateDevice({
  identityPhrases, // typed in from the sheet
  store,
  deviceName: 'device',
  expectedDid: did,
});
```

It rebuilds the identity key in memory, signs with it and keeps nothing. Pass `expectedDid` whenever you know it: a sheet doesn't say which key it holds, and without it a kit typed in by mistake delegates from the wrong key.

A taken `deviceName` is refused here too. To give a device a new key, use a new name, or delete the old key first with `store.delete(deviceName)`.

### Recovering by succession

```ts
import { base64urlDecode } from '@haverstack/core/wire';
import { recoverIdentity } from '@haverstack/keys';
import { decodeDelegation } from '@haverstack/ucan';

const chain = await recoverIdentity({
  phrases, // the kit, or exactly `threshold` shares
  commitment: await decodeDelegation(base64urlDecode(successor)), // the copy kept with them
  newDid,
  exp, // optional, Unix seconds
});

// Signed in as newDid itself, not through a device:
await stack.succeed(chain.map((link) => link.bytes));
```

`stack` is an `APIAdapter` for a served stack, which posts the chain to [`POST /identity/succeed`](https://github.com/haverstack/core/blob/main/docs/spec/wire-format.md#succession), or a `Stack` opened with `delegationVerifier()`. Present the chain to every stack that recorded the commitment.

**This gives you a new identity, not the old one back.** The old identity key is never rebuilt. Each stack records that the new DID follows the old one, moves the old one's grants and group memberships to it and ends the delegations the old one signed, so delegate to your devices again from the new identity. **Ownership moves too**: if the old DID owned the stack, [the new DID owns it](https://github.com/haverstack/core/blob/main/docs/spec/identity.md#succeeding-the-owner) from then on, and the old one has no owner standing.

**After an owner's succession, update whatever names the owner's DID from outside the stack**: a client that pins a server with `APIAdapter`'s `ownerEntityId` option, or an app that passes a plain-string `ownerEntityId` to a local adapter's `open()`. Until it names the new DID, it fails with `OwnerMismatchError`.

**You can do this once.** A succession to a new `did:key` carries no new successor, and [a stack that recorded one](https://github.com/haverstack/core/blob/main/docs/spec/identity.md#succession-is-one-shot) refuses any commitment from the new identity. If you lose the recovered identity's key as well, nothing can name a third. If you expect to change keys more than once, use a DID method that rotates its keys.

The new identity can come from `createIdentity()`, for its offline phrase and its device delegation. **Don't record its commitment on any card, and discard its `recoveryPhrases`**: a stack refuses the succession if the new DID's card already carries a successor. To sign in as the new identity itself, rebuild its key from its phrase, as in [Rebuilding it](#rebuilding-it).

## Writing a key down

`createIdentity()` does this for both keys. These are the pieces, for an app that arranges them itself:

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

**The words alone don't make `successor` a successor.** The identity must also sign a commitment naming it, with `issueSuccessorCommitment()` from [`@haverstack/ucan`](https://github.com/haverstack/core/blob/main/packages/ucan/README.md), while it still has its key. Record it as the `successor` on the identity's card in each stack, since a stack acts only on [the commitment it recorded](https://github.com/haverstack/core/blob/main/docs/spec/identity.md#recording-it-on-a-card). Keep a copy with the kit and with each share too: it isn't secret, and a succession can't be proven without it.

**Neither the kit nor the shares restore the identity.** The successor key can only name a new DID, which is [a different identity](https://github.com/haverstack/core/blob/main/docs/spec/identity.md#deferred-key-rotation). A stack records who follows whom with [`succeed()`](https://github.com/haverstack/core/blob/main/docs/spec/identity.md#succession), which moves the old one's grants and roster entries to the new DID, along with ownership of the stack if the old one held it, and leaves everything the old one wrote attributed to it. To get the same identity back, write its own key down too, as a separate 1-of-1 phrase kept offline.

Each call is a new split, and phrases from two splits never combine, so replacing one lost share means handing out a new set. The old set still rebuilds the key for whoever holds enough of it. SLIP-39 allows up to 16 shares, and a threshold of 1 only with one share.

### A group's sealing key

The 32 bytes of a [sealing key](https://github.com/haverstack/core/blob/main/docs/spec/sealed.md#the-key) are split and rebuilt by the same two functions. A sealing key has no DID, so compare its key id instead of passing `expectedDid`:

```ts
import { generateSealingKeyBytes, sealingKeyId } from '@haverstack/core/seal';

const bytes = generateSealingKeyBytes();
const keyId = await sealingKeyId(bytes); // write it beside each share
const shares = toRecoveryPhrases(bytes, { threshold: 3, shares: 5 });

const rebuilt = await fromRecoveryPhrases(shares.slice(0, 3));
if ((await sealingKeyId(rebuilt)) !== keyId) throw new Error('These shares hold another key.');
```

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

A device key is an ordinary `did:key` that belongs to one device or one app install. It is not the person's identity: the identity [delegates](https://github.com/haverstack/core/blob/main/packages/ucan/README.md#issuing) to it, and the device authenticates as itself, acting for the identity. If the device is lost, revoke that delegation and delegate to a new key. Nothing needs the old one back.

```ts
import { IndexedDBKeyStore, credentialFromStore } from '@haverstack/keys/store';

const store = new IndexedDBKeyStore();
if (!(await store.get('device'))) await store.create('device'); // first run

const credential = await credentialFromStore(store, 'device'); // { did, sign }
```

`credential` is what `APIAdapter` and `@haverstack/ucan` take. The private key stays in the store. To act for the identity, add [the chain that leads to it](#acting-from-a-device): `{ ...credential, delegationChain }`.

`credentialFromStore()` throws `KeyStoreError` with the code `no-key` when the store holds no key of that name. It doesn't create one, because a new key is a new DID that nothing has been delegated to.

**`create()` never replaces a key.** It throws `KeyStoreError` with the code `key-exists` when anything is stored under the name. To replace a key, call `delete()` and then `create()`; the old key can't be recovered. When two tabs or processes race on first run, one creates the key and the other gets `key-exists`, and can then `get()` the key the first one created.

**Don't put the identity key or the successor key in a store.** A store is as safe as the device it is on, and it is lost with that device. Those two keys have to outlive every device, so they are [written down](#writing-a-key-down). No store has a method that takes an existing key. An app that signs as the identity itself, with no device key, keeps its working copy by the [Key custody](https://github.com/haverstack/core/blob/main/README.md#key-custody) recipes instead, and the key is still written down.

### The defaults

**In a browser, `IndexedDBKeyStore`** keeps a non-extractable `CryptoKey` in IndexedDB. Web Crypto refuses to export it, to your code, to an injected script or to the devtools console. A script running on your page can still _sign_ with it while it runs there.

- `new IndexedDBKeyStore({ database })` names the database, `haverstack-keys` by default. Use one that holds nothing else.
- The key belongs to the page's origin, and clearing the site's data deletes it. A browser short of space may also evict it, unless the app asks it not to with `navigator.storage.persist()`.

**In Node, `FileKeyStore`** keeps each key in a JWK file, at a path you choose:

```ts
import { FileKeyStore } from '@haverstack/keys/node';

const store = new FileKeyStore({ path: (name) => `/var/lib/my-app/keys/${name}.jwk.json` });
```

- `create()` gives a new file mode `0600`. A key file the app put there itself keeps the mode it was given. Windows ignores the mode.
- **A crash in the middle of `create()` can leave an incomplete file.** `get()` then throws `invalid-key` and `create()` throws `key-exists` until you `delete()` it. `create()` never returned that key, so nothing is lost. `get()` also throws `invalid-key` while another process is still writing the file, so after losing a race, try again before you treat the file as incomplete.
- **The key in it is not encrypted.** Any process running as the same user can read it, and so can whoever holds a backup of the disk. This is the floor the [Key custody](https://github.com/haverstack/core/blob/main/README.md#key-custody) recipes describe; a desktop app should plug in the OS keychain instead.
- It is the JWK `exportDidPrivateKeyJwk()` returns, and any file holding one works. A file holding anything else throws `KeyStoreError` with the code `invalid-key`.
- `path` receives the name as you gave it. Don't build a name from untrusted input.

### Writing your own store

Everything else takes a `KeyStore`, so to replace a default you pass a different object. Implement three methods:

| Method         | Resolves to                        | Must                                                                                                                                                                      |
| -------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create(name)` | `{ did, sign }`                    | Generate an Ed25519 key and resolve once it would survive a restart. Refuse a taken `name` with `KeyStoreError`, code `key-exists`, in one atomic step if the backend can |
| `get(name)`    | `{ did, sign }`, or `null` if none | Give the same `did` every time, for as long as the key is there                                                                                                           |
| `delete(name)` | nothing                            | Remove the key, and do nothing if there is none. A `sign` already handed out may keep working                                                                             |

`did` is the key's `did:key`, which `didFromPublicKey()` from `@haverstack/core/did` derives. `sign(payload)` resolves to the raw 64-byte Ed25519 signature over exactly the bytes it is given. It may take as long as it needs, so it can prompt. If the user declines, or the store is locked, reject with an error of your own; the caller sees it unchanged. Don't resolve `get()` to `null` for that, since an app takes `null` to mean it should create a key.

**An OS keychain** stores text, so keep the JWK as the secret and the DID beside it. `keychain` stands for whichever binding your platform has:

```ts
import {
  exportDidPrivateKeyJwk,
  generateDidKeypair,
  importDidPrivateKeyJwk,
  signWithDid,
} from '@haverstack/core/did';
import { KeyStoreError } from '@haverstack/keys/store';
import type { KeyStore } from '@haverstack/keys/store';

const keychainStore: KeyStore = {
  async create(name) {
    const { did, privateKey } = await generateDidKeypair();
    const jwk = await exportDidPrivateKeyJwk(privateKey);
    if ((await keychain.get(name)) !== null) {
      throw new KeyStoreError('key-exists', `The keychain already holds "${name}".`);
    }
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

The check in `create` followed by `set` isn't atomic: two processes can both pass it, and one key is lost. If your keychain has a call that adds a secret or fails if the name is taken, use that instead, and turn its failure into `key-exists`.

To ask the user on every signature, read the secret inside `sign` instead, and keep the DID somewhere that needs no prompt.

**A passkey** can't be the key itself. A WebAuthn signature covers the authenticator's own data and a hash of the challenge, never the bytes `sign` is given, so it doesn't verify as one. Use the passkey to _unlock_ an Ed25519 key, with the [PRF extension](https://www.w3.org/TR/webauthn-3/#prf-extension), which gives the same 32 secret bytes for the same passkey and salt:

- `create` refuses a taken name with `key-exists` before it prompts. It then registers a passkey with PRF enabled and gets the PRF output. Some authenticators report only that PRF is enabled when they register a passkey, so if the output is missing, ask for it with a `navigator.credentials.get()` for the new passkey, which prompts a second time. `create` then derives an AES-GCM key from the output with HKDF, generates an Ed25519 keypair, and stores the private key encrypted under that AES key, beside the credential ID, the salt and the DID. Store that record with a call that fails if the name has been taken since, such as IndexedDB's `add()`, and turn that failure into `key-exists` too.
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
