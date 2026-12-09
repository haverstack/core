# Stack Spec — Core Design

> Living document. Captures design decisions made so far.

## Overview

A **Stack** is a structured, portable personal or organizational data store. It provides a unified API for reading and writing **Records** regardless of the underlying storage backend. Apps integrate a single library and don't need to know or care how data is stored.

The spec is split into focused documents:

| Document                                      | Covers                                                                       |
| --------------------------------------------- | ---------------------------------------------------------------------------- |
| [Data model](./spec/data-model.md)            | Records, IDs, associations, types, schemas, migrations, queries              |
| [Identity](./spec/identity.md)                | DIDs, entities, apps, groups, authentication, key rotation                   |
| [Access control](./spec/access-control.md)    | Record-level permissions, type-level grants, `ScopedStack` enforcement       |
| [App installs](./spec/apps.md)                | Manifests, the `_install` record, and migration by an installed app          |
| [Unlisted records](./spec/unlisted.md)        | Withholding a Record from enumeration, orthogonal to who may read it         |
| [Refusals & disclosure](./spec/disclosure.md) | Which refusal a Record answers with, and what a refusal is allowed to reveal |
| [Versioning & deletion](./spec/versioning.md) | Version history, restore, optimistic concurrency, soft delete/purge          |
| [Change journal](./spec/journal.md)           | The durable log of what each change moved, and the deltas nothing else keeps |
| [Attachments](./spec/attachments.md)          | Content-addressed binary storage, metadata records, garbage collection       |
| [Change events](./spec/events.md)             | Subscribing to record changes, event shape, permission scoping, delivery     |
| [Adapters](./spec/adapters.md)                | Adapter contract, backends, capabilities, concurrency & storage ownership    |
| [Portability](./spec/portability.md)          | Copying a stack whole, history included, and the portable export format      |
| [Wire format](./spec/wire-format.md)          | The HTTP API stack servers implement and `adapter-api` consumes              |
| [Change feed](./spec/change-feed.md)          | The wire encoding of the change events above — `GET /changes` over SSE       |

## Owned and borrowed lists

**A list is mutable only where its holder owns it.** A Record or Type a store holds owns its lists, and so does the caller of a call that returns a fresh value. Every other list is borrowed and `readonly`: every parameter — of the public API, an adapter method, a wire request body — and any return that may hand back its argument's own list, as `filterValues()` does. A list written `as const` is therefore accepted wherever one is taken, and nothing borrowed is ever changed by its borrower.

**Keeping a borrowed value takes ownership of it, with `own()`.** `own<T>(value)` is a deep copy typed as the owned `T`, so no later change by the lender reaches what is kept. A store keeps the record `createRecord()` hands it this way, and the Stack its cached Type. For a typed field the compiler asks for the copy, since a readonly list does not assign to a mutable one. An adapter that serializes what it is handed keeps no reference, so serializing is its copy.

**A shape is defined once, as owned.** Where a parameter spells a list itself it writes `readonly E[]`; where it takes a named shape it takes `DeepReadonly<T>`, never a second, readonly definition beside `T`. `DeepReadonly<T>` is `T` with every member readonly at every depth; tuples keep their positions, and dates and byte arrays pass through. `createRecord()` takes a `DeepReadonly<StackRecord>`, `defineType()` a `DeepReadonly<TypeSchema>`, `grantType()` a `TypeGrant`, which is `DeepReadonly<Omit<GrantContent, 'baseId'>>`.

Typed content is the one shape defined by something else: its schema. `ContentOf<S>` is what a write supplies, and is borrowed; `StoredContentOf<S>`, `StoredContent<ContentOf<S>>`, is what a read returns, and is owned, and also admits enum values the handle does not list (see [Data model § Type handles](./spec/data-model.md#type-handles)). The owned form derives from the borrowed one here because a write's enum is narrower than a read's, and the narrower type cannot be recovered from the wider one.

## Stack initialization

A Stack is opened with the async factory `Stack.open(adapter, opts)`, which reads the owner's identity from the adapter.

```ts
// First run — generate an identity keypair and create a new database.
// `did` is a "did:key:z6Mk..." string — that's the owner's ownerEntityId.
// Persist `privateKey` yourself (OS keychain, encrypted file, ...); the
// stack never stores it. See Identity.
const { did, privateKey } = await generateDidKeypair();
const adapter = await LocalAdapter.open({
  path: './my-stack.db',
  create: 'exclusive', // create it; fail if it already exists
  ownerEntityId: did, // required whenever open() may create — owner entity ID (a DID)
});

// Subsequent runs — open an existing database (`create` defaults to 'never')
const adapter = await LocalAdapter.open({ path: './my-stack.db' });

// Always the same — reads the owner's identity from the adapter.
// ownerProfile creates the owner's own _entity profile record on first
// run; a no-op on every later call once that record exists.
const stack = await Stack.open(adapter, { ownerProfile: { name: 'Jane Smith' } });
stack.ownerEntityId; // from adapter.ownerEntityId
```

`Stack.open()` throws `InvalidAdapterError` when the adapter has no `ownerEntityId`. Like `UseAfterCloseError`, it sits outside the `StackError` taxonomy (see [Wire format § The taxonomy root](./spec/wire-format.md#the-taxonomy-root)): it reports a local setup mistake, not something a request can run into.

`create` names what `open()` does when the store is missing or present: `'never'` (the default) opens an existing store and fails if it is missing; `'ifMissing'` opens it if present and creates it if not; `'exclusive'` creates it and fails if it is present. Making the choice explicit prevents silent config divergence. `'ifMissing'` covers the common case where an app doesn't know which run it is on, and there `ownerEntityId` also accepts a function — called **only** when the database has to be created, so a returning run neither mints a throwaway keypair nor needs one to hand:

```ts
const adapter = await LocalAdapter.open({
  path: './my-stack.db',
  create: 'ifMissing',
  ownerEntityId: async () => {
    const { did, privateKey } = await generateDidKeypair();
    await persistSomewhereSafe(privateKey); // see Identity § Key custody
    return did;
  },
});
```

A plain-string `ownerEntityId` is also checked against the owner of an existing database: a mismatch releases the file and throws `OwnerMismatchError` (see [Wire format § Identity is trusted on transport](./spec/wire-format.md#identity-is-trusted-on-transport)). A function is never invoked just to compare. Every adapter that holds a stack's identity is opened the same way; see [Adapters § Construction](./spec/adapters.md#construction).

**`StackClient` is the passable interface.** Plugin and extension code that doesn't need to know the underlying backend should accept `StackClient` rather than the concrete `Stack` or `ScopedStack`. Both implement it. Every write has exactly one spelling, and every write on it answers with the Record it produced — `delete()` answers with that Record beside the files a purge stranded (see [Versioning § Version history](./spec/versioning.md#version-history)).

| Group       | Method                                                                           | Purpose                                              | Defined in                                                                                     |
| ----------- | -------------------------------------------------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Read        | `get`, `query`                                                                   | Read records the caller may see                      | [Data model § Queries](./spec/data-model.md#queries)                                           |
|             | `getEntityByDid`, `getOwnerEntity`                                               | Resolve a DID to its `_entity` card                  | [Identity § DID bindings](./spec/identity.md#did-bindings)                                     |
| Content     | `create`                                                                         | Write a new record                                   | [Data model § Records](./spec/data-model.md#records)                                           |
|             | `patchContent`                                                                   | Merge a patch into a record's content                | [Data model § Mutations](./spec/data-model.md#mutations)                                       |
|             | `commitMigration`                                                                | Move a record to another type with new content       | [Data model § Type migrations](./spec/data-model.md#type-migrations)                           |
| Containment | `setParent`                                                                      | Move a record under another, or to the root          | [Data model § Reparenting](./spec/data-model.md#reparenting)                                   |
| Listing     | `setUnlisted`                                                                    | Withhold a record from enumeration, or restore it    | [Unlisted records](./spec/unlisted.md)                                                         |
| Assoc.      | `editAssociations`, `setAssociations`                                            | Add and remove, or replace, a record's associations  | [Data model § Mutations](./spec/data-model.md#mutations)                                       |
| Access      | `editAccess`, `setAccess`                                                        | Add and remove, or replace, who reaches a record     | [Access control § Record-level permissions](./spec/access-control.md#record-level-permissions) |
| Lifecycle   | `delete`, `undelete`                                                             | Soft-delete or purge a record; reverse a soft delete | [Versioning § Deletion](./spec/versioning.md#deletion)                                         |
| Versions    | `getVersions`, `getVersion`, `restoreVersion`                                    | Read and restore content snapshots                   | [Versioning § Version history](./spec/versioning.md#version-history)                           |
| Journal     | `getJournal`                                                                     | Read what each change moved                          | [Change journal](./spec/journal.md)                                                            |
| Attachments | `getAttachment`, `putAttachment`, `deleteAttachment`, `collectAttachmentGarbage` | Store, read and reclaim file bytes                   | [Attachments](./spec/attachments.md)                                                           |
| Other       | `subscribe`, `capabilities`, `collection`                                        | Change events, adapter capabilities, typed access    | [Change events](./spec/events.md#subscribing)                                                  |

### The `_config` record

**`_config` says whose stack it is, and nothing else.** Its content is `{ ownerEntityId }`, stored as a singleton `_config@1` record in the records table and written by `open()` when the store is created (see [Adapters § Construction](./spec/adapters.md#construction)). `ownerEntityId` is immutable and every permission check consults it, so each adapter reads it once at open and exposes it as `adapter.ownerEntityId` (and `stack.ownerEntityId`); the API adapter reads it from the discovery endpoint (`GET /.well-known/stack`).

**A field is `ownerEntityId` when it can only hold the owner, and `entityId` when it may hold any entity.** So `_config`'s content, the discovery response, every adapter, `Stack` and every `open()` say `ownerEntityId`, and a relationship target or a grantee says `entityId`. The owner has one name wherever it is the owner.

**`_config` is protected**, by `Stack` itself rather than any one adapter — the same layering as schema validation, so every adapter and `ScopedStack` (which delegates to `Stack`) inherit it automatically:

- **Addressable only by ID.** `get('_config')` works; a generic `query()` never returns it, regardless of filter — matching every other reserved-ID system record, but load-bearing here since `_config` is read at open and consulted by every permission check.
- **`ownerEntityId` is [immutable](./spec/data-model.md#immutable-fields).** Changing it would silently re-anchor stack ownership out from under a running system, and identity is a DID: the field isn't a label, it's the key the whole stack answers to. Ownership transfer, if ever added, is a deliberate future API with key-custody semantics — not a field write.
- **Never deletable**, soft or purged. `delete('_config')` always throws `StackConflictError`: a soft-deleted config is unreadable through normal paths, and a purged one leaves nothing to reopen the stack against.

## Open questions

- **Multi-stack patterns** — apps managing multiple stacks (personal + group stacks) will likely repeat common fan-out and merge patterns; a `StackWorkspace` abstraction is a likely future addition once real usage patterns emerge.
