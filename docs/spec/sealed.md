# Sealed Records

**A sealed Record's content is encrypted by the client that writes it, so the host stores what it can't read.** [The host can read everything else](./trust-model.md#the-host-can-read-everything), and for most data that is the right default: a stack that encrypts nothing can't lose its history with a key. Sealing is for the few Records a group on someone else's host marks sensitive, and losing the key costs those Records alone.

**Sealing happens above the stack.** `Stack`, `ScopedStack`, the adapters and the wire store a sealed Record as they store any other, and have no rule of their own for one. `@haverstack/core/seal` seals and opens content in the client.

## A sealed Type

**A Type is sealed when its whole schema is `SEALED_SCHEMA`**, one required `string` field:

```ts
const SEALED_SCHEMA = { sealed: { kind: 'string', required: true } };
```

**An app declares one beside the Type it seals**: `com.example.club/sealed-note@1` beside `com.example.club/note@1`. The choice between them is made for each Record, by whoever creates it. The Type sealed is any Type at all, a [commons](../commons/README.md) one included, and is defined in the stack as well, so that a client without the app has its schema.

- **A Record's `typeId` stays true.** A `note@1` always holds a note, so a reader of notes never meets ciphertext, and no validation, query or migration rule needs an exception.
- **Plaintext written there by mistake is refused.** The server holds the Record to the sealed Type's schema, as it does any Record.
- **Access is granted apart.** The two are different families, so a [type-level grant](./access-control.md#type-level-grants) on notes doesn't reach the sealed ones. Granting them gives access to ciphertext, and the key is what makes it readable.
- **Any client can recognize one** from its schema, with `isSealedType()`.

**The host sees the sealed Type, and not which Type is inside.** That is in the ciphertext. A family's name, and a sealed Type defined beside it, may say as much.

## The format

**`sealed` is one [JWE](https://www.rfc-editor.org/rfc/rfc7516) in compact serialization**, the IETF's standard for encrypted content, so any JWE library holding the key opens it without Haverstack. This is the one profile:

- **The protected header holds exactly `alg`, `enc` and `kid`.** `alg` is `dir`: the sealing key encrypts the content itself. `enc` is `A256GCM`. `kid` is the [key id](#the-key). A reader refuses any other value and any other member.
- **The nonce is 96 random bits**, new for each sealing. One key is good for 2³² of them, far more than a group will write.
- **The plaintext is JSON**, in UTF-8:

```ts
type SealedPayload = {
  recordId: RecordId; // the Record it was sealed for
  typeId: TypeId; // the Type the content belongs to
  content: Record<string, unknown>;
};
```

**`recordId` ties the content to its Record.** Without it a host could answer a request for one Record with the sealed content of another, and it would open. The client therefore [mints the ID](./data-model.md#record-ids) of a Record it creates sealed. A [copy](./portability.md#copying-a-stack) keeps every ID, so a stack moved to another host opens as before.

**The format is stored data**, so [it survives upgrades](../../CONTRIBUTING.md#backward-compatibility): content sealed under it stays readable by every later version.

## Sealing and opening

```ts
const recordId = generateId();
const sealed = await sealContent(key, { recordId, type: Note, content: { text } });
await stack.create(SealedNote.id, sealed, { id: recordId });

const record = await stack.get(recordId);
const { typeId, content } = await openContent(keys, { recordId, content: record.content });
```

`openContent()` takes every key the reader holds and uses the one the content names. It throws `SealedContentError`, with a `code`:

| Code            | Why                                                          |
| --------------- | ------------------------------------------------------------ |
| `malformed`     | Not in [the format](#the-format)                             |
| `unknown-key`   | Sealed with a key the reader wasn't given                    |
| `not-authentic` | Altered, or not sealed with the key it names                 |
| `wrong-record`  | Sealed for another Record, so whoever stores it has moved it |

**An edit replaces the content whole.** A client opens it, changes it, seals it again and patches the one field. Two members editing different fields therefore overwrite one another, where a [patch](./data-model.md#mutations) of plain content would keep both, so the write carries [`ifVersion`](./versioning.md#optimistic-concurrency-ifversion).

**A version snapshot is sealed as its Record was.** History opens the same way, with the key of its time, and `restoreVersion()` works as on any Record.

**Sealing doesn't reach back.** Content the host has stored unsealed is content it has read. To seal an existing Record, create a sealed one and [purge](./versioning.md#purge) the original, whose history is otherwise still there; nothing removes it from the host's backups. [`commitMigration()`](./data-model.md#type-migrations) to the sealed Type would keep that history.

## Validation

**The client validates content before sealing it, and nothing validates it after.** `sealContent()` holds the content to its Type's schema and refuses with the `StackValidationError` that `create()` would. The server can check only that `sealed` is a string.

So an opened Record is as sound as the client of the key-holder who wrote it. The host can't have written it, but a member with a faulty or hostile client can, and a reader that depends on the shape checks it.

**The inner Type moves without a migration.** The sealed Type describes the envelope and stays at `@1` when the Type inside gains a version. No [registered migration](./data-model.md#type-migrations) can read the content, so a client that opens an older one applies the step itself, with the `migrate()` of the value `migration()` returns, and may seal the result under the new `typeId` as an ordinary edit.

## The key

**A sealing key is 32 random bytes**, shared by the group. Its **key id** is its [JWK thumbprint](https://www.rfc-editor.org/rfc/rfc7638), with SHA-256, in base64url. It isn't secret, and nobody can choose a key to match one.

**Core takes a key id and two callbacks, never the key**, as a [`DidCredential`](./identity.md#authentication-challengeresponse) is a DID and one that signs:

```ts
type SealingParams = { iv: Uint8Array; additionalData: Uint8Array };

type SealingKey = {
  keyId: string;
  encrypt: (plaintext: Uint8Array, params: SealingParams) => Promise<Uint8Array>;
  decrypt: (ciphertext: Uint8Array, params: SealingParams) => Promise<Uint8Array | null>;
};
```

Each is AES-256-GCM with the 128-bit tag at the end of the ciphertext. `decrypt` answers `null` for a tag that doesn't match, and throws when the key can't be used, so a locked keychain isn't reported as altered content. `sealingKeyFromBytes()` builds one from a key held in process. Where the bytes are kept is the app's to decide, as with [any key](./identity.md).

**A sealing key never goes through the host**, in a Record or an attachment, sealed or not. It is no identity and has no authority: the server never sees it, and holding it grants no access to a Record.

### Recovery

**The members hold shares of it**, by [the profile every written-down key follows](./recovery.md): any `k` of the `n` rebuild the key, and its key id proves it is the right one. Each member who reads sealed Records also has the key whole, on a device, so shares are for when those are gone. With no copy and too few shares, what it sealed is lost for good.

**The threshold should be more shares than anyone who runs the host holds.** A member who runs the host and has the key itself can read everything it seals.

## Joining and leaving

**[The stack's own roster](./identity.md#the-stacks-own-roster) says who should have the key. People hand it over.** Core moves no key and changes none.

**A member who joins later is given the key by a member who has it**, in person or over a channel the host doesn't run, and every earlier key with it, since each still opens what it sealed. They can then read all of the group's sealed Records they have access to. A group that wants a newcomer to read only what comes next gives them a new key alone.

**The roster is the host's word.** The host stores it and could add a name, so a client must never send the key to whoever the roster lists. A member gives it to a person they recognize, at a DID that person confirms.

**Removal from the roster takes no key back.** It ends the removed member's [access](./identity.md#group), so the server stops giving them ciphertext, and what they have read or copied they keep. The group then:

1. Generates a new key and splits it into shares.
2. Hands it to everyone still on the roster, outside the host.
3. Seals every later write with it.

**Records already sealed stay as they are.** The removed member could read them, so sealing them again would hide nothing they hadn't been able to see. The old key and its shares are therefore kept as long as those Records are. A Record edited later is sealed with the new key.

**Until step 2 reaches everyone, a client may go on sealing with the old key**, which the removed member could open if they got the ciphertext, from the host for one. A group that cannot accept that stops writing sealed Records until the new key is handed out.

## What stays visible

**Everything but the content**, to the host and to any member who can read the Record:

- **The sealed Type**, timestamps, `parentId`, [associations](./data-model.md#associations), [permissions](./access-control.md#record-level-permissions), authorship, and every change in the [journal](./journal.md).
- **The key id**, and so which Records share a key and roughly when a key changed.
- **The length of the content**, to the byte. Nothing pads it.
- **Files.** An [attachment](./attachments.md)'s bytes, name and type are not sealed. A `file-ref` inside sealed content isn't seen as a reference either, so [garbage collection](./attachments.md#garbage-collection) may delete the file: attach it with an association.

**It can't be searched, filtered or sorted by.** Those run where the store is, and find ciphertext. A client that wants them opens the Records and does it there.

**What the host can still do:** withhold a Record, delete it, answer with an earlier version of it, or change its unsealed fields, `createdBy` included. Sealing shows that some holder of the key wrote the content for this Record, not which one, nor when. A removed member still holds the old key, so with the host's help they can write new content that opens under it.

**It protects nothing from the client.** An app given the key reads all it opens, and a web app that the host itself serves can be changed to send the content back. A group that seals against its host doesn't open the Records with software from that host.

## Deferred: handing out keys through the stack

The stack could carry the key to each member, encrypted to a key of theirs. That replaces a hand-over with several new parts: an encryption key for each member's device, a signature tying it to their DID, and a rule for checking it, since the host could otherwise put forward a key of its own. The members of a small group can reach one another, and they change seldom, so the hand-over is the simpler thing to get right. Nothing in the format prevents adding it: a sealed Record names its key, not how a reader came by it.
