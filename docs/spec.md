# Stack Spec — Core Design

> Living document. Captures design decisions made so far.

## Overview

A **Stack** is a structured, portable personal or organizational data store. It provides a unified API for reading and writing **Records** regardless of the underlying storage backend. Apps integrate a single library and don't need to know or care how data is stored.

The spec is split into focused documents:

| Document                                      | Covers                                                                       |
| --------------------------------------------- | ---------------------------------------------------------------------------- |
| [Data model](./spec/data-model.md)            | Records, IDs, associations, types, schemas, migrations, queries              |
| [Identity](./spec/identity.md)                | DIDs, entities, apps, groups, authentication, successors, key rotation       |
| [Recovery material](./spec/recovery.md)       | What a person writes down to rebuild a key, as SLIP-39 phrases               |
| [Access control](./spec/access-control.md)    | Record-level permissions, type-level grants, `ScopedStack` enforcement       |
| [Charters](./spec/charters.md)                | A Group's own rules for changing its roster: approvals, recall, term limits  |
| [Trust model](./spec/trust-model.md)          | What a stack's data is protected from and what it isn't, by deployment       |
| [Sealed Records](./spec/sealed.md)            | Content encrypted before the host sees it, and who holds the key             |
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
|             | `getSuccession`                                                                  | Find the identity that follows an old DID            | [Identity § Following an old DID](./spec/identity.md#following-an-old-did)                     |
|             | `getStackRoster`                                                                 | Find the stack's own roster                          | [Identity § Finding the roster](./spec/identity.md#finding-the-roster)                         |
| Content     | `create`                                                                         | Write a new record                                   | [Data model § Records](./spec/data-model.md#records)                                           |
|             | `patchContent`                                                                   | Merge a patch into a record's content                | [Data model § Mutations](./spec/data-model.md#mutations)                                       |
|             | `succeed`                                                                        | Record that one identity follows another             | [Identity § Succession](./spec/identity.md#succession)                                         |
|             | `commitMigration`                                                                | Move a record to another type with new content       | [Data model § Type migrations](./spec/data-model.md#type-migrations)                           |
| Containment | `setParent`                                                                      | Move a record under another, or to the root          | [Data model § Reparenting](./spec/data-model.md#reparenting)                                   |
| Listing     | `setUnlisted`                                                                    | Withhold a record from enumeration, or restore it    | [Unlisted records](./spec/unlisted.md)                                                         |
| Assoc.      | `editAssociations`, `setAssociations`                                            | Add and remove, or replace, a record's associations  | [Data model § Mutations](./spec/data-model.md#mutations)                                       |
| Access      | `editAccess`, `setAccess`                                                        | Add and remove, or replace, who reaches a record     | [Access control § Record-level permissions](./spec/access-control.md#record-level-permissions) |
| Lifecycle   | `delete`, `undelete`                                                             | Soft-delete or purge a record; reverse a soft delete | [Versioning § Deletion](./spec/versioning.md#deletion)                                         |
| Versions    | `getVersions`, `getVersion`, `restoreVersion`                                    | Read and restore content snapshots                   | [Versioning § Version history](./spec/versioning.md#version-history)                           |
| Journal     | `getJournal`                                                                     | Read what each change moved                          | [Change journal](./spec/journal.md)                                                            |
|             | `getGovernanceLog`                                                               | Read the changes made to who governs the stack       | [Change journal § The governance log](./spec/journal.md#the-governance-log)                    |
| Attachments | `getAttachment`, `putAttachment`, `deleteAttachment`, `collectAttachmentGarbage` | Store, read and reclaim file bytes                   | [Attachments](./spec/attachments.md)                                                           |
| Other       | `subscribe`, `capabilities`, `collection`                                        | Change events, adapter capabilities, typed access    | [Change events](./spec/events.md#subscribing)                                                  |

### The `_config` record

**`_config` says whose stack it is, and which Group is its roster.** Its content is `{ ownerEntityId, rosterId? }`, stored as a singleton `_config@1` record in the records table and written by `open()` when the store is created (see [Adapters § Construction](./spec/adapters.md#construction)). A new store's `_config` holds `ownerEntityId` alone. Every permission check consults `ownerEntityId`, so each adapter reads it at open and exposes it as `adapter.ownerEntityId` (and `stack.ownerEntityId`), following the one write that changes it; the API adapter reads it from the discovery endpoint (`GET /.well-known/stack`).

**A field is `ownerEntityId` when it can only hold the owner, and `entityId` when it may hold any entity.** So `_config`'s content, the discovery response, every adapter, `Stack` and every `open()` say `ownerEntityId`, and a relationship target or a grantee says `entityId`. The owner has one name wherever it is the owner.

**`_config` is protected**, by `Stack` itself rather than any one adapter — the same layering as schema validation, so every adapter and `ScopedStack` (which delegates to `Stack`) inherit it automatically:

- **Addressable only by ID.** `get('_config')` works; a generic `query()` never returns it, regardless of filter — matching every other reserved-ID system record, but load-bearing here since `_config` is read at open and consulted by every permission check.
- **`ownerEntityId` is [immutable](./spec/data-model.md#immutable-fields) to every write verb.** Changing it re-anchors ownership of the whole stack, and identity is a DID: the field isn't a label, it's the key the stack answers to. So it moves only by [verified succession](./spec/identity.md#succeeding-the-owner): `succeed()` sets it to the new DID when the owner's own identity is succeeded, on the strength of a chain the old key and its successor key signed.
- **`rosterId` is the owner's to change.** It names the `_group` Record that is [the stack's own roster](./spec/identity.md#the-stacks-own-roster), or is absent when the stack has none. It is an ordinary field: `patchContent('_config', { rosterId })` sets or changes it and `{ rosterId: null }` clears it. A value naming no live `_group` in this stack is refused.
- **Writable only by the owner acting alone.** `ScopedStack` [fences every write](./spec/access-control.md#what-a-grant-covers) to `_config`, as it does a `_grant`.
- **Never deletable**, soft or purged. `delete('_config')` always throws `StackConflictError`: a soft-deleted config is unreadable through normal paths, and a purged one leaves nothing to reopen the stack against.

## Readonly inputs

**A parameter that takes data takes `DeepReadonly<T>`.** Every object or array parameter of the app-facing API (`StackClient`, `Stack`, `ScopedStack`, `Collection`) and of the adapter contract — a record, a schema, a query, an options object — is written `DeepReadonly<T>`, whatever `T` holds, so a value written `as const` is accepted as it is. A scalar parameter has nothing to make readonly and is written as it is. Inside the packages a parameter is wrapped where the values passing through it are readonly, and nowhere is that required for its own sake.

**`DeepReadonly<T>` is the one spelling of a readonly type,** in a parameter, a return, a constant or a shape. Lint refuses the `readonly` type operator, `Readonly<T>`, and `readonly` on a property, index signature or mapped type. A conditional type's `readonly (infer E)[]` is a pattern matching any list, not a type anything is given, so it is allowed.

**An object the callee calls is not data.** An adapter, a storage client or a signing credential is called, not read, so a parameter that holds one is not wrapped. `DeepReadonly` would make its own members readonly, which is not the caller's to promise. A function is likewise left as it is, wherever it sits.

**A shape is named once, with mutable lists.** `TypeSchema`, `StackRecord`, `AppManifest`, `Session` and the rest describe data as it is stored, passed and read back. None holds a readonly list, and none has a second, readonly name: its readonly form is `DeepReadonly<T>`. `DeepReadonly<T>` keeps a tuple's positions and leaves dates and byte arrays as they are: those are the values, besides plain objects and arrays, that records, options and delegations carry. A value the library freezes, such as a type handle or a migration, is typed `DeepReadonly<T>`, since writing to one throws.

**A callee that keeps what it was handed copies it.** Accepting a readonly value promises only that the callee won't change it, not that the caller won't. So a callee that holds an argument past the call, or hands it back typed as the caller's to change, copies it with `copy()`, exported from `@haverstack/core`, which returns `Owned<T>`: `T` with `readonly` removed at every depth. That covers an adapter ([Adapters § A store copies what crosses it](./spec/adapters.md#a-store-copies-what-crosses-it)), `Stack`'s cache of the Types its adapter holds, a subscription's options, an install plan's manifest, and the delegation chain a scoped view re-verifies on every operation. A callee that hands back part of an argument without copying it returns it as `DeepReadonly`, so the caller's view stays as readonly as what it passed. `copy()` recurses where `DeepReadonly` does, through arrays and plain objects, copies dates and byte arrays, and keeps a function as it is. An instance of any other class is kept as it is too: no stored shape holds one, and a class's state is its own to copy.

`ReadonlyRejecters<T>`, from `@haverstack/core/testing`, names the members of `T` with a parameter not written in its `DeepReadonly` form. It compares by identity, since the compiler ignores `readonly` on a property when assigning. A type test pins it to `never` for each interface above, for each adapter class (TypeScript checks method parameters bivariantly, so implementing a readonly interface does not make a mutable parameter an error), and for each module whose exported functions take only data. A module with a function that takes an object it calls is not pinned whole, because the check cannot tell that object's members from data.

## Open questions

- **Multi-stack patterns** — apps managing multiple stacks (personal + group stacks) will likely repeat common fan-out and merge patterns; a `StackWorkspace` abstraction is a likely future addition once real usage patterns emerge.
