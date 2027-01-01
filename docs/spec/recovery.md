# Recovery material

**Everything a person writes down to rebuild a key is a [SLIP-39](https://github.com/satoshilabs/slips/blob/master/slip-0039.md) phrase set with an empty passphrase.** SLIP-39 is SatoshiLabs' published standard for writing a secret as one or more phrases of ordinary words, any threshold of which rebuild it. It defines the words, the checksum and the splitting; this document says only how Haverstack uses it.

Core reads and writes none of this, since [key custody is not its job](./identity.md). The form is specified here so the material stays usable without the tool that wrote it, the rule [the portable format](./portability.md#the-portable-format) follows for a stack. `@haverstack/keys` is one implementation.

## The profile

- **The master secret is the key's 32-byte Ed25519 seed**, the private key as [RFC 8032](https://www.rfc-editor.org/rfc/rfc8032#section-5.1.5) defines it, or the 32 bytes of a [sealing key](./sealed.md#the-key). Each phrase is 33 words.
- **The passphrase is empty.** SLIP-39 cannot tell a wrong passphrase from a right one: it rebuilds a different secret and reports nothing. A passphrase would also be one more thing to lose.
- **There is one group**, split `k`-of-`n`. A key kept whole is 1-of-1: a single phrase.

## What each phrase set holds

| Phrase set             | Key it holds          | Split      | Who keeps it                  |
| ---------------------- | --------------------- | ---------- | ----------------------------- |
| Recovery kit           | the successor key     | 1-of-1     | the owner                     |
| Social-recovery shares | the successor key     | `k`-of-`n` | people the owner trusts       |
| Offline identity key   | the identity key      | 1-of-1     | the owner, apart from the kit |
| Sealing-key shares     | a group's sealing key | `k`-of-`n` | the group's members           |

**The identity key** is the one the owner's DID names. **The successor key** is a separate keypair the identity [commits to](./identity.md#successor-commitment) when it is created. If the identity key is lost or leaked, the successor key signs the delegation naming the identity's new DID, and it signs nothing before then. Social recovery rebuilds the successor key, so shares held by other people never rebuild the key the owner is using.

**A sealing key** isn't an identity and signs nothing: it opens a group's [sealed Records](./sealed.md). Each new one is split again, and the shares of an older key are kept for as long as a Record sealed with it is.

**A phrase set does not say which key it holds**, and they all look alike. Write what the set is for beside it, with the key's `did:key`, or a sealing key's [key id](./sealed.md#the-key). Neither is secret, and it is what proves a rebuilt key is the right one.

**The successor key's phrases don't hold the commitment naming it**, and a succession can't be proven without that commitment. It isn't secret either, so keep a copy with the kit and with each share.

**The identity key and the successor key are always written down, and never go in a key store:** see [Keys a device holds](#keys-a-device-holds).

**A 1-of-1 phrase is the key.** Whoever reads it holds the key, as does any group holding `k` shares.

**Only the offline identity key's phrase restores the same identity.** The kit and the shares let the old identity say who follows it, and a stack that recorded the commitment on the old identity's card can [record that succession](./identity.md#succession). That [rotates nothing](./identity.md#deferred-key-rotation): the new DID is a different identity with a card of its own. [Grants and roster entries](./identity.md#what-moves-and-what-stays) naming the old one move to it, ownership of a stack does not, and the delegations the old one issued end.

## Keys a device holds

**A device key goes in a key store and is never written down. The identity key and the successor key are written down and never go in a key store.** A device key is a `did:key` of its own, which the identity [delegates to](./access-control.md#signed-delegations). Losing it loses no identity: the owner revokes the delegation and delegates to a new key. The identity key and the successor key have to outlive every device, and whoever takes one from a device has the identity, or the power to name what follows it, rather than one delegation.

**An app that signs as the identity itself, with no device key, does keep a working copy of the identity key**, by the [Key custody](../../README.md#key-custody) recipes rather than in a key store. The phrase is still what outlives the device. The successor key has no working copy: an app holds it only while writing it down or signing with it.

Where a device key lives is the app's choice. `@haverstack/keys` defines a `KeyStore` interface for it, which creates a named key and hands back its DID and a signer, never the key. Creating a key under a taken name is refused, since a replaced private key can't be recovered; replacing one is an explicit delete, then a create. `createIdentity()` and `delegateDevice()` create the key and sign its delegation: every record verb, no families and no expiry. The device then signs a further link naming the families of each session, which [every chain must](./access-control.md#signed-delegations), so the identity key stays offline when a device meets a new family. The store's two defaults are a non-extractable key in a browser's IndexedDB and an owner-only JWK file in Node. The interface has no way to hand a store an existing key, so an identity or successor key has no path into one.

## Rebuilding a key

1. Combine exactly `k` phrases from one set with any SLIP-39 implementation and an empty passphrase. Phrases from two splits never combine, even of the same key.
2. The 32 bytes that result are the Ed25519 seed, or the sealing key. Derive the seed's public key and encode that as a `did:key`, or derive the sealing key's key id.
3. Compare it with the one written beside the set. A different one means the wrong set, or one made with a passphrase.

**Shares rebuild a key and do nothing else.** The people holding them sign nothing and have no authority together: whoever combines the shares holds the key, whole, from then on.
