# Haverstack

A portable personal data stack. Take your data with you.

Haverstack is a structured data store for individuals and small organizations. Apps write **Records** into your **stack** — and the stack handles storage, querying, versioning, and permissions, regardless of where data actually lives.

> **Status:** Early development. APIs are unstable.

---

## What is a stack?

A stack is a personal or organizational data store. It belongs to one **Entity** (a person or org) and holds **Records** — structured data objects that apps create and read.

The key idea: apps talk to the Haverstack library, not to a storage format directly — switch backends without changing your app's data-access code. That said, storage ownership is exclusive: **a stack file is owned by exactly one process at a time.**

---

## How apps share a stack

- **One app, one stack:** the app embeds `adapter-local` and owns the file directly. This is the simple, common case.
- **Multiple apps, one stack:** run a server (local or hosted) that owns the file, and have each app connect through `adapter-api` — the same client works against `localhost` or a remote provider. Whoever runs a hosted server can read what the stack holds: see [What to expect from a community host](./docs/guides/community-host.md).

Don't point more than one app at the same stack file with `adapter-local`. Nothing enforces permissions at that layer — `appId` is self-reported and grants aren't checked — so direct file access is a full-trust, single-owner arrangement, not a way to share data between apps. See [Concurrency & storage ownership](./docs/spec/adapters.md#concurrency--storage-ownership) in the spec for the full rationale.

### Containing an app you don't fully trust

Through a server, an app you install can be given its own identity instead of running as you. It mints a `did:key` keypair, authenticates with it, and reaches only the types you grant it:

```ts
// One-time, from the owner's side: name the app, then grant it types.
await stack.create('_app@1', {
  appId: 'com.example.notesapp', // the software this card is about
  name: 'My Notes App',
  did: notesAppDid, // the keypair the app generated at install
});

await stack.grantType('com.example.myapp/note', {
  actions: ['create', 'read-own', 'update-own', 'delete-own'],
  grantee: { kind: 'entity', entityId: notesAppDid },
});
```

An app can instead ship those steps as a manifest — its types and the grants it asks for — which the owner reviews and applies in one call. The stack keeps the approval as an `_install` record, so the grants it made can be listed, upgraded and withdrawn together, and the app can migrate its own types without the owner running its code. See [App installs](./docs/spec/apps.md).

```ts
const plan = await stack.planInstall(manifest, { did: notesAppDid }); // show this to the owner
await stack.installApp(manifest, { did: notesAppDid, fingerprint: plan.fingerprint });
```

The containment is the **type list**, not the `-own` suffix. When a delegated app acts for someone, `-own` is read as the bare verb and the subject decides which records are in reach — so in a personal stack, where nearly everything is owner-authored, `read-own` is close to `read-any`. Grant an app the types it needs and no more.

On the app's side, connecting is the keypair plus a URL. `APIAdapter` performs the challenge–response handshake on open and re-runs it whenever the token expires, so there is no token to obtain, store, or refresh by hand:

```ts
import { APIAdapter } from '@haverstack/adapter-api';
import { didCredentialFromKeypair } from '@haverstack/core/wire';

const adapter = await APIAdapter.open({
  url: 'https://stack.example.com',
  credential: didCredentialFromKeypair(appKeypair), // or your own { did, sign }
  ownerEntityId: ownerDid, // refuse a server claiming to be someone else's stack
});
```

A plaintext `http://` URL to anything but loopback is refused: the token, the handshake signature and every record would travel in the clear. `localhost` and `127.0.0.1` need no flag, so a local server is unaffected; pass `allowInsecure: true` if the transport is already private (a tunnel, a private network you control).

`credential` is a **signing callback, not a private key** — key custody stays with the app, so it can be backed by a hardware key or a keychain prompt just as easily as by a keypair in memory.

Server-side, a token resolves to two identities, and when an app acts for a person rather than for itself the server names them both — authority becomes the intersection of what the app may do and what that person may do, while authorship stays with the person:

```ts
const session = await tokens.lookupToken(bearer); // { subjectId, principalId }
const scoped = stack.asActor(session);
```

The delegation itself — "this app acts for Bob" — is never the app's to claim: proving key possession proves who the app _is_ and nothing about whom it may speak for, and an app that could name its own subject would be choosing its own authority. Either you assert it when the token is issued, or Bob signs it. A signed delegation is a UCAN chain from Bob to the app's key, naming the families it covers as a grant would, which `@haverstack/ucan` issues and the app's credential carries through the handshake:

```ts
const credential = {
  ...didCredentialFromKeypair(appKeypair),
  delegationChain: [delegation.bytes],
};
```

A server opens its stack with `@haverstack/ucan`'s `delegationVerifier()`, and the stack checks the chain a session carries on every operation, so Bob's grants still bound what the app reaches and a revoked or expired delegation stops working at once:

```ts
const stack = await Stack.open(adapter, { verifyDelegation: delegationVerifier() });
const scoped = stack.asActor(await tokens.lookupToken(bearer));
```

To revoke a delegation, you write a `_revocation` Record naming its CID; Bob asks you to, so a withdrawal is never done unseen. Bob limits a delegation himself with a short expiry. See [Access control § Revoking a delegation](./docs/spec/access-control.md#revoking-a-delegation).

**You don't do this for software you didn't choose.** An app someone else uses to reach your stack — a visitor's own client posting a comment — authenticates as _them_, and is bounded by what you granted people, typically a default grant. You grant types to people, never to every client they might be running. See [Identity § App](./docs/spec/identity.md#app) for both postures and [Access control § Delegation](./docs/spec/access-control.md#delegation-principal-and-subject) for what each identity governs; the handshake itself is [Wire format § Authentication](./docs/spec/wire-format.md#authentication).

---

## Packages

This is a monorepo. Packages are published to npm under the `@haverstack` scope.

| Package                                                                       | Description                                                                       |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| [`@haverstack/core`](./packages/core)                                         | Stack class, types, schema, validation, ID generation                             |
| [`@haverstack/adapter-local`](./packages/adapter-local)                       | Local adapter (native SQLite + disk) — single-app/embedded or server use          |
| [`@haverstack/record-adapter-sqlite`](./packages/record-adapter-sqlite)       | Node native SQLite (`node:sqlite`) `StackRecordAdapter` — used by `adapter-local` |
| [`@haverstack/record-adapter-do-sqlite`](./packages/record-adapter-do-sqlite) | Cloudflare Durable Objects (SQLite storage) `StackRecordAdapter` — Workers        |
| [`@haverstack/blob-adapter-disk`](./packages/blob-adapter-disk)               | Disk filesystem `StackBlobAdapter`                                                |
| [`@haverstack/blob-adapter-s3`](./packages/blob-adapter-s3)                   | S3 (and S3-compatible, e.g. Cloudflare R2) `StackBlobAdapter`                     |
| [`@haverstack/adapter-api`](./packages/adapter-api)                           | HTTP adapter for remote stack servers                                             |
| [`@haverstack/commons`](./packages/commons)                                   | Canonical Schema Commons type definitions (`note`, `task`, `contact`, ...)        |
| [`@haverstack/wire-types`](./packages/wire-types)                             | HTTP wire types, error mapping and serialization — for server implementers        |
| [`@haverstack/ucan`](./packages/ucan)                                         | UCAN 1.0 delegations: issue, decode and validate a chain — opt-in                 |
| [`@haverstack/keys`](./packages/keys)                                         | Create and recover an identity: written-down keys, device key stores — opt-in     |
| [`@haverstack/conformance-fixtures`](./packages/conformance-fixtures)         | Request/response fixtures a server can test its wire implementation against       |
| [`@haverstack/adapter-conformance`](./packages/adapter-conformance)           | Runnable vitest suite an adapter implementation can test itself against           |

Planned:

| Package                    | Description               |
| -------------------------- | ------------------------- |
| `@haverstack/adapter-json` | JSON file storage adapter |

---

## Quick start

```ts
import { Stack, typeHandle } from '@haverstack/core';
import { generateDidKeypair, exportDidPrivateKeyJwk } from '@haverstack/core/did';
import { LocalAdapter } from '@haverstack/adapter-local';
import { writeFile } from 'node:fs/promises';

const dbPath = './my-stack.db';
const keyPath = './my-stack.key.json'; // see "Key custody" below for where this really belongs

// First run: neither file exists yet, so this generates an identity
// keypair and persists the private key before creating the store. Every run
// after that: the db exists, so this just opens it — the ownerEntityId
// function below is never called, so no throwaway keypair is minted.
const adapter = await LocalAdapter.open({
  path: dbPath,
  create: 'ifMissing',
  ownerEntityId: async () => {
    const { did, privateKey } = await generateDidKeypair();
    await writeFile(keyPath, JSON.stringify(await exportDidPrivateKeyJwk(privateKey)));
    return did;
  },
});

// ownerProfile creates your own _entity profile record on first run —
// safe to keep passing on every open, it's a no-op once the record exists.
const stack = await Stack.open(adapter, { ownerProfile: { name: 'Jane Smith' } });

// Define a type. The handle carries the id, name and schema, and the compiler
// derives the content type from it — no separate interface to keep in step.
const Note = typeHandle({
  id: 'com.example.myapp/note@1',
  name: 'Note',
  schema: {
    text: { kind: 'text', required: true },
    title: { kind: 'string' },
  },
});
await stack.defineType(Note);

// Typed access to the Note family
const notes = stack.collection(Note);

// Create a record
const note = await notes.create({
  text: 'Hello, Haverstack!',
  title: 'My first note',
});

// Update its content (partial merge — only changed fields needed)
await notes.patchContent(note.id, { title: 'Updated title' });

// Read it back, typed: `content.text` is a string
const same = await notes.get(note.id);

// Tag it
await notes.editAssociations(note.id, [
  { op: 'add', association: { kind: 'tag', label: 'favourite' } },
]);

// Share it with everyone — each aspect of a record has its own verb
await notes.setAccess(note.id, [{ kind: 'anyone', label: 'read' }]);

// Query the family. stack.query() reads across every type you can see instead.
const { records: favourites } = await notes.query({
  filter: { tags: ['favourite'] },
  sort: { field: 'createdAt', direction: 'desc' },
});

// Tear down when done (flushes pending writes and releases resources)
await stack.close();
```

## Writing an app

An app has two layers, because the stack draws a line between them:

- **A data layer that takes a `StackClient`** — everything a session can ask, which `Stack` and `ScopedStack` both implement. The same code then runs embedded as the owner, or behind a server as a requester who reaches only what they were granted; what only the owner may do, such as `defineType()`, is refused to anyone else.
- **An install that the owner approves.** `migrateAll()`, `grantType()` and the install itself are the owner's alone, so they live on `Stack` and are absent from `StackClient`.

Migrations belong to neither. They are passed to `Stack.open()` on **every startup**, so the chain is complete before the first read.

```ts
import { Stack, migration, typeHandle } from '@haverstack/core';
import type {
  AppManifest,
  Collection,
  ContentOf,
  DeepReadonly,
  InstallRequest,
  StackClient,
} from '@haverstack/core';

export const Shelf = typeHandle({
  id: 'com.example.reading/shelf@1',
  name: 'Shelf',
  schema: { name: { kind: 'string', required: true } },
});
const BookV1 = typeHandle({
  id: 'com.example.reading/book@1',
  name: 'Book',
  schema: {
    title: { kind: 'string', required: true },
    status: { kind: 'enum', values: ['reading', 'done'], required: true },
  },
});
export const Book = typeHandle({
  id: 'com.example.reading/book@2',
  name: 'Book',
  migratesFrom: BookV1,
  schema: {
    title: { kind: 'string', required: true },
    status: { kind: 'enum', values: ['reading', 'finished'], required: true },
    shelfId: { kind: 'record-ref' },
  },
});
export const Review = typeHandle({
  id: 'com.example.reading/review@1',
  name: 'Review',
  schema: {
    bookId: { kind: 'record-ref', required: true },
    rating: { kind: 'number', required: true },
    text: { kind: 'text' },
  },
});

export interface ShelfContent extends ContentOf<typeof Shelf.schema> {}
export interface BookContent extends ContentOf<typeof Book.schema> {}
export interface ReviewContent extends ContentOf<typeof Review.schema> {}

// Startup: pass to every Stack.open(). Each field's origin comes from a builder
// typed by both handles, and is checked against both schemas when migration() runs.
export const migrations = [
  migration(BookV1, Book, ({ fields, field, absent }) =>
    fields({ status: field('status', { done: 'finished' }), shelfId: absent() }),
  ),
];

// Data layer: one collection per type, and typed records from every verb.
export class Library {
  readonly shelves: Collection<ShelfContent>;
  readonly books: Collection<BookContent>;
  readonly reviews: Collection<ReviewContent>;

  constructor(client: StackClient) {
    this.shelves = client.collection(Shelf);
    this.books = client.collection(Book);
    this.reviews = client.collection(Review);
  }

  addBook(title: string, shelfId: string) {
    return this.books.create({ title, status: 'reading', shelfId });
  }

  finish(id: string) {
    return this.books.patchContent(id, { status: 'finished' });
  }

  review(bookId: string, rating: number, text?: string) {
    return this.reviews.create({ bookId, rating, ...(text && { text }) });
  }

  // Records at @1 come back migrated to @2. One written by a newer release
  // of the app can't be migrated down, so it is reported, not thrown: an
  // unfiltered query lists it in `misfits`, while a content filter or sort,
  // as here, reports it through `skipped.newer`.
  async onShelf(shelfId: string) {
    const page = await this.books.query({
      filter: { content: { shelfId } },
      sort: { contentField: 'title' },
    });
    if (page.misfits.length > 0 || page.skipped?.newer) {
      console.warn('Some books need a newer version of this app');
    }
    return page.records;
  }
}

// Install, when the owner runs the app. defineType() is a no-op for a
// schema already stored, so re-running after an upgrade is safe.
export async function install(stack: Stack) {
  for (const handle of [Shelf, BookV1, Book, Review]) await stack.defineType(handle);
  await stack.migrateAll(Book.baseId);
}

// Install, when the owner doesn't: the same handles, as a request.
export const manifest: DeepReadonly<AppManifest> = {
  appId: 'com.example.reading',
  name: 'Reading',
  types: [Shelf, BookV1, Book, Review],
  requests: [
    ...[Shelf, Book, Review].map(
      (handle): InstallRequest => ({
        baseId: handle.baseId,
        actions: ['create', 'read-own', 'update-own', 'delete-own'],
      }),
    ),
    // Uploads are `_attachment` records, so putAttachment() needs its own grant.
    { baseId: '_attachment', actions: ['create', 'read-own'] },
  ],
};
```

**When the owner runs the app**, it opens with `Stack.open(adapter, { migrations })`, calls `install(stack)`, then `new Library(stack)`. A server hands each requester `new Library(stack.asActor(session))`.

**When the app runs elsewhere** — holding its own key and reaching the stack through `APIAdapter` — it can't define types, so it asks: `adapter.requestInstall(manifest)` resolves to `pending` until the owner approves. The owner reviews `stack.planInstall(manifest, { did })` and applies it with `stack.installApp(manifest, { did, fingerprint: plan.fingerprint })`, which defines the types, registers the app's key and grants it the requests. The app still opens with its `migrations`, then builds `new Library(stack)` over its own connection. See [App installs](./docs/spec/apps.md).

**Name content with an interface**, as above. `ContentOf` flattens its result, so a `type` alias shows the expanded object in editor hovers, while an interface keeps its name. typescript-eslint's recommended `no-empty-object-type` rule rejects an empty interface; its `allowInterfaces: 'with-single-extends'` option admits this one.

---

## Core concepts

### Records

The fundamental unit of data. Every record has:

- A **Crockford base-32 ID** — time-sortable, human-readable, URL-safe
- A **type** — defined by the app that created it
- **Content** — a JSON object validated against the type's schema
- Optional: `parentId`, `createdBy`, `appId`, `permissions`, `associations`

### Identity

Every identity — a record's author, permissions, grants, group membership, the stack owner — is a [DID](https://www.w3.org/TR/did-core/) string, e.g. `did:key:z6Mk...`. An identity is a keypair; there's no provider, directory, or domain to trust. `did:key` (a public key, encoded — nothing else) is the mandatory floor; `generateDidKeypair()` mints one. Other DID methods (`did:web`, `did:plc`, ...) are valid `entityId` values too.

The `_entity` record type is a **local profile** about a DID, not the identity itself — a petname card (`{ did, name, handle?, successor? }`) with a display name you chose for that DID. Two stacks can hold different `_entity` cards with different names for the same DID; that's correct, it's each owner's own contact card. `Stack.open(adapter, { ownerProfile })` creates the owner's own card on first run. The optional `successor` is not a label but that identity's own signed commitment to the key that may name its replacement, and is immutable once set.

See [Identity](./docs/spec/identity.md) in the spec for the full model, including authentication (challenge–response, not a shared secret) what happens when a key is lost (`stack.succeed()` records the identity that follows it), and what's deliberately deferred (key rotation).

#### Key custody

`generateDidKeypair()` returns a `privateKey`; nothing in `@haverstack/core` or any adapter stores it — only the public `did` travels with stack data. Where the key lives, and how it survives a reinstall, is the app's to decide.

**[`@haverstack/keys`](./packages/keys) is the default to start from, and every part of it is replaceable.** `createIdentity()` returns the identity key as words to keep offline and a successor key as a recovery kit or shares, and gives the device a key of its own that the identity delegates to. `delegateDevice()` adds a device later. If the identity key is lost, `recoverIdentity()` names a new identity to follow it, once.

**These recipes are for an app that signs as the identity itself**, as the quick start does: one app on one device, holding the identity key. The copy on the device is for daily use, so [write the key down](./packages/keys) as well. An app that has a [key of its own](#device-keys) doesn't need the identity key on the device at all.

- **Node / server** — write the JWK (`exportDidPrivateKeyJwk()`) to a file outside version control, ideally encrypted at rest (e.g. via your OS keychain, or a secrets manager if the process runs on infrastructure you don't hold in your hands). A bare unencrypted file on disk, permissioned `0600`, is the honest floor for local dev.
- **Desktop (Electron, Tauri, ...)** — use the platform keychain binding your framework exposes (e.g. Electron's `safeStorage`, or the OS keychain directly) rather than a plain file; these run in a context with real users and real disks that get imaged and backed up by other software.
- **Browser** — store the `CryptoKey` object itself in IndexedDB instead of exporting to JWK — `generateDidKeypair()` returns an extractable key, but a browser app never has to extract it. Structured-clone support means IndexedDB can hold the `CryptoKey` directly (`idb.put('keys', privateKey, 'owner')`), so the raw key material never touches JS-readable memory as a string.

On every path, reconstruct the key with `importDidPrivateKeyJwk()` (or read the `CryptoKey` straight back out of IndexedDB) and hand it to `signWithDid()` / `buildAuthChallengePayload()` when authenticating to a server — see [Identity § Authentication](./docs/spec/identity.md#authentication-challengeresponse) in the spec.

**The asymmetry that makes this matter:** losing the key doesn't break anything local — nothing in the stack ever asks for it again, `open()` only needs the `did`. But you can never again authenticate as that identity to any server, because there's no way to get back a key you kept no copy of; at most, a [successor committed to beforehand](./docs/spec/identity.md#successor-commitment) can name a new identity to follow it — `did:key` identity _is_ the key (see [Deferred: key rotation](./docs/spec/identity.md#deferred-key-rotation)). An early "didn't bother persisting it" decision is invisible until the day you want to serve or share the stack, and by then it's permanent. Persist it from the first run, even if you don't yet know why you'd need it. `createIdentity()` makes the written copy and the successor from the start.

##### Device keys

A device can have a key of its own, which your identity [delegates to](./docs/spec/access-control.md#signed-delegations), so the identity key needn't be on it. `createIdentity()` and `delegateDevice()` set this up. `@haverstack/keys` has [stores for device keys](./packages/keys): a non-extractable key in a browser's IndexedDB, a `0600` JWK file in Node, and an interface an OS keychain or passkey store can implement.

**The identity key and its successor never go in a key store.** A store makes its own keys and never hands one over, so a key in it can't be written down and is lost with the device. The successor key isn't kept on a device any other way either: it is only ever [written down](./docs/spec/recovery.md#keys-a-device-holds).

### Sealed records

A host can read every record it stores. For the few a group would rather it couldn't, `@haverstack/core/seal` encrypts a record's content in the client. The format is a standard JWE, so any client with the key can open it:

```ts
import { generateId, typeHandle } from '@haverstack/core';
import {
  SEALED_SCHEMA,
  generateSealingKeyBytes,
  openContent,
  sealContent,
  sealingKeyFromBytes,
} from '@haverstack/core/seal';

const SealedNote = typeHandle({
  id: 'com.example.myapp/sealed-note@1',
  name: 'Sealed note',
  schema: SEALED_SCHEMA,
});
await stack.defineType(SealedNote);

const keyBytes = generateSealingKeyBytes(); // core keeps no copy: store it, and split it into shares
const key = await sealingKeyFromBytes(keyBytes);

const recordId = generateId();
const sealed = await sealContent(key, { recordId, type: Note, content: { text: 'Door code' } });
const record = await stack.create(SealedNote.id, sealed, { id: recordId });

const { typeId, content } = await openContent([key], { recordId, content: record.content });
```

**A sealed record whose key is lost is lost.** Members can hold [shares of the key](./packages/keys). Sealed content can't be searched, filtered or sorted, and its type, dates, associations, permissions and author stay visible to the host. See [Sealed Records](./docs/spec/sealed.md).

### Types

Types define the schema for a record's content. They are identified by a **namespaced, versioned string**:

```
com.example.myapp/note@1
```

The app author controls the namespace. Two stacks running the same app have the same type IDs and can interop.

### Associations

Tags, attachments, and relationships are unified under a single model:

```ts
{ kind: 'tag',          label: 'favourite' }
{ kind: 'attachment',   label: 'avatar',   fileId: '...' }
{ kind: 'relationship', label: 'reply-to', target: { kind: 'record', recordId: '...' } }
```

A relationship's `target` says which identifier space its value lives in — a Record here or in another stack (`{ kind: 'record', recordId, stackUrl? }`), a "who" as a DID (`{ kind: 'entity', entityId }`), or something outside the stack entirely (`{ kind: 'external', ns, id }`). That last one is how a record points at an ATProto post, an ActivityPub actor, an email address or a plain URL: Haverstack expresses the reference and never dereferences it, so no protocol is privileged.

```ts
{ kind: 'relationship', label: 'syndicated-to',
  target: { kind: 'external', ns: 'atproto', id: 'at://did:plc:abc/app.bsky.feed.post/3k4' } }
```

### Migrations

Types can evolve over time. A new version names the one it migrates from, and `migration()` builds the step between two handles from where each field of the new version comes from — `field`, `constant`, `derive` or `absent`, from a builder typed by both handles — checked against both schemas when it runs. Pass every step to `Stack.open()`; the library composes adjacent steps into chains:

```ts
const NoteV2 = typeHandle({
  id: 'com.example.myapp/note@2',
  name: 'Note',
  migratesFrom: NoteV1,
  schema: { text: { kind: 'text', required: true }, title: { kind: 'string' } },
});

const stack = await Stack.open(adapter, {
  migrations: [
    migration(NoteV1, NoteV2, ({ fields, constant }) => fields({ title: constant('') })),
  ],
});
await stack.defineType(NoteV2);
```

A field the new version adds says where it comes from — `absent()` if it starts with no value — so a rename can't be left out by accident; a field it no longer declares is removed.

Records stay at the version they were written at: `get()` and `query()` return them as stored, `presentAt: 'latest'` migrates them in memory for one read, and `stack.migrateAll()` commits a family to disk. Because the fields are declared rather than a function, a collection carries a content filter or sort across the versions they translate to — a filter on `title` reaches records still at `@1`. Pass migrations at every startup — see [Writing an app](#writing-an-app).

### History, and watching for changes

Every write a record undergoes is recorded twice, in two durable tiers the library keeps for you:

- **Version history** — a full snapshot of the record's prior state, taken on every mutation that bumps `version`. `getVersions()` reads it and `restoreVersion()` puts one back. It answers _what could be put back_.
- **The change journal** — one entry per change, naming which aspects moved, who moved them, and the association deltas nothing else retains. `getJournal()` reads it. It answers _what happened_.

Both are on the **mutate surface**, not the read surface: a plain reader of a record is not handed its past. The one exception is `getGovernanceLog()`, which shows members of the stack's own roster the changes to that roster and its grants made while they were members. A purge destroys both, which is what makes it the erasure primitive.

```ts
const unsubscribe = await stack.subscribe((change) => {
  console.log(change.kind, change.ops, change.recordId);
});
```

`subscribe()` reports **that** something changed; `query()` and `get()` report what it now is. Content is the one aspect that bumps `version`: associations, permissions, containment and listing state are all invertible, so none of them needs a snapshot and each is recovered from the journal instead. Their deltas ride the change event too, save the permission half — a subscriber is told the ACL moved, and reads what it moved to off the record if it may.

### Adapters

The adapter interface is split into `StackRecordAdapter` (structured records) and `StackBlobAdapter` (binary files). Packages follow a naming convention that makes the type clear:

- **`adapter-*`** — full `StackAdapter` (convenience packages that cover both halves)
- **`record-adapter-*`** — `StackRecordAdapter` only
- **`blob-adapter-*`** — `StackBlobAdapter` only

| Package                    | Type   | Use case                                                                        |
| -------------------------- | ------ | ------------------------------------------------------------------------------- |
| `adapter-local`            | full   | Single-app/embedded or server use — native SQLite records + disk blobs          |
| `record-adapter-sqlite`    | record | Node native SQLite (`node:sqlite`) records, FTS5, WAL — used by `adapter-local` |
| `record-adapter-do-sqlite` | record | Cloudflare Durable Objects (SQLite storage) records, FTS5                       |
| `blob-adapter-disk`        | blob   | Content-addressed blobs on the local filesystem                                 |
| `blob-adapter-s3`          | blob   | Content-addressed blobs on S3 or an S3-compatible store (e.g. Cloudflare R2)    |
| `adapter-api`              | full   | Hosted/shared stacks via HTTP                                                   |
| `adapter-json`             | full   | Portable JSON files _(planned)_                                                 |

Use `combineAdapters({ record, blob })` from `@haverstack/core/adapter` to compose a record adapter with a different blob backend — for example, `NativeSQLiteRecordAdapter` with `S3BlobAdapter`. `adapter-local` wraps this pattern for the common case.

To move a stack between backends or hosts, `copyStack(from, create)` from the same entry point copies it whole — soft-deleted and unlisted Records, authorship, version history, journal, Types and blobs — into a new store `create` makes with the source's identity. An export is a `LocalAdapter` store: copy into one to export, out of one to import. See [Portability](./docs/spec/portability.md).

---

## Development

This repo uses [pnpm workspaces](https://pnpm.io/workspaces).

```sh
# Install dependencies
pnpm install

# Run all tests
pnpm test

# Build all packages
pnpm build

# Typecheck all packages (requires a build first — packages resolve
# each other through dist/*.d.ts)
pnpm typecheck
```

See [CONTRIBUTING.md](./CONTRIBUTING.md) for the full pre-push checklist, comment and commit conventions, the architecture conventions this codebase follows, and [where things live](./CONTRIBUTING.md#where-things-live).

Versions and npm publishes are automated with [Changesets](https://github.com/changesets/changesets): a change that ships to npm carries a `pnpm changeset` file, and CI turns pending changesets into a release PR whose merge publishes. See [CONTRIBUTING.md § Releasing](./CONTRIBUTING.md#releasing).

---

## Spec

The design spec lives in [`docs/spec.md`](./docs/spec.md), which indexes focused sub-documents under [`docs/spec/`](./docs/spec). Together they cover the full data model, adapter contract, wire format, and open questions. If you're building an adapter or a server implementation, start there.

Shared, app-neutral record types (note, task, contact, article, page, …) live in the [Schema Commons](./docs/commons/README.md) — start there if you want your app's data to interoperate with other Haverstack apps.

---

## Security

Found a weakness? Report it privately through [GitHub Security Advisories](https://github.com/haverstack/core/security/advisories/new). [SECURITY.md](./SECURITY.md) says what's in scope, and which properties are documented decisions rather than bugs.

---

## Related

- [`haverstack/server`](https://github.com/haverstack/server) — reference server implementation

---

## License

[CC0 1.0 Universal](./LICENSE) — public domain. No rights reserved.
