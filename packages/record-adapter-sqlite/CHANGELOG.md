# @haverstack/record-adapter-sqlite

## 0.42.1

### Patch Changes

- [#549](https://github.com/haverstack/core/pull/549) [`a55f1e3`](https://github.com/haverstack/core/commit/a55f1e372cf01250505a6b6472439c64c4d0258d) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - The README now appears on npm for every package, and a release is refused if any package lacks one.

- [#547](https://github.com/haverstack/core/pull/547) [`4d25bb1`](https://github.com/haverstack/core/commit/4d25bb1f00e3a33454eaaa80ae82848da0aa0d0c) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - README: what the package stores, when to choose it, and how to open it and combine it with the other half of a stack's storage.

## 0.42.0

### Minor Changes

- [#535](https://github.com/haverstack/core/pull/535) [`2d6f6c4`](https://github.com/haverstack/core/commit/2d6f6c4711cdb904d4b8f9cdb342fb86e9ae84fa) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - Succeeding the stack owner's identity moves ownership. When the old DID is `_config.ownerEntityId`, `succeed()` sets it to the new DID, along with the grants, permission elements and roster entries naming the old one. The new DID's card becomes the owner card that `getOwnerEntity()` returns and `ownerProfile` adopts, the reserved owner DID is the new one, and sessions for the old DID lose owner standing at their next operation. Every other write still refuses to change `ownerEntityId`.

  An adapter's `ownerEntityId` now follows a `patchContent()` on `_config` that changes it, and the conformance suite checks that. `APIAdapter.succeed()` updates the adapter's `ownerEntityId` when it presents the owner's own succession.

  A client that pins a server with `APIAdapter`'s `ownerEntityId` option, or passes a plain-string `ownerEntityId` to a local adapter's `open()`, must update the DID it expects after the owner is succeeded, and gets `OwnerMismatchError` until it does.

- [#531](https://github.com/haverstack/core/pull/531) [`14b97a8`](https://github.com/haverstack/core/commit/14b97a832a6854e1238de3de94ec20498f15a6db) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - `succeed()` moves the old DID's authority to the new one. Grants, record-level permission elements and `_group` `member`/`admin` entries naming the old DID name the new one afterwards, as ordinary journalled writes; one the new DID already holds is not duplicated. Moves left undone by a failure are finished by calling `succeed()` again with the same chain.

  `createdBy`, `updatedBy`, journal actors and version snapshots keep the old DID. For access decisions the new DID counts as the author of what the old one wrote, and the old one no longer does: this covers `-own` actions, resharing, and downloading one's own upload.

  A `Reach`'s `authored` arm takes `subjectIds`, a list, in place of `subjectId`. An adapter implementing `queryReadable()` matches a Record whose `createdBy.subjectId` is any of them, and an empty list matches none.

### Patch Changes

- [#525](https://github.com/haverstack/core/pull/525) [`b086b67`](https://github.com/haverstack/core/commit/b086b67ac31099534e2d4bd3b7b1c179efcaffec) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - Source comments call the arrangement of a stack's SQLite database its "storage format", and the number naming it the "format version", as `docs/spec/portability.md` § The portable format defines them. No behavior changes.
- Updated dependencies [[`8c874e1`](https://github.com/haverstack/core/commit/8c874e16f1a73bfbcd8e3e91d2daf289d33a1b81), [`a6b9e2d`](https://github.com/haverstack/core/commit/a6b9e2dcca8a497db459d3b0356d791faf2b6a87), [`9a33fc9`](https://github.com/haverstack/core/commit/9a33fc97564ea426f5a9727a7b88c106640c6e24), [`0e9ab13`](https://github.com/haverstack/core/commit/0e9ab1303540f06e156bc04740a46cc11b198f05), [`08f0b8a`](https://github.com/haverstack/core/commit/08f0b8acadd40e1da11b7f3d57caa26406feb97c), [`05c9975`](https://github.com/haverstack/core/commit/05c99758ff7a86df60b8fc6010b0297f8c31d654), [`93359fb`](https://github.com/haverstack/core/commit/93359fb131afabed3a793ac18a6789849c40735a), [`2d6f6c4`](https://github.com/haverstack/core/commit/2d6f6c4711cdb904d4b8f9cdb342fb86e9ae84fa), [`0212878`](https://github.com/haverstack/core/commit/02128783e39bc16e311dfc96f582e114591428c9), [`7da5404`](https://github.com/haverstack/core/commit/7da5404d550a698625132ade681432091ecc03c8), [`c190558`](https://github.com/haverstack/core/commit/c190558980d96f312dd55d45098c715d49add89b), [`b086b67`](https://github.com/haverstack/core/commit/b086b67ac31099534e2d4bd3b7b1c179efcaffec), [`14b97a8`](https://github.com/haverstack/core/commit/14b97a832a6854e1238de3de94ec20498f15a6db), [`bd28628`](https://github.com/haverstack/core/commit/bd286286edffa0816a374ad2ebf751c9821fa49a), [`9bc052b`](https://github.com/haverstack/core/commit/9bc052b94c26d2eae2b9510fbd9d71f76c7f8d72)]:
  - @haverstack/core@0.50.0

## 0.41.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`d499fb1`](https://github.com/haverstack/core/commit/d499fb1aba8e968102eb6bd1bbd313ee6a75012e), [`24b9cd0`](https://github.com/haverstack/core/commit/24b9cd0caebedefbedb7bd85a939f54a341f68c9), [`017e382`](https://github.com/haverstack/core/commit/017e382e8cb06dcc4545bd854c27cbe7bb3e0604)]:
  - @haverstack/core@0.49.0

## 0.40.0

### Minor Changes

- [#512](https://github.com/haverstack/core/pull/512) [`4461d9f`](https://github.com/haverstack/core/commit/4461d9fae941d345f382df324ae2669d0d030ac4) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Every parameter of the app-facing API (`StackClient`, `Stack`, `ScopedStack`, `Collection`) and of the adapter contract now accepts its readonly form, at every depth, so a list written `as const` is accepted without a cast: a manifest's `types` and `requests`, a grant's `actions`, association and access edits, `create()`'s `associations` and `permissions`, typed content, query filters and a subscription's `kinds`. `issueDelegation()` and `validateChain()` in `@haverstack/ucan` do the same for a policy, its `meta` and a chain.

  The readonly form is the new exported `DeepReadonly<T>`, and every data parameter is written with it, options included. `ReadonlyTypeSchema` and `ReadonlyFieldDef` are removed; write `DeepReadonly<TypeSchema>`. Named shapes no longer spell `readonly`: `DefineTypeOptions.schema`, `StackOptions.migrations`, `ElementWriteOptions.expectSet`, `VerifiedDelegation`'s `families`, `verbs` and `cids`, `Session` and `DidCredential`'s `delegationChain`, `ucan`'s `ValidChain.delegations` are plain arrays, `ucan`'s `Delegation` is no longer `Readonly`, and `validateChain()` returns a copy of the chain it was given. `@haverstack/core/testing` exports `ReadonlyRejecters<T>`, which names the methods of `T` that refuse a readonly argument, for pinning an adapter class in a type test.

  What a callee keeps now shares no object with its caller. `MemoryAdapter` kept the arrays it was handed and returned its stored objects, so a caller's later change reached the store; the SQLite adapters returned the caller's own record from `createRecord()` and `importRecord()`; and `Stack` cached the schema object passed to `defineType()` and returned its cached Types from `getType()` and `listTypes()`. A subscription kept the caller's filter, and a scoped view from `asActor()` kept the caller's delegation chain, which it re-verifies on every operation. Each now copies what it keeps and what it returns with the new exported `copy()`, whose result type `Owned<T>` removes `readonly` at every depth, and the adapter conformance suite tests both directions.

  A value the library freezes is typed `DeepReadonly<T>`: `TypeHandle`, `Migration`, `MigrationBuilder` and `FieldOrigin`. `typeHandle()` takes its options as one inferred `DeepReadonly` object. `applyMergePatch()`, `isAuthorityAssociation()`, `listBlobs()` on `Stack`, `ScopedStack`, `MemoryAdapter` and `APIAdapter`, `Stack.verifyDelegationChain()`'s `expect`, and `@haverstack/ucan`'s `ChainOptions` and `didVerifier()` options now take `DeepReadonly` parameters too, and `applyMergePatch()` returns `DeepReadonly` content, since it shares the values it was handed. `capabilities`, `ownerEntityId` and `writers` on `StackClient` and `StackRecordAdapter` are no longer `readonly`. An install plan's `manifest` is a plain copy, no longer frozen: an approval applies a manifest only when its plan has the approved fingerprint. `copy()` keeps a function as it is rather than refusing it.

- [#502](https://github.com/haverstack/core/pull/502) [`cfd7a72`](https://github.com/haverstack/core/commit/cfd7a7209dd543adb69b2b06aadcc2995c6c542a) Thanks [@cuibonobo](https://github.com/cuibonobo)! - The handshake accepts a signed delegation. Servers list `ucan/dlg@1.0.0` in discovery's new `auth.delegations` and `POST /auth/token` takes `delegationChain`, a UCAN chain from a subject to the authenticating key, issuing a token that acts for that subject; a chain that fails to validate is the new `invalid_delegation` code. `APIAdapter` sends a credential's delegation, refuses a server that doesn't list that format, and refuses a session that ignored the chain. The SQLite token store keeps a delegated token's chain and returns it from `lookupToken()` and `listTokens()`; its `tokens` table gains a `delegation_chain` column. `supportsDelegation()` reads `auth.delegations` alone, since any key-proving method can carry a chain. New conformance fixtures pin the delegated handshake with real signatures.

### Patch Changes

- Updated dependencies [[`dcfbf02`](https://github.com/haverstack/core/commit/dcfbf02ac837ae3fcdcc3660b729cdf9ac9059a7), [`cfd7a72`](https://github.com/haverstack/core/commit/cfd7a7209dd543adb69b2b06aadcc2995c6c542a), [`31bf34f`](https://github.com/haverstack/core/commit/31bf34fd0474fb5a8b5d1676454e90cb0a8fa3af), [`0e71dfb`](https://github.com/haverstack/core/commit/0e71dfbcbb5ffa15c8dc328dbeaf6165b7f05e6a), [`4461d9f`](https://github.com/haverstack/core/commit/4461d9fae941d345f382df324ae2669d0d030ac4), [`dcfbf02`](https://github.com/haverstack/core/commit/dcfbf02ac837ae3fcdcc3660b729cdf9ac9059a7)]:
  - @haverstack/core@0.48.0

## 0.39.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`e75fd78`](https://github.com/haverstack/core/commit/e75fd787d653e0ef9257832121d3d5c7e90fdd35)]:
  - @haverstack/core@0.47.0

## 0.38.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`eeeaf69`](https://github.com/haverstack/core/commit/eeeaf694bac965db1756952919de1f2cbbf77f0a)]:
  - @haverstack/core@0.46.0

## 0.37.0

### Minor Changes

- [#482](https://github.com/haverstack/core/pull/482) [`fae64b4`](https://github.com/haverstack/core/commit/fae64b480a193eb71fbf7ebb56d3da11d56f9f2f) Thanks [@cuibonobo](https://github.com/cuibonobo)! - A hosted stack's owner can copy it out over the wire with `copyStack(host, create)`.
  - `head()`, an optional adapter method, says where a store's writes stand: the same string until anything is written, a different one after. A head read while a write is in flight matches no other. Every local adapter has one, counted by `trackWrites()` in `@haverstack/core/adapter`, which wraps each write method listed by the new `StoreWriteMethod` type; `combineAdapters()` and `LocalAdapter` combine both halves'.
  - `copyStack()` reads the source's head before and after, and refuses with `StackConflictError` if they differ. A source or target without `head()` is refused with `InvalidAdapterError`.
  - `listBlobs({ afterFileId?, limit? })` pages in `fileId` order on every blob adapter. `blobWindow()`, `FILE_ID_RE` and `assertFileId()` in `@haverstack/core/adapter` are shared by the blob adapters.
  - `GET /blobs` and `GET /head` serve the owner acting alone, advertised in discovery as `blobs: { list: true }` and `head: { read: true }`. `APIAdapter.listBlobs()` and `APIAdapter.head()` are present only when advertised. `@haverstack/wire-types` adds `WireBlobsResponse`, `WireHeadResponse`, `serializeBlobInfo()`, `supportsBlobListing()` and `supportsHead()`; `@haverstack/core/wire` adds `parseBlobsParams()`.
  - Every record adapter states `writers: 'owner' | 'shared'`, who writes its store. `Stack` reads it, not the presence of `subscribeChanges()`, to refuse scoping a shared stack, and refuses `subscribe()` with `StackBadRequestError` on a shared stack with no relay. `APIAdapter` is `'shared'`, and its `subscribeChanges()` is present only when discovery advertises a feed; `requestInstall()` likewise only when discovery advertises install requests. `APIAdapterCapabilityError` is removed.
  - Conformance fixtures for both endpoints and their discovery keys; the adapter conformance suites check that `head()`, where an adapter has one, moves on every write method and stands still across reads.

### Patch Changes

- Updated dependencies [[`fae64b4`](https://github.com/haverstack/core/commit/fae64b480a193eb71fbf7ebb56d3da11d56f9f2f)]:
  - @haverstack/core@0.45.0

## 0.36.0

### Minor Changes

- [#470](https://github.com/haverstack/core/pull/470) [`e0475d2`](https://github.com/haverstack/core/commit/e0475d2fdd09581310d819d3d2b5effe4191603c) Thanks [@cuibonobo](https://github.com/cuibonobo)! - The stack owner has one name wherever a field can only hold the owner: `ownerEntityId`.
  - `_config`'s content is `{ ownerEntityId, timezone }`, and `ConfigContent.entityId` is `ConfigContent.ownerEntityId`.
  - The discovery response (`GET /.well-known/stack`) carries `ownerEntityId` in place of `entityId`, in `DiscoveryResponse` and the discovery fixtures. The `_config` ownership-conflict fixture is `error-conflict-config-owner-change`.
  - Fields that may hold any entity, such as a relationship target or a grantee, keep `entityId`.

- [#470](https://github.com/haverstack/core/pull/470) [`b02e69c`](https://github.com/haverstack/core/commit/b02e69c4675e7397d2fca76c314261a9744053bf) Thanks [@cuibonobo](https://github.com/cuibonobo)! - A stack can be copied whole between adapters, authorship and history included.
  - `copyStack(from, create)` in `@haverstack/core/adapter` copies every Record, soft-deleted and unlisted ones too, with its versions and journal, plus every Type and every blob, into a new store `create` makes from the source's `_config` record and its history, and returns it open. `_config` travels as every Record does. Both ends must list their blobs, and the target must hold nothing yet, so `APIAdapter` cannot yet be copied from. Copying into a `LocalAdapter` store is an export; copying out of one is an import.
  - It writes through the new optional `StackRecordAdapter.importRecord(record, { versions, journal })`, which every local adapter implements and `APIAdapter` does not.
  - `StackIdentity`, `CreateStore`, `StoreSeed`, `newStoreSeed()` and `identityOf()` are exported beside it. Every adapter that creates stores takes a `seed` in place of `ownerEntityId` and `timezone`: the `_config` record, with its history, a new store is created holding. A seed only creates: storage already holding a store refuses it, and `NativeSQLiteRecordAdapter`/`LocalAdapter` take no `create` beside one. `MemoryAdapter` now holds a real `_config` record.
  - Every SQLite store names its layout in a one-row `format` table, and opening one in another layout throws the new `FormatMismatchError` (from `@haverstack/core/adapter`). A new store is written whole, tables included, in one transaction — a table of the same name already in the database fails the create — and a failed `NativeSQLiteRecordAdapter.open()` removes a file it created.
  - `OwnerMismatchError` reads `<where> is owned by "X", not "Y"`, and `copyStack()` throws it too.
  - `saveVersion()` is removed from the adapter contract: `importRecord()` is the one standalone history write.
  - `@haverstack/adapter-conformance` checks `importRecord()` in the record suite and adds `runCopyConformance()`, which holds a full adapter to both halves of a copy.

- [#477](https://github.com/haverstack/core/pull/477) [`2169cff`](https://github.com/haverstack/core/commit/2169cff10f9c30bc44966c8ce90f5394cf50620d) Thanks [@cuibonobo](https://github.com/cuibonobo)! - A time value carries what it means: a `date`'s form says whether it is a moment, a calendar day or a wall-clock reading (see docs/spec/data-model.md § Types). Nothing reads a stack-wide timezone, so `_config` holds only `{ ownerEntityId }`.
  - `timezone` is removed from `ConfigContent` and the `_config@1` schema, from every adapter's `open()` options, from `stack.timezone` and `StackRecordAdapter` and every adapter that exposed it, and from the discovery response (`DiscoveryResponse` and the discovery fixtures; `discovery-omits-absent-timezone` is removed).
  - `StackIdentity` and `identityOf()` are removed: `ConfigContent` is what an adapter holds, and `newStoreSeed()` stores the one it is given whole.

### Patch Changes

- Updated dependencies [[`f1985fd`](https://github.com/haverstack/core/commit/f1985fdf6af7308c8f6f49e44ae5d06e911177df), [`c4ed857`](https://github.com/haverstack/core/commit/c4ed857a27ee0faea99b425afded4e4bae70e389), [`e0475d2`](https://github.com/haverstack/core/commit/e0475d2fdd09581310d819d3d2b5effe4191603c), [`b02e69c`](https://github.com/haverstack/core/commit/b02e69c4675e7397d2fca76c314261a9744053bf), [`7f3d108`](https://github.com/haverstack/core/commit/7f3d108100dbb7a358fdc8d1bb6e3edb2455ec45), [`2169cff`](https://github.com/haverstack/core/commit/2169cff10f9c30bc44966c8ce90f5394cf50620d)]:
  - @haverstack/core@0.44.0

## 0.35.0

### Minor Changes

- [#457](https://github.com/haverstack/core/pull/457) [`29041aa`](https://github.com/haverstack/core/commit/29041aad7002ab5dc5b89ee306aaf6b39c102d55) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Aspect writes (`setParent`, `setUnlisted`, `editAssociations`, `setAssociations`, `editAccess`, `setAccess`) never land on a record soft-deleted after `Stack` read it; such a write is now refused with `409`. `StackRecordAdapter`'s six aspect writes refuse a soft-deleted record inside the write, before `ifVersion` and `expectSet`, with the `StackConflictError` that `softDeletedRefusal()`, exported from `@haverstack/core/adapter`, builds.

- [#454](https://github.com/haverstack/core/pull/454) [`73ed256`](https://github.com/haverstack/core/commit/73ed2566ebff1c32b32b6d24fef8d76344890dca) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Association and permission writes are a compare-and-swap on the set they read, so concurrent edits can no longer leave a `_group` with no admin or a grantee holding `write` without `read`. `editAssociations`, `setAssociations`, `editAccess` and `setAccess` on `StackRecordAdapter` take an `expectSet` option (`ElementWriteOptions`) and throw `ElementSetMovedError` when the stored set differs; `Stack` re-reads and re-checks on that error alone, until the write lands or a rule refuses it, and its journal delta is now computed against the set the write replaced. `ElementSetMovedError` and `sameAssociationSet` are exported from `@haverstack/core/adapter` for adapters to compare with.

- [#467](https://github.com/haverstack/core/pull/467) [`b263486`](https://github.com/haverstack/core/commit/b263486c238257dac15be43e7bae68d4f110d062) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `filter.baseId` is a condition every adapter matches, like `typeId`: a record matches when its `typeId` with the `@version` suffix stripped equals one of the values. `Stack` no longer resolves it to a `typeId` set against registered Types before the adapter call, so `queryRecords()` and `queryReadable()` receive it as given, and `AdapterFilter` is removed — `AdapterQuery` takes a plain `RecordFilter`. `MemoryAdapter` and the SQLite adapters match it; the SQLite ones as a `type_id` range, so the index still serves it. The conformance suite holds every adapter to it, including that a family never matches one that only shares its prefix.

  It travels on the wire like any other key: `?baseId=` on `GET /records` (repeatable, as on `GET /changes`) and `filter.baseId` in a `POST /records/query` body. The parsers decode it instead of refusing it, `APIAdapter` sends it, and `assertQueryTravels()` refuses only `presentAt`. A new fixture, `query-by-type-family`, pins the encoding.

  Every other family an adapter is handed is matched the same way:
  - A `Reach` is over families: `fence`, `within.baseIds` and `within.authored.baseIds` (renamed from `types`) hold `BaseId`s, and `queryReadable()` receives the reach as `ScopedStack` built it. `Reach` no longer takes a type parameter, and `inReach(record, reach)` matches by the record's family.
  - `deleteUnreferencedAttachmentRecords(fileId, metadataBaseId)` takes the `_attachment` family rather than its registered versions.

  `includeUnlisted` moves from `SubscribeOptions` into `ChangeFilter`, so a subscription writes `subscribe(handler, { filter: { includeUnlisted: true } })` as a query writes `filter.includeUnlisted`. `?includeUnlisted=` on `GET /changes` is unchanged; `parseChangeParams()` returns it as `filter.includeUnlisted`, and `ParsedChangeParams` no longer has an `includeUnlisted` field.

- [#464](https://github.com/haverstack/core/pull/464) [`18608e5`](https://github.com/haverstack/core/commit/18608e50a8c77288f6c235f006de87193b9bea52) Thanks [@cuibonobo](https://github.com/cuibonobo)! - A SQLite statement's text and bound parameters no longer grow with a query's size. Every caller-sized part of a query binds as one table of rows: lists, permission sets, `sort.contentFieldByType`'s entries, and the content conditions — every `filter.content` and `filter.contentPresent` key and every `filter.contentByType` arm — whose paths one recursive walk per condition resolves. Durable Object SQLite no longer fails a query with `too many SQL variables` or `statement too long`, however many per-Type keys or content conditions it carries.

  `filter.contentByType` and `sort.contentFieldByType` are now booleans, like `filter.contentPresent`: a per-Type shape holds any number of keys, as every other part of a query does, and a server bounds what one costs it by its query deadline. A collection facing `false` queries its handle's version alone and reports the rest as `skipped`, as it did at a cap of `0`; partial narrowing to the newest versions that fit is gone. `normalizeCapabilities()` reads both as `true` only when stated, and now reads `filter.contentPresent` as `false` beside `filter.content: 'none'`, as it reads both per-Type flags.

  A content filter value now matches only a value of its own JSON type in the SQLite adapters, as `===` does: `true` no longer matches `1`. A content filter path may be 33 segments, the depth that reaches the deepest value a write accepts. The conformance suite holds every adapter to both, and to a multi-valued path satisfying both `contentPresent` and a `null` filter.

- [#451](https://github.com/haverstack/core/pull/451) [`f810209`](https://github.com/haverstack/core/commit/f8102090ae6ccf2cc971c901c6258a83c0c51afe) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Every aspect of a record has one narrow write verb, so no call can change more than its caller means to. `mutate()` and its change set are removed: content is written with `patchContent()`, containment with `setParent(id, parentId | null)`, listing with `setUnlisted(id, boolean)`, associations with `editAssociations()` or `setAssociations()`, and permissions with `editAccess()` or `setAccess()`. `edit*` applies a list of `add`/`remove` edits; `set*` replaces the whole set. `associate()`, `dissociate()`, `grantAccess()` and `revokeAccess()` are removed in favour of the `edit*` verbs, and `amendAssociations()`/`amendAccess()` are renamed to them. `deleteAndReturn()` is removed: `delete()` always returns `{ record, referencedFileIds }`.

  Every write accepts `ifVersion` and always checks it, including the writes that never bump `version`, so a publish can fence `setAccess()` and `setUnlisted()` to the content it reviewed.

  `StackRecordAdapter` narrows to match: `mutateRecord()` and `amendAssociations()` are replaced by `patchContent()`, `setParent()`, `setUnlisted()`, `editAssociations()`, `setAssociations()`, `editAccess()` and `setAccess()`, each taking `ifVersion`. `BumpVersionOptions`, `RecordChangeSet`, `assertOneSurface()`, `partitionAssociations()` and `AUTHORITY_ASSOCIATION_KINDS` are removed. SQLite adapters store permissions in a `permissions` table of their own.

  On the wire, `PATCH /records/:id` is replaced by `PATCH /records/:id/content` (a bare patch body), `PUT /records/:id/parent` and `PUT /records/:id/unlisted`; `PUT /records/:id/associations` and `PUT /records/:id/permissions` replace a set; `PATCH /entity` becomes `PATCH /entity/content`. Every write endpoint reads and checks `If-Match`. `changesFromWireBody()` and `parseEntityPatchBody()` are replaced by `parseContentPatchBody()`, `parseParentBody()`, `parseUnlistedBody()`, `parseAssociationsBody()` and `parsePermissionsBody()`.

- [#461](https://github.com/haverstack/core/pull/461) [`e707ca6`](https://github.com/haverstack/core/commit/e707ca6d3d68c34a26015f507228c7549d5844e7) Thanks [@cuibonobo](https://github.com/cuibonobo)! - State what a scoped requester may do as a `Reach` per verb — `create`, `read`, `update`, `delete` — and answer every grant- and permission-based gate from it: a type fence for a delegated principal, and within it the types reached whole, the types reached where the subject authored, and the permission-element sets that carry the verb, a `write` beside its grantee's `read` or `anyone`. `get()`, refusals and the change feed ask the read reach of one record, write gates ask the update or delete reach, `create()` asks the create reach of the record it would make, and `query()` hands the read reach to the adapter's new `queryReadable(query, reach)`, which matches it as one more condition — so pages, cursors and whether a cursor comes back are decided among readable records alone, and a cursor never names a record the requester cannot read. A requester's grants, rosters and reaches are each read at most once per operation, and a subscription holds them until a `_grant` or `_group` event clears them. `asEntity()`/`asActor()` refuse with `ScopeUnavailableError` — replacing `RelayScopeError` — over a stack whose adapter lacks `queryReadable()` or relays changes. `MemoryAdapter`, the SQLite adapters and `LocalAdapter` implement it; `inReach()` in `@haverstack/core/adapter` is the reference predicate, and the conformance suite holds adapters to it. The SQLite adapters bind every list a query carries — a filter's type, app and author lists, its tags, and every list in a reach — as one JSON parameter, so neither a reach nor a filter list of any length runs into Durable Object SQLite's 100-parameter cap. `MemoryAdapter`'s cursor names the last record a page held rather than an offset, so a page resumes after it however the matched set moved, as the SQL adapters' cursors do.

### Patch Changes

- [#465](https://github.com/haverstack/core/pull/465) [`ffc1b1a`](https://github.com/haverstack/core/commit/ffc1b1a17d3cae8878a44a61603480e5fd4568f7) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `Stack` resolves every query default before an adapter sees the query: the sort (`createdAt`, newest first, when none is named), its direction, and the page size (50, capped at 1000). `queryRecords()` and `queryReadable()` take an `AdapterQuery` whose `sort` and `limit` are always present, built by `resolveQuery()`, which `@haverstack/core/adapter` exports beside `AdapterQuery` and `AdapterSort`. No adapter carries a default of its own, and `APIAdapter` always sends the sort, direction and limit.

  `createdAt` is the floor of `sort.fields`: every adapter orders by it, and `normalizeCapabilities()` reads it into any list a server declares. The conformance suite checks that an adapter declares it.

  Every query entry point runs two checks, both exported from `@haverstack/core/adapter`: `resolveQuery()` for the query's shape, and `assertQueryCapabilities(query, capabilities)` for its filter and sort together. `assertSortCapability` is no longer exported. A sort must name exactly one of `field`, `contentField` or `contentFieldByType`, so a `direction` alone, in process or as `?direction=` on the wire, is refused.

  Every `limit` — on `query()`, `getVersions()` and `getJournal()` — is a positive integer, and anything else is refused with `StackBadRequestError` by `Stack`. A journal `limit` of 0 is now refused. The wire parsers decode shape only and leave the range to `Stack`: `parseQueryBody()` decodes a numeric `limit` as given, and `parsePositiveInt` is renamed `parseUnsignedInt`, since it always accepted 0.

  `APIAdapter.queryRecords()` trusts the query it is given. `Stack` has already checked it against `APIAdapter`'s capabilities, so a query the server cannot answer is refused with the same `StackBadRequestError`, naming the capability, that any adapter's would get, and still before a request is sent. `APIAdapterCapabilityError` now covers only the endpoints discovery advertises beside `capabilities` (`'changes'` and `'installs'`), and `@haverstack/adapter-api` no longer re-exports `MissingCapability`. `AdapterQuery` carries no `presentAt`, which `Stack` applies itself. `resolveQuery()` takes a `PlainQuery`, the same shape `parseQueryParams()` and `parseQueryBody()` now return.

- Updated dependencies [[`29041aa`](https://github.com/haverstack/core/commit/29041aad7002ab5dc5b89ee306aaf6b39c102d55), [`73ed256`](https://github.com/haverstack/core/commit/73ed2566ebff1c32b32b6d24fef8d76344890dca), [`b263486`](https://github.com/haverstack/core/commit/b263486c238257dac15be43e7bae68d4f110d062), [`52f9486`](https://github.com/haverstack/core/commit/52f9486d9e5a0a7c6a6c6235e4336223e4c90cfa), [`18608e5`](https://github.com/haverstack/core/commit/18608e50a8c77288f6c235f006de87193b9bea52), [`f810209`](https://github.com/haverstack/core/commit/f8102090ae6ccf2cc971c901c6258a83c0c51afe), [`70e8c6a`](https://github.com/haverstack/core/commit/70e8c6a4886f84f57498100df28eb8a7b6e91b99), [`ffc1b1a`](https://github.com/haverstack/core/commit/ffc1b1a17d3cae8878a44a61603480e5fd4568f7), [`03a6199`](https://github.com/haverstack/core/commit/03a619915d042753a6cd5c2e1801e75677f99595), [`e707ca6`](https://github.com/haverstack/core/commit/e707ca6d3d68c34a26015f507228c7549d5844e7)]:
  - @haverstack/core@0.43.0

## 0.34.0

### Minor Changes

- [#449](https://github.com/haverstack/core/pull/449) [`a40cee0`](https://github.com/haverstack/core/commit/a40cee01aaaf37baf95be802f266ff1ee6ce320d) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Migrations are declared steps. `migration(from, to, steps)` takes a list built from `rename`, `map`, `add`, `drop` and `derive`, replacing the function form, and checks the list against both handles' schemas when it runs: a step naming a field that is not there, a carried field the target would refuse, or a required field nothing produces throws `StackMigrationError`. `Migration` carries its `steps`.

  A collection's content filter or sort now spans the older versions its migrations translate it to, rather than only the handle's version. A key across a `rename` or `add` translates; one across a `derive`, or a sort across a `map`, narrows that version and sets `skipped.older` as before. Two query shapes carry it, each gated by a new capability that is a cap on keys: `filter.contentByType` (a content predicate per `typeId`, never beside `content` or `contentPresent`) and `sort.contentFieldByType` (a sort field or a reduced constant per `typeId`). `StackCapabilities` gains `filter.contentByType` and `sort.contentFieldByType`; local adapters declare 64, and `normalizeCapabilities()` reads an absent or malformed cap as 0. `parseQueryBody()` accepts both shapes. Conformance fixtures pin both shapes and their 400s, and the adapter conformance suite checks them.

### Patch Changes

- [#445](https://github.com/haverstack/core/pull/445) [`d8ef10d`](https://github.com/haverstack/core/commit/d8ef10d10ca670f5a26323c369b1966556091a09) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `filter.search` no longer drops a `NOT` written inside a quoted phrase: `"cats (not dogs"` searches for the phrase as typed.

- [#436](https://github.com/haverstack/core/pull/436) [`90d800a`](https://github.com/haverstack/core/commit/90d800a8e86c079855a17627582f015186ffe081) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `StackRecordAdapter.subscribeChanges()` takes `SubscribeOptions`, the same options a subscriber passes to `subscribe()`. `SubscribeChangesOptions` is gone from `@haverstack/core/adapter`; it had the same fields, and `Stack` already forwarded every one of them, the subscriber's own `onError` included. A new `MutateOptions` type in `@haverstack/core/adapter` names the options every version-bumping adapter mutation takes. `GrantContent` and `InstallRequest` are now derived from `TypeGrant`.

- [#445](https://github.com/haverstack/core/pull/445) [`dd7cba0`](https://github.com/haverstack/core/commit/dd7cba03facde763d23819a92fa0873861775c91) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Concurrent writes to one record no longer lose updates: `mutateRecord`, `restoreVersion` and `commitMigration` read and check the record inside the transaction that writes it, so a content patch applies to the content as it stands rather than to an earlier read.

- [#445](https://github.com/haverstack/core/pull/445) [`af5bc5c`](https://github.com/haverstack/core/commit/af5bc5cc3c49de7ad0ed19cdade4acd646c5af05) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Remove redundant code from the bundled SQLite record logic: unused barrel exports, local aliases of core's native sort fields, and repeated not-found/version-read/row-hydration code.

- [#445](https://github.com/haverstack/core/pull/445) [`2d9da43`](https://github.com/haverstack/core/commit/2d9da432994d7cbf7c9cb09057d8b88a8636b655) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Internal restructure of the bundled SQLite record logic: the full-text and content indexes move into their own module. No behavior change.
- Updated dependencies [[`7d30040`](https://github.com/haverstack/core/commit/7d30040c4b61b8e5881604d0c042fec9c7e45122), [`98401c0`](https://github.com/haverstack/core/commit/98401c0a1a8b86fd2bfec74072ca3c3504320b66), [`a40cee0`](https://github.com/haverstack/core/commit/a40cee01aaaf37baf95be802f266ff1ee6ce320d), [`fdca4ca`](https://github.com/haverstack/core/commit/fdca4ca25760b19a79bc660404ebf95cf9c9048b), [`c427f43`](https://github.com/haverstack/core/commit/c427f435620c5766121723a54516f5a68df63561), [`90d800a`](https://github.com/haverstack/core/commit/90d800a8e86c079855a17627582f015186ffe081), [`7d30040`](https://github.com/haverstack/core/commit/7d30040c4b61b8e5881604d0c042fec9c7e45122), [`da5148b`](https://github.com/haverstack/core/commit/da5148bdb3e25e770e947df0c4c2af5b2a6f0f44), [`44fc3f6`](https://github.com/haverstack/core/commit/44fc3f645839c3a5a5eef3463826dcc0098bf089), [`d0b7950`](https://github.com/haverstack/core/commit/d0b795047ec9f8920a717a075f091cfa2462dc66), [`f616aaa`](https://github.com/haverstack/core/commit/f616aaa741c97fe1de1cfb262081e1f378082051), [`9b4adef`](https://github.com/haverstack/core/commit/9b4adef9bbb205ef27c161724dd2fe863254ffd2), [`89e0a07`](https://github.com/haverstack/core/commit/89e0a07b03ade71449cd20b7ad0333761c39a41f), [`55c33ba`](https://github.com/haverstack/core/commit/55c33ba3c0a55ec01796bce8b633fbad4a79cf76)]:
  - @haverstack/core@0.42.0

## 0.33.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`6782ac9`](https://github.com/haverstack/core/commit/6782ac9a5c4e9211d979011f6a5eb46068768760), [`de4e587`](https://github.com/haverstack/core/commit/de4e587155f36cf077f47311b2677905211ee062), [`8049dd0`](https://github.com/haverstack/core/commit/8049dd0fda562d9e491e375613e2378fc93a63a8), [`ef500b8`](https://github.com/haverstack/core/commit/ef500b8cc0ffde261ae1294ac54f8a64bd9428d3)]:
  - @haverstack/core@0.41.0

## 0.32.0

### Minor Changes

- [#390](https://github.com/haverstack/core/pull/390) [`a23b58b`](https://github.com/haverstack/core/commit/a23b58bf2cb911bb094dcfa9533c57454f06ca24) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `StackRecordAdapter.associate()` and `dissociate()` are replaced by `amendAssociations(id, changes, opts?)`, which applies a list of `AssociationEdit` as one write. `POST /records/:id/associations` and `/permissions` take `{ changes }` and the `/delete` sub-paths are removed. `parseAssociationEditsBody()` and `assertOneSurface()` are exported from `@haverstack/core`.

- [#383](https://github.com/haverstack/core/pull/383) [`bef7f3e`](https://github.com/haverstack/core/commit/bef7f3eaed7f034c744f6c4c95086c244ddac80d) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `getVersions()` takes an optional `VersionsQuery` (`beforeVersion`, `limit`) and pages newest first, in the shape of `getJournal()`'s `JournalQuery`; omitting both reads every version. `GET /records/:id/versions` takes `?limit=` and `?beforeVersion=` and answers `{ versions, cursor }`, with `parseVersionsParams()` in `@haverstack/core/wire` to decode them. `APIAdapter` follows `cursor` to the end when no `limit` is given.

- [#382](https://github.com/haverstack/core/pull/382) [`abed267`](https://github.com/haverstack/core/commit/abed2670c3a9017d21f23b4b6a31bde7cd3cde8a) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Rename the change kind `deleted` to `removed`. It names what a subscriber does with its copy, and covers both a soft delete and an unlist; `ops` still says which. The set stays `created`, `changed`, `removed`, `purged`, and the `?kind=` filter and journal `kind` column take the new value.

- [#380](https://github.com/haverstack/core/pull/380) [`dba0895`](https://github.com/haverstack/core/commit/dba0895678fefe80452b20ecfd14215e65a10736) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Open every identity-holding adapter with a single async `open()`. `NativeSQLiteRecordAdapter` and `LocalAdapter` replace `initialize()`/`open()`/`openOrInitialize()` with `open({ path, create?, ownerEntityId?, … })`, where `create` is `'never'` (default), `'ifMissing'` or `'exclusive'`. `DoSQLiteRecordAdapter.openOrInitialize()` is now `open()`. `APIAdapter`'s `expectedOwnerEntityId` option is renamed `ownerEntityId`. A plain-string `ownerEntityId` is checked against an existing store on every adapter, and a mismatch throws the new `OwnerMismatchError` from `@haverstack/core/adapter`, replacing `LocalAdapterOwnerMismatchError` and `APIAdapterOwnerMismatchError`. `MemoryAdapter` and `IncapableMemoryAdapter` (`@haverstack/core/testing`) are opened with `await X.open({ ownerEntityId })`; `ownerEntityId` is required.

### Patch Changes

- [#384](https://github.com/haverstack/core/pull/384) [`d122a0a`](https://github.com/haverstack/core/commit/d122a0ad5f66bac3267f46a651f0122bb96e09e5) Thanks [@cuibonobo](https://github.com/cuibonobo)! - A sort that names a field now defaults to ascending, native or content field alike, as `ORDER BY` does; a query with no sort still returns `createdAt`, newest first. `Stack.query()` resolves both defaults before an adapter sees the query, so `queryRecords()` always receives an explicit `direction`. `listTypeGrants()` states its newest-first order rather than inheriting it.
- Updated dependencies [[`a23b58b`](https://github.com/haverstack/core/commit/a23b58bf2cb911bb094dcfa9533c57454f06ca24), [`20f636a`](https://github.com/haverstack/core/commit/20f636abf14ff485e1c493707e1e1e35a051d07b), [`fb55e1f`](https://github.com/haverstack/core/commit/fb55e1fb992f106d42239b295cf9ba93b2b2c81b), [`cb9643a`](https://github.com/haverstack/core/commit/cb9643a48c4ed8357cd1c2b2c90aeabbc36245aa), [`a1bea0e`](https://github.com/haverstack/core/commit/a1bea0e9ee2a420b238cbaa5592ec88c35976ca4), [`c5da1f5`](https://github.com/haverstack/core/commit/c5da1f53bddfcf8f68cabb10a9d2df48104c8d71), [`38e7e9a`](https://github.com/haverstack/core/commit/38e7e9a852b69871ef591cea6506ed0d42b9839d), [`090b27c`](https://github.com/haverstack/core/commit/090b27c1e88aa24b151073b0e1eb95c881f94ce1), [`1963d5d`](https://github.com/haverstack/core/commit/1963d5da5d5d268768641b18f2f66bc50cc29a11), [`bef7f3e`](https://github.com/haverstack/core/commit/bef7f3eaed7f034c744f6c4c95086c244ddac80d), [`1568139`](https://github.com/haverstack/core/commit/15681396bd7e8c40f8fe7c4674dc25bd34ae64d4), [`9326323`](https://github.com/haverstack/core/commit/9326323f9a0546deedafe21db09cbaee32e5f77e), [`abed267`](https://github.com/haverstack/core/commit/abed2670c3a9017d21f23b4b6a31bde7cd3cde8a), [`dba0895`](https://github.com/haverstack/core/commit/dba0895678fefe80452b20ecfd14215e65a10736), [`d122a0a`](https://github.com/haverstack/core/commit/d122a0ad5f66bac3267f46a651f0122bb96e09e5), [`a4f7b74`](https://github.com/haverstack/core/commit/a4f7b74849941e5b84d062879090e46359aad827), [`721cbe3`](https://github.com/haverstack/core/commit/721cbe326806e64ead903fddd6034658b6e5d7f8), [`22a33cb`](https://github.com/haverstack/core/commit/22a33cbf42e80f2311090ae67341607c7f4d976e), [`9e33c53`](https://github.com/haverstack/core/commit/9e33c53e6fb963c62ba36161acedeedea32167ab), [`5813d84`](https://github.com/haverstack/core/commit/5813d84e8a909254875e67de22e157ed11efb070)]:
  - @haverstack/core@0.40.0

## 0.31.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`a431168`](https://github.com/haverstack/core/commit/a43116869768b7f6e7f7a7bb9712d6821d831498), [`4a3bc8e`](https://github.com/haverstack/core/commit/4a3bc8e86f69296ce18413e2225e6f35557a3b1c)]:
  - @haverstack/core@0.39.0

## 0.30.0

### Minor Changes

- [#328](https://github.com/haverstack/core/pull/328) [`ce4ac6d`](https://github.com/haverstack/core/commit/ce4ac6da617549745aee4b7ccc1aacad3d8007b7) Thanks [@cuibonobo](https://github.com/cuibonobo)! - "Who did this, and through which principal" is one `Actor` type — `{ subjectId, principalId? }` — everywhere it appears. `StackRecord` and `RecordVersion` carry `createdBy: Actor` (replacing `entityId` + `principalId`) and `updatedBy: Actor` (replacing `updatedBy` + `updatedVia`), on the wire as in memory. `ChangeActor` is `Actor & { appId? }`, `TokenSession` is an `Actor` with `principalId` always set, and `ActorOptions` is `{ actor?: Actor }`. `RecordFilter.createdBy` and `ChangeFilter.createdBy` replace the author filters (query params `createdBySubject` / `createdByPrincipal`). `Stack.asActor(actor)` replaces `forSession()` and `asEntity()`'s `onBehalfOf` option, and `StackTokenStore.createToken()` takes an `Actor`. The SQLite `versions` table gains a `principal_id` column so a snapshot keeps its author's principal.

- [#347](https://github.com/haverstack/core/pull/347) [`cd467d9`](https://github.com/haverstack/core/commit/cd467d90cab977001bc4b097f9291c6c49fae226) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Align the adapter vocabulary with the client's.
  - The version precondition is `ifVersion` on both sides of the `Stack`/adapter boundary: `StackRecordAdapter` methods take the root export `IfVersionOptions` (`{ ifVersion?: number }`), and `ExpectedVersionOptions` is removed. `StackVersionConflictError.expectedVersion` and the wire payload are unchanged.
  - Capabilities have one name: `AdapterCapabilities` (from `@haverstack/core/adapter`) and its root alias `StackFeatures` are replaced by `StackCapabilities`, exported from the root, and `Stack.features`, `ScopedStack.features` and `StackClient.features` are renamed `capabilities`.
  - `StackBlobAdapter` methods are renamed `putBlob`, `getBlob`, `deleteBlob` and `listBlobs`, and `BlobFileInfo` is renamed `BlobInfo`, so "attachment" names only the record-backed `Stack` operation. `putAttachmentWithMetadata` keeps its name. The blob conformance suite's `listFiles` option is renamed `listBlobs`.

- [#351](https://github.com/haverstack/core/pull/351) [`2f12d0a`](https://github.com/haverstack/core/commit/2f12d0a6ed6adab7d04cf858f566bad18826cdc9) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Final consistency pass over the public API.
  - `collectAttachmentGarbage()` reports `deletedFileIds: FileId[]`, matching `DeleteResult.referencedFileIds`, instead of `deleted: string[]`.
  - `RecordChange.associationsAdded`/`associationsRemoved` (and their wire counterparts) are typed `DataAssociation[]`, matching what the feed has always carried: permission moves are announced by the `reshare` op, never in these lists.
  - `CreateRecordOptions.id`/`parentId` and `RecordChangeSet.parentId` are typed `RecordId`.
  - The stack owner is named `ownerEntityId` wherever an adapter is created, matching the `ownerEntityId` it then exposes: `LocalAdapter.initialize()`/`openOrInitialize()`, `NativeSQLiteRecordAdapter.initialize()` and `DoSQLiteRecordAdapter.openOrInitialize()` take `ownerEntityId` instead of `entityId`, and `APIAdapter.open()` takes `expectedOwnerEntityId` instead of `expectedOwner`.
  - `DoSQLiteRecordAdapter.create()` is `openOrInitialize()`, the name `LocalAdapter` uses for the same reattach-or-create behavior.
  - Adapter option types are named `<Class><Method>Options`: `LocalAdapterInitializeOptions`, `LocalAdapterOpenOptions`, `LocalAdapterOpenOrInitializeOptions`, `NativeSQLiteRecordAdapterInitializeOptions`, `NativeSQLiteRecordAdapterOpenOptions`, `DoSQLiteRecordAdapterOpenOrInitializeOptions` and `NativeTokenStoreOpenOptions`.

- [#343](https://github.com/haverstack/core/pull/343) [`83ded9c`](https://github.com/haverstack/core/commit/83ded9c2274d5e1ca29e8de4fa714a9da5eff2d1) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Rename `StackQueryError` to `StackBadRequestError`, matching its wire code `bad_request`. It is thrown for any malformed request — bad record IDs, empty change sets, malformed TypeIds, unknown types, unusable `since` cursors, and every `./wire` parser — not only queries. The wire code and HTTP status are unchanged.

- [#350](https://github.com/haverstack/core/pull/350) [`987d533`](https://github.com/haverstack/core/commit/987d53303099fc9478a5f6708651c8a898c3008d) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Make every `ChangeOp` a verb and spell permanent deletion one way. The record-level ACL op `'permissions'` is now `'reshare'`. Permanent deletion is `purge` everywhere: `delete(id, { purge: true })` (was `{ hard: true }`), `deleteRecord(id, { purge: true })` on every adapter, `DELETE /records/:id?purge=true` on the wire (was `?hard=true`), and the op `'purge'` (was `'hard-delete'`), matching the existing `'purged'` kind.

### Patch Changes

- [#351](https://github.com/haverstack/core/pull/351) [`546e28c`](https://github.com/haverstack/core/commit/546e28cf1d78f3a088d7962272a7d3bd70a9ff62) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Follow-ups to the API consistency pass.
  - The `Stack` prefix is reserved for the `StackError` taxonomy. The local errors outside it are renamed: `StackClosedError` → `UseAfterCloseError` and `StackRelayScopeError` → `RelayScopeError`.
  - Every `@haverstack/core` export has exactly one entry point. `StackAdapter` moves from the root to `@haverstack/core/adapter`, beside its record and blob halves; `TokenSession` moves from the root to `@haverstack/core/wire`, beside `StackTokenStore` and `TokenInfo`; `ContentFilterReach` and `MissingCapability` are no longer exported from `@haverstack/core/adapter`, only the root; and `@haverstack/core/wire` no longer re-exports the root's errors (`StackValidationError`, and `StackQueryError` under its new name `StackBadRequestError`).
  - `LocalAdapter.openOrInitialize()` throws `LocalAdapterOwnerMismatchError` (with `expectedOwnerEntityId`, `actualOwnerEntityId` and `path`) on an owner mismatch, and releases the database lock before throwing. `APIAdapterOwnerMismatchError`'s `expectedOwner`/`actualOwner` fields are now `expectedOwnerEntityId`/`actualOwnerEntityId`, matching.
  - `DiskBlobAdapter` takes an options object, `new DiskBlobAdapter({ dir })`, like `S3BlobAdapter`.

- [#348](https://github.com/haverstack/core/pull/348) [`147bbdf`](https://github.com/haverstack/core/commit/147bbdf8e8ce50c5865875b0c56e410fee01994f) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Replace the `hasAttachment` and `attachmentFileId` filters with `attachment: { label?, fileId? }`, shaped like `relatedTo`: at least one half is required, and both halves together match a single association. The wider "does this record reference the file" question — attachment associations plus top-level `file-ref` fields, used by `deleteAttachment()` and garbage collection — moves to `referencesFileId`. On the wire, `GET /records` takes `attachmentLabel`, `attachmentFileId` and `referencesFileId`. `assertValidRelatedTo` becomes `assertValidAssociationFilters(filter)`, which also refuses an empty `attachment` filter.

- [#349](https://github.com/haverstack/core/pull/349) [`ad14212`](https://github.com/haverstack/core/commit/ad142122b11c74aee921e61441691c1914425ed2) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Rename the change feed's resume cursor from `seq` to `cursor`, so it no longer shares a name with the journal's per-record `seq`. `RecordChange.seq` is now `RecordChange.cursor`, the `ready` frame carries `{"cursor": …}`, and `isValidSeq()` is now `isValidCursor()`. The journal window's exclusive bound `JournalQuery.sinceSeq` (and the `?sinceSeq=` query param) is now `afterSeq`.

- [#326](https://github.com/haverstack/core/pull/326) [`4caed17`](https://github.com/haverstack/core/commit/4caed174a242fac5698018a63762a53f9b642ff6) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Record-level permission grantees now discriminate on `kind` instead of `scope`, matching type-level grant grantees: `{ kind: 'entity', entityId }` and `{ kind: 'group', groupId, role }`. The shared arms are exported as `Grantee`, which replaces `PermissionGrantee`, with `GroupRole` naming `'member' | 'admin'`; `GrantGrantee` is `Grantee` plus `{ kind: 'authenticated' }`. The `GrantTarget` alias is removed in favor of `GrantGrantee`. Relationship targets (`RelationshipTarget`, `RelationshipTargetPattern`) move to `kind` too — `{ kind: 'record' | 'entity' | 'external', … }` — so an entity target and an entity grantee are the same value.
- Updated dependencies [[`ce4ac6d`](https://github.com/haverstack/core/commit/ce4ac6da617549745aee4b7ccc1aacad3d8007b7), [`cd467d9`](https://github.com/haverstack/core/commit/cd467d90cab977001bc4b097f9291c6c49fae226), [`2f12d0a`](https://github.com/haverstack/core/commit/2f12d0a6ed6adab7d04cf858f566bad18826cdc9), [`546e28c`](https://github.com/haverstack/core/commit/546e28cf1d78f3a088d7962272a7d3bd70a9ff62), [`147bbdf`](https://github.com/haverstack/core/commit/147bbdf8e8ce50c5865875b0c56e410fee01994f), [`83ded9c`](https://github.com/haverstack/core/commit/83ded9c2274d5e1ca29e8de4fa714a9da5eff2d1), [`e36923c`](https://github.com/haverstack/core/commit/e36923cf3799f8d3a13176c23b293f4967e4928b), [`987d533`](https://github.com/haverstack/core/commit/987d53303099fc9478a5f6708651c8a898c3008d), [`fa9e4b8`](https://github.com/haverstack/core/commit/fa9e4b8be57a22b63bb63479f89644ea52bf038b), [`ad14212`](https://github.com/haverstack/core/commit/ad142122b11c74aee921e61441691c1914425ed2), [`4caed17`](https://github.com/haverstack/core/commit/4caed174a242fac5698018a63762a53f9b642ff6), [`e4c8628`](https://github.com/haverstack/core/commit/e4c862860111a090fe1b08cd63e2da71e62f1e56), [`40b3757`](https://github.com/haverstack/core/commit/40b3757a93a2dd1a68a7fbb40273efe3503719a6), [`e3057db`](https://github.com/haverstack/core/commit/e3057db5af528136270b3c418bb0021d3727d5a5), [`1b0e0c7`](https://github.com/haverstack/core/commit/1b0e0c73e386cd9adc178a8b56a72944bd334f46), [`7cffb1d`](https://github.com/haverstack/core/commit/7cffb1dc8e33993082aaa83599ba2e031a1c5cde)]:
  - @haverstack/core@0.38.0

## 0.29.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`11444f6`](https://github.com/haverstack/core/commit/11444f694cfa6b24fbe926cf7420d3523a3fa95f)]:
  - @haverstack/core@0.37.0

## 0.28.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`2465107`](https://github.com/haverstack/core/commit/2465107a242b1a77ec16f6cbd16c6c4e85ffc1e5), [`2465107`](https://github.com/haverstack/core/commit/2465107a242b1a77ec16f6cbd16c6c4e85ffc1e5)]:
  - @haverstack/core@0.36.0

## 0.27.0

### Minor Changes

- [#304](https://github.com/haverstack/core/pull/304) [`1d3d8b9`](https://github.com/haverstack/core/commit/1d3d8b998bd52ac0f0b88707a7116007779a226a) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Move `parentId` and `unlisted` off the version tier

  A move and a listing transition no longer bump `version`, take a snapshot, or
  read `ifVersion`. Both join `associations` in the journal tier, whose entry
  already records them in full: a `reparent` carries `previousParentId`, and
  `unlist`/`list` is its own inverse.

  `RecordVersion` and `WireVersion` lose `parentId`, and the SQLite `versions`
  table loses its `parent_id` column. `restoreVersion()` correspondingly settles
  `content` and `typeId` alone — it leaves a record in whatever container it is
  in now, which removes the ancestor-cycle walk, the reference gate on the
  snapshot's container, and the second-container routing a restore used to get
  on the change feed.

  `version` is now documented as the ordinal of a record's snapshot history
  rather than a count of its changes; the journal's `seq` is what counts every
  change.

- [#306](https://github.com/haverstack/core/pull/306) [`b4b21db`](https://github.com/haverstack/core/commit/b4b21dbc208937817f26602fd53751601e6d43a0) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Store record permissions as associations, behind a partitioned API surface

  A permission entry has element identity, so the delta the association tier
  already computes describes it exactly. `Permission` is replaced by two
  association kinds — `permission`, whose bit is its label and whose grantee
  carries a required `role`, and `anyone`, which spells reach to the world
  affirmatively — and the whole-list snapshot goes with it. `RecordVersion` and
  `WireVersion` lose `permissions`, the SQLite `versions` and `records` tables
  lose their `permissions` columns, and `restoreVersion()` loses its
  never-restores-permissions carve-out: it falls out of a restore never touching
  associations.

  Storage unifies; the API does not. `StackRecord.associations` and
  `StackRecord.permissions` are projections over one table partitioned by kind,
  and each change-set key replaces only within its own domain, so an app editing
  tags is never handed the ACL and cannot drop it. A kind named in the wrong key
  is a `StackQueryError`, `associate()`/`dissociate()` refuse authority kinds,
  and record-level ACL changes get their own verbs — `grantAccess()` and
  `revokeAccess()`, mirroring the type-level `grant()`/`revoke()`, with
  `POST /records/:id/permissions[/delete]` on the wire.

  The reshare gate reads the computed delta rather than the incoming list, so a
  wholesale replacement that drops every element — which names nothing at all —
  still needs reshare authority, while a set restated is not a reshare. _Write
  implies read_ becomes a cross-element invariant over the set a write would
  produce, which is what makes revoking a `read` refusable while its `write`
  stands, and an `anyone` element satisfies it for every grantee — a
  world-readable record leaves no writer blind. The rule it enforces is that no
  write lands in a set whose grantee cannot read it, whichever verb or key
  produced the set: withdrawing an `anyone` while a write it covered stands is
  refused, while `permissions: []` and a key naming the writer's own `read` in
  its place are ordinary one-call writes. A permission change is a no-bump write: it
  leaves `version` and `updatedAt` where they stand and appends one journal entry
  carrying `previous` per element it moved.

  The journal is therefore where a record's sharing history lives, and reading it
  is gated in two tiers: the mutate surface for the entry, reshare authority for
  its authority half. A write-holder who is neither owner nor creator gets the
  `permissions` op without the grantees beneath it, asked of both identities so
  delegation is no route to it either. Entries are never dropped, so `seq` stays
  dense and a mixed write still reports its content half.
  `getVersions()`/`getVersion()` serve the same `RecordVersion` rows to every
  requester who passes their gate, since a snapshot now carries nothing to
  project.

  An association naming no known kind — `null`, `{}`, or a kind outside the five
  — is a `StackValidationError` at every surface that takes one, rather than a
  `TypeError` from the first field read off it.

### Patch Changes

- [#311](https://github.com/haverstack/core/pull/311) [`4368d1b`](https://github.com/haverstack/core/commit/4368d1bd990721f91e5e70f833417aded60ecd8b) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Comments only: give each rule one home and link to it from the sites that depend on it, rather than re-arguing it at each. No behavior change.
- Updated dependencies [[`227ddf8`](https://github.com/haverstack/core/commit/227ddf8eede5c1ea5a88f2336f33c8bde6280070), [`4368d1b`](https://github.com/haverstack/core/commit/4368d1bd990721f91e5e70f833417aded60ecd8b), [`1d3d8b9`](https://github.com/haverstack/core/commit/1d3d8b998bd52ac0f0b88707a7116007779a226a), [`ea2b328`](https://github.com/haverstack/core/commit/ea2b328b59ae4e4f2fcb8743b0359e49b7a79deb), [`70075a2`](https://github.com/haverstack/core/commit/70075a268a8fbae909dfb5fe9dae04a53f13f2e9), [`b4b21db`](https://github.com/haverstack/core/commit/b4b21dbc208937817f26602fd53751601e6d43a0), [`93111dc`](https://github.com/haverstack/core/commit/93111dcb4989a35c5c5160eb46b418fd829ed50e)]:
  - @haverstack/core@0.35.0

## 0.26.0

### Minor Changes

- [#296](https://github.com/haverstack/core/pull/296) [`5feb1cd`](https://github.com/haverstack/core/commit/5feb1cd1a58726df6e9ff113daab57c27935d843) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Give the change journal its own association shape, and write down the erasure boundary around a purge.

  A journal entry's three association lists become one tagged list, `associations: AssociationChange[]`, with `add`, `repoint` and `remove` arms. Each element carries the state it displaced, so an inverse is read off one element instead of joined across two lists against a key that was never identity. A removal now keeps the annotation it carried, which makes it as undoable as a re-point. The change feed keeps its two flat lists unchanged; they are flattened out of the entry's list, so the two halves cannot disagree. The `journal` table replaces its three `associations_*` columns with one, and `GET /records/:id/journal` carries the new field.

  An association list holding one identity twice is now refused with `StackValidationError` rather than collapsed, and every adapter keys associations by identity.

  `delete()` returns `{ referencedFileIds }`: a purge deletes no bytes, but it destroys the only rows naming the files the record referenced, so it reports them and the caller makes the intentional `deleteAttachment()` call. A hard delete over the wire answers `200` with the record it destroyed rather than `204`, which is where a client reads that report.

  `getJournal()` throws `StackNotFoundError` for a record that does not exist or was purged, instead of answering an empty log — an empty log means "nothing changed" unconditionally.

### Patch Changes

- Updated dependencies [[`5feb1cd`](https://github.com/haverstack/core/commit/5feb1cd1a58726df6e9ff113daab57c27935d843)]:
  - @haverstack/core@0.34.0

## 0.25.0

### Minor Changes

- [#287](https://github.com/haverstack/core/pull/287) [`a0163e7`](https://github.com/haverstack/core/commit/a0163e73126e487579502cd36a0e1be9e27ba30d) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Associations no longer bump `version`, snapshot, or restore

  **`associate()`/`dissociate()` — and a change set whose only key is
  `associations` — no longer bump a Record's `version`, touch `updatedAt`, or
  write a version snapshot.** Content mutation is destructive the instant it
  lands, which is what version history exists to make recoverable.
  Associations aren't: the inverse operation is the same shape as the
  forward one and reconstructs the prior state exactly (an
  attachment-annotation overwrite is the one minor exception), so they never
  needed the rollback machinery.

  ```ts
  const before = await stack.get(record.id);
  await stack.associate(record.id, { kind: 'tag', label: 'starred' });
  const after = await stack.get(record.id);
  after.version === before.version; // true — this used to bump
  ```

  They still appear on the change feed (`docs/spec/events.md`) as
  `associate`/`dissociate` ops, so a subscriber still hears about them — the
  event just carries the record's unchanged `version`/`updatedAt`, and its
  `actor` now travels as an explicit fact about the call rather than being
  read off a record field these calls no longer stamp.

  **`associate()`/`dissociate()` drop `ifVersion` entirely — this is a
  breaking signature change.** A set-add/remove composes correctly
  regardless of write order, so there was never a race for the precondition
  to guard, and offering one that could no longer trigger a bump would just
  be silently useless. `mutate()` follows the same line, read off the keys a
  change set names: one whose only key is `associations` carries no
  precondition either, so an `ifVersion` passed alongside it is not checked.
  A change set that names any other aspect is unaffected — `ifVersion` still
  fences the whole call, same as ever, including where that aspect restates
  what the record already holds and the call writes nothing.

  **`restoreVersion()` never restores associations, for any Record type —
  this generalizes what used to be a `_group`-only carve-out.** A `_group`'s
  roster already didn't roll back, on the grounds that a roster is authority
  rather than data; that reasoning turned out to apply to every Record's
  associations, not just a group's. `RecordVersion` drops the `associations`
  field entirely — no snapshot has ever captured one since associate()/
  dissociate() stopped bumping, so there was nothing left for a restore to
  read one back from. `restoreAssociations` is gone from every
  `restoreVersion()` options type; it's unconditional now, and needs no more
  flag than `permissions`, which restore has never touched.

  **Adapter contract:** `StackRecordAdapter.associate()`/`dissociate()` drop
  their `opts` parameter — no `ifVersion`, snapshot, or actor stamping,
  since none of it applies to a write that never bumps. `mutateRecord()`
  gains `opts.bumpsVersion` (computed by `Stack`, not inferred by the
  adapter) so a change set naming only `associations` can skip the
  records-table update and snapshot entirely. `restoreVersion()` drops
  `restoreAssociations` — an adapter no longer receives an association list
  to restore from in the first place.

  **Wire protocol:** the association endpoints (`POST /records/:id/associations`,
  `POST /records/:id/associations/delete`) no longer accept `If-Match` — same
  reasoning as the local `ifVersion` drop. `WireVersion` drops
  `associations`. A `PATCH /records/:id` change set naming only
  `associations` no longer bumps `version` either, matching the standalone
  endpoints, and an `If-Match` sent with such a body is not checked.

- [#289](https://github.com/haverstack/core/pull/289) [`b34de0d`](https://github.com/haverstack/core/commit/b34de0d5aceb933aff91b82714c47ad96e9f00b2) Thanks [@cuibonobo](https://github.com/cuibonobo)! - A durable change journal, beside version history

  **Every write that emits a change event now also appends one entry to the
  record's journal** — a second durable tier holding what the change moved,
  who moved it, and the association deltas nothing else retains.

  A snapshot answers _what could be put back_; a journal entry answers _what
  happened_. Content needs only the first, because its prior state is in the
  snapshot. Associations need the second, because theirs is nowhere: the
  inverse of an `associate()` is a `dissociate()` of the same shape, but
  deriving _which_ inverse takes the prior state, and until now that state
  reached the change feed and nowhere else.

  ```ts
  await stack.associate(note.id, { kind: 'tag', label: 'draft' });
  await stack.dissociate(note.id, { kind: 'tag', label: 'draft' });

  // Days later, in a process that was never subscribed:
  for (const entry of await stack.getJournal(note.id)) {
    entry.ops; // ['associate'] / ['dissociate']
    entry.associationsAdded; // the association, as it stood
  }
  ```

  `associationsReplaced` is the one field with no counterpart on the feed:
  re-pointing an `attachmentRecordId` overwrites the old value, and a frame
  reports only what is current. The journal keeps what it replaced, which is
  what makes a re-point undoable rather than merely observable.

  **`stack.getJournal(recordId, { sinceSeq?, limit? })` is gated on the
  mutate surface, exactly as `getVersions()` is.** A log of who changed what,
  gated on current read access, would make a record's past as reachable as
  its present. A plain reader gets `StackPermissionError`. `sinceSeq` and
  `limit` are each held to a non-negative integer at the surface, before any
  adapter sees them: left unchecked a negative `limit` diverged rather than
  failing, dropping the newest entry on an in-memory log and lifting the
  ceiling entirely on SQLite. Omitting `limit` still reads the whole log —
  no ceiling is imposed, because the caller reconstructing an association's
  full history is exactly who a silent truncation would betray.

  `getJournal()` is declared on the `StackClient` interface alongside
  `getVersions()`/`restoreVersion()`. Anyone implementing `StackClient`
  outside this package must add it.

  **A hard delete destroys the journal, exactly as it destroys version
  history** — so the journal never records a purge.

  **Adapter contract:** every mutating `StackRecordAdapter` method takes
  `opts.journal`, and `associate()`/`dissociate()` take an options object for
  the first time since they stopped bumping. Adapters append the entry inside
  the same write as the mutation, stamping `seq`, `at`, `version`, `typeId`
  and `parentId` from the row they just wrote — `Stack` supplies only the
  half a record cannot report afterwards. `seq` is allocated by the adapter
  from the log's own maximum, so unlike a snapshot's caller-computed version
  number there is no collision to heal. `getJournal()` is **required** on
  the interface, not optional: an adapter with no journal to read refuses
  the call rather than declining to have the method, so an empty log always
  means "nothing changed" and never "this stack does not remember".

  **Also fixes `createRecord` applying non-atomically** in the SQLite
  adapters. It writes five statements — the record row, associations, the
  full-text index, the content index and now a journal entry — and was the
  only mutating method in the shared logic not wrapped in a transaction. A
  failure partway left a records row behind while raising to the caller, so
  a create that reported failure had half-succeeded, its retry failed on the
  primary key, and the surviving row was invisible to `filter.search` and
  mis-ordered by `sort.contentField` until something wrote it again.

  The wire surface lands in this same release: `GET /records/:id/journal`
  carries the read, so `APIAdapter.getJournal()` answers it like any other
  adapter and refuses nothing. That is what lets the method sit on
  `StackClient` as a requirement rather than a capability — there is no
  adapter left that cannot answer it.

### Patch Changes

- Updated dependencies [[`b164b5f`](https://github.com/haverstack/core/commit/b164b5f553967ae6190b5bd60ff42ad128724494), [`a0163e7`](https://github.com/haverstack/core/commit/a0163e73126e487579502cd36a0e1be9e27ba30d), [`dc6f3b2`](https://github.com/haverstack/core/commit/dc6f3b28e42f4ab6ffd5c14ef9465155c8f1eb14), [`b34de0d`](https://github.com/haverstack/core/commit/b34de0d5aceb933aff91b82714c47ad96e9f00b2)]:
  - @haverstack/core@0.33.0

## 0.24.0

### Minor Changes

- [#284](https://github.com/haverstack/core/pull/284) [`8e42a7f`](https://github.com/haverstack/core/commit/8e42a7fc0bf13be2b2697f10efb21a88c95752fc) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Let an attachment association name the upload it came from, with an optional `attachmentRecordId`.

  Attachments are content-addressed, but their metadata is per-upload: two byte-identical uploads share one `fileId` and get one `_attachment` record each. A `kind: 'attachment'` Association carried only `{ label, fileId }`, so two records referencing the same bytes were indistinguishable, and resolving a display name through `getAttachmentRecords(fileId)[0]` gave every one of them the _first_ uploader's filename.

  `attachmentRecordId` names the `_attachment` record whose upload established a particular reference. It is optional, validated when written — the named record must exist, be in the `_attachment` family, and carry the association's own `fileId`, with one refusal for every way of failing so it is no existence oracle — and best-effort afterwards: the record it names can be deleted, and every reader falls back.

  `resolveReferencedAttachment()` (exported from `@haverstack/core/wire`) applies the resolution order over the records `getAttachmentRecords()` returns: the named record, else the requester's own, else the first-recorded. A download has no reference to carry a pointer, so `GET /attachments/:fileId` resolves the last two steps and a client holding the association passes what it resolved as `?filename`.

  The pointer stays outside association identity, which is still `(kind, label)` plus `fileId`. `dissociate()` matches without it, garbage collection and the `attachmentFileId` filter go on asking their `fileId`-level question, and an `associate()` naming a different one re-points the association already there — a version-bumping write, not a second reference to the same file. The association written is the association stored, so leaving the field off one that carries it clears it, rather than merging the old value forward. The SQLite adapters store it in a column outside the associations primary key and upsert on conflict.

### Patch Changes

- Updated dependencies [[`8e42a7f`](https://github.com/haverstack/core/commit/8e42a7fc0bf13be2b2697f10efb21a88c95752fc)]:
  - @haverstack/core@0.32.0

## 0.23.0

### Minor Changes

- [#277](https://github.com/haverstack/core/pull/277) [`ac30074`](https://github.com/haverstack/core/commit/ac30074752738ef814cbe34556a9586f6b86d209) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Move the engine-independent half of the SQLite record adapters into `@haverstack/sqlite-shared`

  `SharedSqlRecordAdapter` is a new abstract base implementing all seventeen `StackRecordAdapter` methods as forwards to `SharedSqlRecordLogic`, alongside `SQLITE_RECORD_CAPABILITIES` — the capability declaration every engine running the shared query builder makes. Both adapters now supply only what differs between bindings: the database handle, the schema call, and their own `flush`/`close`. `applyRecordSchema()` and `tryReadStackConfig()` replace the per-adapter pragma sequences and the hand-written `_config` lookup.

  `ownerEntityId` and `timezone` are now `readonly` on both adapter classes, matching how `StackRecordAdapter` has always declared them.

  Declaration output now inlines the shared package's types instead of importing them. `@haverstack/record-adapter-do-sqlite`'s `.d.ts` previously named `@haverstack/sqlite-shared/record`, which is private and never installed, so its types did not resolve for consumers.

### Patch Changes

- Updated dependencies [[`14a63db`](https://github.com/haverstack/core/commit/14a63db7ba51ae20bcd8e27ff7c40da5afb81683), [`0052b6b`](https://github.com/haverstack/core/commit/0052b6b14a32e9ada2faa4454999c33d2847c61a)]:
  - @haverstack/core@0.31.0

## 0.22.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- [#275](https://github.com/haverstack/core/pull/275) [`1f3adb6`](https://github.com/haverstack/core/commit/1f3adb61926bc6d511fafc08fcd64a469ec884aa) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Collapse the duplicated shapes in `@haverstack/sqlite-shared`. `index.ts`
  now re-exports `record.ts` and adds only the token-store and file-lock
  pieces, rather than restating the whole surface — the two barrels had
  already drifted, with `isUniqueConstraintViolation` exported from the
  record-only one and missing from the full one. In `record-logic.ts` the
  version-guarded `UPDATE`, the post-commit re-read, the
  replace-a-record's-associations write, the `versions` column list and the
  optimistic-concurrency error each live in one place now. `query.ts` builds
  its `IN`, date-range and association semi-join predicates from one helper
  apiece.

  Two behavior changes fall out of the deduplication. `restoreVersion()` and
  `commitMigration()` now carry `expectedVersion` into their `UPDATE`'s
  `WHERE` clause, as every other mutation already did, so a writer that
  slips in between the precondition check and the write is caught rather
  than overwritten. A soft `deleteRecord()` stamps `deleted_at` and
  `updated_at` from a single timestamp, which can no longer straddle a
  millisecond boundary and leave the two columns disagreeing about when the
  delete happened.

- Updated dependencies [[`1010033`](https://github.com/haverstack/core/commit/101003350a4bb8e590c1942339fc405bef31aeb8), [`974f10a`](https://github.com/haverstack/core/commit/974f10aec3ebc1ebf47041152da105dbbecfd1a2), [`e1420b0`](https://github.com/haverstack/core/commit/e1420b0e27a9027d4d00e61e47874e8b1685cff7), [`fca0f79`](https://github.com/haverstack/core/commit/fca0f79196c2703d4fea168e983d519249012719)]:
  - @haverstack/core@0.30.0

## 0.21.0

### Minor Changes

- [#269](https://github.com/haverstack/core/pull/269) [`06b791c`](https://github.com/haverstack/core/commit/06b791cb4c5e15dd06442ab2ebfabb82cd014745) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Move a record's aspects in one call, one version

  **`mutate(id, changes, opts)` replaces `update()`, `setPermissions()`, `setUnlisted()` and
  `setParent()`.** It takes a change set naming any combination of `contentPatch`, `parentId`,
  `permissions`, `associations` and `unlisted`, applies it as one atomic write, and produces
  exactly one version carrying one snapshot.

  ```ts
  await stack.mutate(note.id, {
    contentPatch: { title: 'Q3 plan' },
    parentId: folder.id,
    unlisted: false,
  });
  ```

  Each aspect used to have its own verb, so "save and move", "save and share" and "save and
  publish" each cost a version apiece and three round trips — and could not be fenced by one
  `ifVersion`, since the second call had to be pinned against a version only the first call's
  response could supply.

  **Keys are read for presence, not truthiness.** `unlisted: false` and `parentId: null` name
  aspects and are applied; an omitted key is untouched. A change set naming no key at all is
  `StackQueryError` (wire: 400) — it addresses nothing, so there is nothing it could have
  failed to satisfy. A change set already satisfied in every key writes nothing and returns
  the record unchanged.

  **`patchContent(id, patch, opts)` is the content-only spelling**, and the name the adapter
  primitive already used. `update()` is gone: it promised a symmetry with `create()` that a
  merge patch does not have.

  ## `contentPatch` is the one key that merges

  Every other key replaces the aspect it names. Content stays a patch for three concrete
  reasons: `limits.contentBytes` bounds what travels, so a whole-document write would charge a
  one-field edit against the full ceiling; two apps editing different top-level fields both
  survive a patch and clobber one another under replacement; and content read through
  `presentAt: 'latest'` cannot be written back wholesale at all, since a write validates
  against the record's _own stored_ type and a read-modify-write across a pending migration
  would submit migrated content to the schema it was migrated away from.

  The key is named for its semantic so that asymmetry is visible at the call site rather than
  resident in prose.

  ## Authority resolves per key, against the record as it stands

  The aspects do not share a gate — content is reachable by a write-holder or an `update-*`
  grantee, `permissions` and `unlisted` only by the owner or the record's own creator. So a
  change set resolves each key on its own and lands exactly where the same caller would have
  landed one key at a time: **a requester who may perform every key may perform the set, and a
  requester who may not perform one of them may not perform any of it.**

  Every gate reads the record's **pre-change** state. A widened `permissions` in a change set
  never satisfies the read check on a `parentId` named in the same call, and a `_group` roster
  never satisfies the admin check that same call must pass — either would be a one-call
  escalation out of a gate the single-key spelling enforces. A refused key refuses the whole
  call: nothing is partially applied and no key is silently dropped.

  ## `associate()` / `dissociate()` stay their own verbs

  They amend the association set where the `associations` key replaces it. Two apps tagging
  one record both succeed through the methods and race through the key, so the delta spelling
  is kept for the operation that most needs it rather than folded into a declarative envelope,
  where "add this one" is not a thing that can be said.

  ## Change events name every aspect that moved

  `RecordChange.op` becomes **`ops: ChangeOp[]`**, derived by diffing the record against its
  prior state rather than read off the request — so naming an aspect without moving it is
  never reported as moving it. The `update` op is renamed **`patch`**. `kind` resolves to the
  most conservative entry: a change set carrying `unlist` is `deleted` whatever else it
  carries, because a subscriber holding the record still has to drop it. Every op outside
  `mutate()`'s reach (`create`, `delete`, `undelete`, `hard-delete`, `migrate`, `restore`) is
  still emitted alone, so a multi-entry `ops` is always a change set.

  ## Wire format

  `PATCH /records/:id` now takes the change-set envelope, and `PUT .../parent`,
  `PUT .../permissions` and `PUT .../unlisted` are gone — one `If-Match` fences a whole
  multi-aspect edit. `GET /records/:id/permissions` stays. An unrecognized top-level key is
  **400** and a key the type does not declare inside `contentPatch` is **422**, the same split
  every other write endpoint makes. `changesFromWireBody()` in `@haverstack/core/wire` applies
  this for servers built on core.

  The envelope also retires a wart: `contentPatch.parentId` and the native `parentId` are now
  unambiguous by construction, rather than by a rule the spec had to state twice.

  ## Adapters

  The four single-aspect adapter methods (`patchContent`, `setPermissions`, `setUnlisted`,
  `setParent`) collapse into one **`mutateRecord(id, changes, opts)`**. This shrinks the
  contract rather than growing it: in `sqlite-shared` those four were already the same
  `UPDATE records SET <col>, version = version + 1, updated_at = ?, ...` with one column
  swapped, and they are now one statement with a variable SET list. `Stack` narrows a change
  set to the aspects that actually moved before it reaches an adapter, so every key an adapter
  receives is one it must write — which is what keeps a restated `unlisted: true` from
  dragging `unlistedAt` forward with no op reporting it.

  ## Conformance fixtures

  The three fixture groups named for retired endpoints are renamed for the change-set keys
  they now exercise: `setPermissionsFixtures` → **`permissionsChangeFixtures`**,
  `setUnlistedFixtures` → **`unlistedChangeFixtures`**, `setParentFixtures` →
  **`parentChangeFixtures`**. `patchContentFixtures` keeps its name, since `patchContent()`
  does.

  ## Also

  **Fixed: the content merge was documented as RFC 7396, which recurses, but is one level
  deep.** `applyMergePatch` iterates top-level keys and replaces each value whole, so a nested
  object in a patch replaces rather than merges. The spec now states the top-level rule and
  drops the RFC citation; an app author trusting the reference would have expected a nested
  patch to preserve sibling keys and silently lost them. Behavior is unchanged — only the
  claim about it.

- [#271](https://github.com/haverstack/core/pull/271) [`c8e70ab`](https://github.com/haverstack/core/commit/c8e70ab0576336d1f58bfd8054406e7f445ea2b4) Thanks [@cuibonobo](https://github.com/cuibonobo)! - A group keeps at least one admin

  **"A `_group` Record's roster carries at least one `admin`" becomes an invariant of the
  Record rather than a convenience at create time.** `stampGroupAdmin()` already made the
  creator the first admin, and `identity.md` already promised that "no Group is ever
  management-orphaned" — but nothing re-asserted it on a subsequent write, so a roster could
  be emptied and the Group left manageable by the stack owner alone.

  Any write that would leave the roster with no `admin` is now refused with
  `StackConflictError` (wire: 409), whether it arrives through a change set's `associations`,
  which replaces the roster wholesale, or through `dissociate()`, which removes one entry.

  ```ts
  // Refused: nothing would be left to manage the group.
  await stack.mutate(group.id, { associations: [] });

  // Fine: an admin may step down while another remains.
  await stack.dissociate(group.id, { kind: 'relationship', label: 'admin', target: me });
  ```

  **The check reads the roster the write would produce, not the one it started from.** That is
  what makes it precise without special cases: an `admin` may remove themselves while another
  remains, and may not remove the last one, and neither case needs to name who is being
  removed. It is also the one place a change-set check reads the post-state — the rule is
  about what a write leaves behind rather than about what the caller named.

  **The stack owner does not bypass it.** They can already manage any Group, so the rule costs
  them nothing they wanted, and a bypass would mean nothing downstream could rely on the
  invariant. It therefore lives in `Stack` alongside the other integrity constraints rather
  than in `ScopedStack`'s group gate: who may write a `_group` is a permission question, and
  this is not one.

  Taken with the restore rule below, the three together close the invariant by construction:
  every `_group` holds an admin from its first version, no write takes a roster to zero, and no
  restore moves a roster at all. An admin-less roster is not a state the API can reach. Because
  the check reads the post-state it would still behave correctly on one manufactured by a
  direct adapter write — permitting a write that names an incoming admin, refusing one that
  does not — but that falls out of the framing rather than being a repair path the rules
  promise.

  What this does **not** promise is that an `admin` is _reachable_: an admin who loses their
  key strands a Group as thoroughly as an empty roster would. The invariant closes an
  accidental write, not the general problem of custody.

  ## A restore does not roll back a Group's roster

  On a `_group` Record, `content` and `parentId` roll back as they do anywhere, and the
  Record's **`associations` are left exactly as they stand** — the snapshot's are not put back,
  and the current ones are not taken away.

  This is the stance restore already takes on `permissions`, applied to the whole roster on the
  grounds that a roster is authority rather than data. A Group's `member` and `admin` entries
  are what group ACLs and group-targeted grants resolve against, so rolling either half back
  silently re-grants access as a side effect of a verb the caller asked for its content:
  management to an `admin` who had been deliberately removed, reach to a `member` who had been
  dropped. Recovering a former roster is a deliberate `associate()`, which is the point.

  It is also what lets the invariant hold here without a check. A restore cannot move a roster,
  so it cannot be the write that empties one, and no version of a `_group` is unrestorable on
  that ground.

  ## Adapters

  `StackRecordAdapter.restoreVersion()` gains an optional **`restoreAssociations`** in `opts`.
  `false` rolls back everything but the associations, leaving the record's current list where
  it stands; absent or `true` applies the snapshot's, as before. An adapter needs no knowledge
  of `_group` or of roster labels, which keeps the rule in core where the record's meaning is
  known. `Stack.restoreVersion()` is its only caller.

  No association list travels to an adapter, which is deliberate: there is no list resolved
  above the adapter and written below it, so nothing a restore writes can disagree with what
  the record already holds, and no read-then-write window exists for a concurrent roster change
  to be undone through.

  `@haverstack/adapter-api` does not send it. The wire protocol has no field for it and needs
  none: the server runs the same `Stack` logic over its own adapter and reaches the same answer
  from the same record. A wire field would only let a client _propose_ that answer.

  `ScopedStack.restoreVersion()`'s reference-creation gate skips a `_group` Record's
  associations entirely — a restore does not move the roster, so it introduces no association
  to gate, on the same reasoning that leaves a `parentId` the restore would not change
  un-regated.

### Patch Changes

- Updated dependencies [[`06b791c`](https://github.com/haverstack/core/commit/06b791cb4c5e15dd06442ab2ebfabb82cd014745), [`c8e70ab`](https://github.com/haverstack/core/commit/c8e70ab0576336d1f58bfd8054406e7f445ea2b4), [`64cda3b`](https://github.com/haverstack/core/commit/64cda3bb5b7b21ec9277695fea8fd78516d0e6ca)]:
  - @haverstack/core@0.29.0

## 0.20.0

### Minor Changes

- [#263](https://github.com/haverstack/core/pull/263) [`12e1a4b`](https://github.com/haverstack/core/commit/12e1a4bf9db1086a6b546859171f3a7bf72db322) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Add `setParent()` — records can be moved between containers after creation

  `parentId` was settable at create and nowhere else: `update()` is a content-only
  merge patch, `patchContent()` is content-only by contract, and `PATCH /records/:id`
  carries the content patch as its whole body. A record's place in the hierarchy was
  therefore fixed for life, and a `parentId` key in an `update()` patch was stored as
  a content field of that name instead.

  `setParent(id, parentId | null)` joins `setUnlisted()` and `setPermissions()` as a
  native-field verb — `null` moves a record to the root. It bumps `version`, snapshots
  the prior state, takes `ifVersion`, and travels as `PUT /records/:id/parent`.
  `StackAdapter` gains a matching `setParent()`; every bundled adapter implements it.

  Moving a record confers nothing: containment is not an access-control edge, so
  nothing is inherited from a container and nothing cascades out of one. `ScopedStack`
  gates a move as an ordinary write on the record plus read access to the destination —
  the same reference gate `create()` applies to a `parentId`. The origin is ungated,
  since naming it requires reading the record.

  An edge that would make a record its own ancestor is refused with `StackConflictError`
  (wire: 409), at both sites that add one: `setParent()`, and a `create()` supplying both
  `id` and `parentId` — a generated id names nothing, but a caller-supplied one may already
  have records pointing at it. Dangling parents stay legal. The check is read-then-write, so
  it is advisory under concurrency, the same posture as DID binding uniqueness; consumers
  that walk `parentId` should carry a visited set.

  The change feed gains a `reparent` op (kind `changed`), matched against both
  containers a move concerns so a subscription filtered on the origin learns the record
  left it. Frames carry the destination in `parentId`, as every frame carries the
  record's state at the moment of the change; a subscriber compares it to its own
  filter to tell a departure from an arrival.

- [#266](https://github.com/haverstack/core/pull/266) [`e134c5a`](https://github.com/haverstack/core/commit/e134c5a8935893131361bc2da4ecff0de6ab0a5b) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Make reparenting restorable, and settle what `parentId` spells and promises

  A version snapshot now captures `parentId`, so a move rolls back like every other
  mutation and the write bit's recoverability claim — anything a write-holder does,
  the owner can undo — holds for `setParent()` too. `RecordVersion` and `WireVersion`
  gain the field; `restoreVersion()` applies it.

  A snapshot spells `parentId` exactly as the record does: **absent is the root.**
  That follows the rule the field has always followed, now stated. Inputs spell the
  root `null`, because they must tell the root from "not specified" — `setParent()`'s
  argument, the `PUT /records/:id/parent` body, `RecordFilter`, `?parentId=null`.
  State spells it by omission, because a record is always somewhere — `StackRecord`,
  `RecordChange`, and now `RecordVersion`. `null` never appears on a snapshot; a
  foreign server that sends the input spelling is read as the root rather than
  misread. Because absence is the root rather than a missing claim, a restore always
  settles containment: a snapshot carrying no `parentId` returns the record to the
  root instead of leaving it where it sits.

  A restore that puts a different container back is a move, and is treated as one
  throughout. It is refused with `StackConflictError` (wire: 409) where it would make
  the record its own ancestor, joining `setParent()` and a `create()` naming both its
  own `id` and a `parentId` as the sites that walk the proposed chain. `ScopedStack`
  applies the same reference gate to it that `setParent()` applies to a destination
  named directly, so a restore cannot reach a container the requester could not name
  today; a `parentId` the restore would not change is not re-gated, since the record
  is already there, and a snapshot taken at the root names no container to gate. And
  its change event is matched against both containers it concerns, exactly as a
  `reparent` is — a subscription filtered on the origin learns the record left.

  **Behavior change: a `parentId` a caller names must be well-formed and must name a
  record that exists.** `setParent()` and `create()` now check format first
  (`StackQueryError`, wire: 400) and then existence (`StackConflictError`, wire: 409).
  Format is the rule a caller-supplied `id` already passes, so the empty string is not
  a `parentId` any more than it is a record id. Code that relied on pointing at a
  container before creating it, or on planting a reference to nothing, has to create
  the container first. This is a front-door check rather than an invariant: deleting a
  container never touches its children, so a `parentId` resolving to nothing remains
  an ordinary state at rest and consumers must still handle one. What it buys is that
  a caller cannot mint one — a dangling parent now means a container was removed.

  **`restoreVersion()` is exempt from that check.** It is not a caller naming a
  destination, it is history being put back, and the container may have been
  hard-deleted since the snapshot was taken; refusing would let an unrelated deletion
  cost a record its content rollback. It is the same stance restore takes on content,
  validating against the snapshot's own `typeId` rather than the record's current one.
  A restore is therefore the only write that can still produce a dangling parent.

  **Behavior change: a chain deeper than the acyclicity walk's 64-level cap is no
  longer refused.** The walk stops at the cap and the write proceeds. Depth is not
  something the library bounds — an ordinary `create()` under a parent never walks,
  and moving a subtree checks only the chain above it — so refusing there advertised a
  guarantee that does not hold, and permanently froze a deep region against moves,
  since nothing shortens a chain. The cap still bounds each move's cost and still
  guarantees the walk terminates on a chain that is already cyclic. Acyclicity is a
  guardrail against the common accident of moving a container into its own descendant:
  exact for a single writer within the cap, and nothing beyond it. A consumer that
  walks `parentId` must carry a visited set or a depth bound of its own.

  `appId` remains uncaptured by snapshots. It names the software that authored the
  record, a create-time fact no later write moves, so there is nothing for a rollback
  to revert it to.

  **Fixed:** a record soft-deleted or unlisted at the epoch was read back as neither.
  `deletedAt` and `unlistedAt` are stored as integers, and the SQLite mappers tested
  them for truthiness, so a timestamp of `0` came back absent — `getRecord()` reported
  the record live while every query, reading `deleted_at IS NULL`, correctly excluded
  it. The same row answered two ways. The mappers now read every nullable native field
  by presence, so SQL NULL is the only spelling of an absent field and the mapper
  agrees with the predicates beside it.

  **Also:** `create()` now refuses an empty-string `entityId`, `appId` or `principalId`
  (`StackQueryError`, wire: 400) rather than silently dropping it. The empty string
  names nobody, and a field quietly discarded is the same silent normalization the
  mapper fix above is about.

  **Fixed:** healing an orphaned version row — the snapshot an interrupted write left
  behind at the record's current version — replaced only some of the row. `parent_id`,
  `updated_by` and `updated_via` kept the orphan's values, so a later restore could
  move a record into a container the healing snapshot never named, and the two
  reference adapters disagreed about it.

  **For adapter authors:** `StackAdapter.restoreVersion()`'s contract now states that
  it restores the snapshot's `parentId` alongside content and associations, and that
  an absent `parentId` means the root. An adapter written to the previous wording
  would ignore containment on restore while `Stack` refused cycles and `ScopedStack`
  refused moves against it.

### Patch Changes

- Updated dependencies [[`12e1a4b`](https://github.com/haverstack/core/commit/12e1a4bf9db1086a6b546859171f3a7bf72db322), [`e134c5a`](https://github.com/haverstack/core/commit/e134c5a8935893131361bc2da4ecff0de6ab0a5b)]:
  - @haverstack/core@0.28.0

## 0.19.0

### Minor Changes

- [#258](https://github.com/haverstack/core/pull/258) [`e40e814`](https://github.com/haverstack/core/commit/e40e8143cda1b4a97ce930cd4e7f6d7b6b3f077f) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Remove `total` from `QueryResult`. A query answers with `records` and
  `cursor`.

  The count was only ever a number on one of the three paths a query can
  take. A permission-scoped query could not report one — the count of
  matching Records reveals the cardinality the permission check just hid —
  and neither could any response on the wire, for the same reason. That left
  it populated on a direct unscoped `Stack.query()` in process and `null`
  everywhere else, so an app reading it saw a number locally and `null` the
  moment the same code ran scoped or against a server.

  Meanwhile every path paid for it. `ScopedStack.query()` filters and refills
  by calling the adapter per page, so one scoped query at `limit: 50` ran
  eleven `COUNT(*)`s and discarded all eleven. Measured over 20k records, the
  count was 74% of a scoped query and 77% of an `asEntity(null)` one.

  A caller that needs a count follows `cursor` to exhaustion and counts what
  arrives — the only number that was ever true for that requester.

  `MemoryAdapter` and the SQL adapters had also disagreed about what the
  field meant: the documented "ignoring pagination" (which `MemoryAdapter`
  implemented) against the count of what remained after the cursor (which the
  SQL adapters returned). Removing the field settles it.

- [#258](https://github.com/haverstack/core/pull/258) [`053b53e`](https://github.com/haverstack/core/commit/053b53e016d7af16a207e940de111bcfa0eab032) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Rework the shared SQLite storage layout so reads are index-driven,
  trading index bytes for read latency and write throughput.

  `content_sort` and `file_refs` held one row per top-level content field
  each, on the same key and with the same lifecycle; they are now one
  `content_index`, halving the per-write index maintenance and removing a
  table and its implicit index from the file. A `value_rank` column
  replaces the "is num_value null" partitioning, so a single index carries
  the whole content ordering where two carried none the planner would use.

  A content-field sort now reads as two ordered index walks — the records
  holding a value at the field, then the records holding none — instead of
  a LEFT JOIN the planner could only sort after the fact. Filter indexes on
  `records` carry `(created_at, id)` so a filtered listing walks the index
  in order and stops at the page boundary; the `deleted_at` and
  `unlisted_at` indexes are gone, since every query asks for `IS NULL` and
  their presence steered the planner away from the ordering index. The
  redundant `idx_assoc_record_id` and `idx_tokens_hash` are gone too — the
  primary key and the UNIQUE constraint already index those columns.

  `records_fts` is declared `columnsize=0`: search here is a membership
  test, never a relevance ranking, so the per-row token-count shadow table
  was written on every record write and never read. A foreign reader can no
  longer rank against `records_fts` with `bm25()`.

  Measured over 20k records: listings and content sorts 5-7x faster, writes
  ~19% faster, table bytes ~7% smaller, index bytes ~7% larger, and the
  file ~2% larger overall. Carrying the sort key on the filter indexes is
  what costs those bytes, and what makes a filter on a low-cardinality
  column — one entity, a handful of types, most records without a parent —
  an ordered index walk rather than a sort of everything it matched.

  Query results, ordering and cursors are unchanged. The stack file layout is
  not — an existing database is not readable by this version.

### Patch Changes

- [#258](https://github.com/haverstack/core/pull/258) [`5463fc1`](https://github.com/haverstack/core/commit/5463fc13e7e0f3e55c6c17bbab87ed6f4d7da7f4) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Stop `sanitizeFts5Query` collapsing on adversarial search text.

  Several rules re-scanned the same run of input once per starting position
  inside it, which is quadratic in that run — on text a caller types into a
  search box. A few hundred kilobytes of the right shape held the thread for
  seconds to minutes; the same inputs now take tens of milliseconds.

  This bounds the collapse, not the growth: sanitizing still costs a little
  more than proportionally as the search text grows, so bounding that text's
  length remains the caller's.

  The rewrites are unchanged for every input FTS5 would accept. A paren
  inside a `NEAR(...)` call now reads as grouping rather than being
  swallowed with the wrapper, since no input FTS5 accepts puts one there.

- Updated dependencies [[`e40e814`](https://github.com/haverstack/core/commit/e40e8143cda1b4a97ce930cd4e7f6d7b6b3f077f)]:
  - @haverstack/core@0.27.0

## 0.18.0

### Minor Changes

- [#256](https://github.com/haverstack/core/pull/256) [`0bd803f`](https://github.com/haverstack/core/commit/0bd803f607d39faa776d5dcc1cb8bcb722d99651) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Reshape `AdapterCapabilities` around the query surface each entry gates, and collapse the two content-filter flags into one ordered reach:

  ```ts
  type AdapterCapabilities = {
    filter: { content: 'none' | 'field' | 'path'; contentPresent: boolean; search: boolean };
    sort: { fields: NativeSortField[]; contentField: boolean };
    limits: { attachmentBytes: number | null; contentBytes: number | null };
  };
  ```

  `filter.content` replaces `contentFieldQuery` and `nestedContentQuery`, which were never siblings: path reach without field reach is not a state an adapter can be in, and two booleans could spell it. As one ordered value the rungs nest by construction, and the query layer compares against a rung instead of consulting one flag before the other.

  Every other entry is renamed for the query key it answers for — `filter.search` gates `filter.search`, `sort.fields` gates `sort.field` — so the capability a query needs is derivable from the query rather than memorized, and `APIAdapterCapabilityError.capability` now names it as a path (`'filter.contentPresent'`) rather than a flag. `limits` groups the two byte ceilings apart from the feature flags: nothing is refused for lacking one.

  `@haverstack/wire-types` exports `normalizeCapabilities()`, and `APIAdapter.open()` reads every discovery response through it. One rule now covers absent, malformed and unrecognized alike — each resolves to the least capable value it could stand for — where each key previously carried its own default at the call site, and three of them carried none at all: a discovery response omitting `maxAttachmentBytes` left `undefined` behind a `number | null`, which silently skipped the client-side upload pre-check instead of enforcing it. A `filter.content` rung a client does not recognize reads as `'none'` for the same reason silence does: refusing a query is recoverable, presenting an unfiltered superset as a filtered result is not.

  The wire shape of `capabilities` changes with the type, and `DiscoveryCapabilities` now types it as a foreign server may actually send it — every field optional, and loose where an unrecognized value is possible.

### Patch Changes

- Updated dependencies [[`0bd803f`](https://github.com/haverstack/core/commit/0bd803f607d39faa776d5dcc1cb8bcb722d99651)]:
  - @haverstack/core@0.26.0

## 0.17.0

### Minor Changes

- [#253](https://github.com/haverstack/core/pull/253) [`8a31b4e`](https://github.com/haverstack/core/commit/8a31b4ecb0117c86e1c5004c52f73fec9730f625) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Sort by a top-level content field: `query({ sort: { contentField: 'publishedAt', direction: 'desc' } })`. A consumer wanting a bounded page in a meaningful order previously had to page the whole matched set and sort it in memory — a cost that grew with the stack while the page stayed the same size.

  `QuerySort` gains a `contentField` member beside `field` rather than widening `field` to a string: a content field may be named `version`, and a `'content.'` prefix collides with the filter path separator. Over the wire the two are `?sortContent=` and `?sort=`, and a request naming both is refused.

  The ordering is defined once in core so no two adapters answer one query differently. A field orders as the kind its schema declares — dates as instants, booleans as false-then-true — a record holding no value at the field sorts last in both directions, numbers precede text where types disagree about a field name, and text orders by a case- and accent-folded key (`apple`, `Émile`, `Zebra`) rather than by code point. What that fold does not promise — locale tailoring, script-aware or natural-number ordering — is stated in `docs/spec/data-model.md` § Text ordering.

  SQLite-backed adapters materialize a `content_sort` index, maintained on every write alongside `file_refs`, and only for top-level scalars — the same line `file-ref` indexing draws.

  `AdapterCapabilities` gains `contentFieldSort`, and `sortableFields` is now enforced rather than merely declared: a sort an adapter has not declared throws `StackQueryError` instead of being answered in some other order. `sortableFields` is typed `NativeSortField[]`, since content fields are unbounded and an adapter that indexes content for sorting indexes every top-level scalar.

  `MemoryAdapter` now honors `sort`, where it previously returned insertion order whatever the query asked for.

### Patch Changes

- Updated dependencies [[`8a31b4e`](https://github.com/haverstack/core/commit/8a31b4ecb0117c86e1c5004c52f73fec9730f625), [`a9f6ebf`](https://github.com/haverstack/core/commit/a9f6ebfc63824d604cd96647aaf862c9ad362275)]:
  - @haverstack/core@0.25.0

## 0.16.0

### Minor Changes

- [#250](https://github.com/haverstack/core/pull/250) [`0c76cb7`](https://github.com/haverstack/core/commit/0c76cb7b51f2ea407521ae1df1ff0c8e5852d53e) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Add `Stack.getAttachmentRecords(fileId)`, the candidate set `firstRecordedAttachment()` orders: every `_attachment` record describing a file, family-wide by `baseId`, including soft-deleted and unlisted records, content-filtered only where the adapter declares `contentFieldQuery`, and cursor-walked to exhaustion. Sorted earliest-recorded first, so `records[0]` is the record that establishes the file's `mimeType` and the two helpers compose without the caller re-sorting. Core exported the tie-breaker but not the lookup that safely feeds it, leaving every server to re-derive a query with three ways to get it wrong.

  It lands on `Stack` and deliberately not on `StackClient`: the lookup answers a presentation question about an access decision already made, so a scoped version would impose a second, different permission check and silently drop metadata the requester is entitled to.

  `_attachment` lookups are now family-wide throughout, where they were pinned to `_attachment@1`. A record migrated to a later version of the family now establishes the file's `mimeType` (so a conflicting later upload is rejected, where it was previously accepted), is purged by `deleteAttachment()`, and is seen by `collectAttachmentGarbage()` — which previously could not discover a file whose only metadata record had been migrated.

  `StackRecordAdapter.deleteUnreferencedAttachmentRecords()` takes `metadataTypeIds: TypeId[]` in place of a single `metadataTypeId`. Core resolves the `_attachment` family to concrete typeIds before the call, so adapters still need no `baseId` concept of their own.

### Patch Changes

- Updated dependencies [[`0c76cb7`](https://github.com/haverstack/core/commit/0c76cb7b51f2ea407521ae1df1ff0c8e5852d53e)]:
  - @haverstack/core@0.24.0

## 0.15.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`896b516`](https://github.com/haverstack/core/commit/896b5167d68690a307cba430ded97268c83fe218), [`e4119ea`](https://github.com/haverstack/core/commit/e4119eaa03f0510aa773b31cf36e860541857517)]:
  - @haverstack/core@0.23.0

## 0.14.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`d945ded`](https://github.com/haverstack/core/commit/d945ded1ead75e6e3e11a6088afa72dd889c8342), [`65476bd`](https://github.com/haverstack/core/commit/65476bd3f7aa025cec0790653bcc9cdb691bfce1)]:
  - @haverstack/core@0.22.0

## 0.13.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`64dfb36`](https://github.com/haverstack/core/commit/64dfb3621635438c9529b4be134b60cf936fb152)]:
  - @haverstack/core@0.21.0

## 0.12.0

### Minor Changes

- [#227](https://github.com/haverstack/core/pull/227) [`59df7e6`](https://github.com/haverstack/core/commit/59df7e657a95cdc22a6f29c73c86e5d0e2d59b80) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Repair search text FTS5 cannot parse instead of failing on it, so `5" nails`, `cats AND`, `-cats` and `cats-dogs` search for the terms they name. Everything outside a phrase is now reduced to an allow-list rather than a list of metacharacters to strip: FTS5's column-filter syntax is wider than `colname:term` — `-name` and `{a b}` filter columns with no colon — so a leading minus and an ordinary hyphenated word were reaching the engine as column names. Also closes an odd trailing quote, drops operators left without an operand, writes back the `AND` a group needs beside it, and removes control characters, which truncate SQLite's C string. Text inside a phrase is left alone. Behind that, any parse failure still reaching the engine surfaces as `StackQueryError` (`bad_request`/400) rather than a raw engine error a server has no code to map — scoped to `filter.search`, the one filter carrying a query language, so a failure in a parameter-built clause is still reported as the bug it is.

### Patch Changes

- [#227](https://github.com/haverstack/core/pull/227) [`59df7e6`](https://github.com/haverstack/core/commit/59df7e657a95cdc22a6f29c73c86e5d0e2d59b80) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Reclaim a lock file that is not parseable JSON rather than failing to open the database. A lock file is written non-atomically, so a crash mid-write left a torn one that no error message offered a way past. The in-use error now also names the lock file to remove.
- Updated dependencies [[`59df7e6`](https://github.com/haverstack/core/commit/59df7e657a95cdc22a6f29c73c86e5d0e2d59b80), [`59df7e6`](https://github.com/haverstack/core/commit/59df7e657a95cdc22a6f29c73c86e5d0e2d59b80)]:
  - @haverstack/core@0.20.0

## 0.11.0

### Minor Changes

- [#225](https://github.com/haverstack/core/pull/225) [`46691c5`](https://github.com/haverstack/core/commit/46691c57f6b3b79f3d008fc29b2382c5eb3da006) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Make nested content queryable: a `filter.content` key is now a dot-separated
  path, and an array anywhere along it is matched element-wise. `contact@1`
  stores `emails` as `[{ value, label }]`, so "which contact has this address"
  is `{ content: { 'emails.value': 'ada@example.com' } }` rather than a fetch
  and an in-memory scan. Containment falls out of the same rule, so
  `{ content: { tags: 'starred' } }` matches a record whose `tags` array
  contains it.

  This replaces the reading in which a filter key named one top-level field
  literally: `{ content: { 'a.b': 1 } }` now asks for `b` inside `a` on every
  adapter, and a field literally named `a.b` is no longer writable. Paths and
  field names are kept unambiguous from the write side rather than by an escape
  convention: a content field name may no longer contain `.`, `[`, `]`, `$`,
  `"`, `*`, or `#`, at every depth and in a declared schema alike, with
  `StackValidationError`. An escape convention fails silently when app code
  builds a key from a variable name; a write-time rule fails loudly while the
  caller can still pick another name. The guarantee that no key is reinterpreted
  as syntax is kept: a segment is carried as a bound parameter matched against a
  key, never assembled into a path expression, and a key that cannot be a path
  is `StackQueryError` (400) rather than an engine error.

  Multi-segment keys are gated on a new `nestedContentQuery` capability rather
  than on a widened `contentFieldQuery`: a foreign server declaring the latter
  matches whole field names, and reading that as a promise of traversal would
  hand a client an unfiltered superset presented as a filtered result. A
  discovery response omitting the flag means `false`.

  A `null` filter value now reads as "no value at the path, or a value that is
  null", so a missing intermediate matches. A path is capped at 32 segments,
  the longest both SQLite engines can execute. Nested fields stay unindexed, and
  depth multiplies cost: each segment fans out across every element of an array
  it meets, so a server owes the bound in wire-format's Bounding query cost.
  A `file-ref` nested in an array or object is now reachable by a filter but is
  still not indexed as a reference.

### Patch Changes

- Updated dependencies [[`46691c5`](https://github.com/haverstack/core/commit/46691c57f6b3b79f3d008fc29b2382c5eb3da006)]:
  - @haverstack/core@0.19.0

## 0.10.0

### Minor Changes

- [#220](https://github.com/haverstack/core/pull/220) [`f568011`](https://github.com/haverstack/core/commit/f568011af1f3ba41ea4671cd879b845285574eba) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Match a `content` filter key as a literal top-level field name. The key is quoted and escaped into the JSON path rather than interpolated, so `{ 'a.b': 1 }` now selects the field called `a.b` instead of `b` nested inside `a`, a key like `arr[0]` selects that field instead of an array element, and a key that is not path-shaped (`$.`, a stray bracket) is an ordinary zero-match filter instead of a raw SQLite "bad JSON path" error. Brings both SQLite adapters in line with the literal lookup every other adapter performs.

### Patch Changes

- Updated dependencies [[`5324f8e`](https://github.com/haverstack/core/commit/5324f8ec4ef6ef2225f3c05661e3d3d1d860512b), [`d0c0bb2`](https://github.com/haverstack/core/commit/d0c0bb25bae95f1285e2b2a0db980d0c4d215ac2), [`5324f8e`](https://github.com/haverstack/core/commit/5324f8ec4ef6ef2225f3c05661e3d3d1d860512b)]:
  - @haverstack/core@0.18.0

## 0.9.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`d27cfe4`](https://github.com/haverstack/core/commit/d27cfe4fc09406abda36c1c93f071446e13ef7b8)]:
  - @haverstack/core@0.17.0

## 0.8.1

### Patch Changes

- [#215](https://github.com/haverstack/core/pull/215) [`c01f8de`](https://github.com/haverstack/core/commit/c01f8de8c3ddaa931e7de8b428d18fbe1eb4f38c) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Add `@haverstack/record-adapter-do-sqlite` — a `StackRecordAdapter` over Cloudflare
  Durable Objects' SQLite storage, for Workers deployments with no Node runtime
  available. Reuses `SharedSqlRecordLogic`, the FTS5 schema and strategy, the query
  builder, cursor codec, and row mappers from `@haverstack/sqlite-shared` — the same
  shared layer `record-adapter-sqlite` is built on, now via its `./record` subpath
  (the token-store and file-lock pieces stay Node-only and unreachable from this
  adapter's bundle). No lock file: a Durable Object id maps to exactly one running
  instance, so the platform itself is the single-writer guarantee. No persist/flush
  step: every write through `ctx.storage.sql` is durable by the time the call returns.

  `@haverstack/sqlite-shared`'s `SqlExecutor` gained a `transaction<T>(fn: () => T): T`
  primitive, replacing the raw `BEGIN`/`COMMIT`/`ROLLBACK` statements `record-logic.ts`
  used to issue directly. Durable Object SQLite storage rejects those statements
  outright and does not roll back a write on a later exception the way an open SQL
  transaction would (verified against the real Workers runtime) — its real primitive
  is `ctx.storage.transactionSync(fn)`, a callback boundary that three independent
  string-based `exec()` calls can't reach. `record-adapter-sqlite`'s executor
  implements `transaction()` as literal `BEGIN`/`COMMIT`/`ROLLBACK` around `fn()`,
  behavior-identical to what the inline code did before — its full test suite passes
  unchanged.

## 0.8.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`609c320`](https://github.com/haverstack/core/commit/609c320728ff47cae3997042685a9fc2f7a12150)]:
  - @haverstack/core@0.16.0

## 0.7.0

### Minor Changes

- [#209](https://github.com/haverstack/core/pull/209) [`9edf5d0`](https://github.com/haverstack/core/commit/9edf5d02925fc6db3d829c21e23150abf15d8a8f) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Add an `unlisted` state for records — reachable by ID, absent from enumeration by default.

  `StackRecord.unlistedAt` is a native field, orthogonal to `permissions`: it says nothing
  about who may read a record, only whether it is enumerable. A record with `unlistedAt` set
  is reachable by `get()` for anyone who may already read it, and excluded from an unfiltered
  `query()` and the change feed by default — the same posture soft delete already has.
  - `stack.create(typeId, content, { unlisted: true })` creates a record already unlisted, so
    there is no window where it exists and is briefly enumerable.
  - `stack.setUnlisted(id, unlisted)` toggles it on an existing record, gated exactly like
    `setPermissions()` under `ScopedStack` — both decide who can discover a record, not merely
    read one already found.
  - `RecordFilter.includeUnlisted` and `SubscribeOptions.includeUnlisted` opt a query or
    subscription back in. Unlike `includeDeleted`, `includeUnlisted` is refused to everyone but
    the stack owner acting alone under `ScopedStack` — enumeration standing rests on nothing but
    ownership, so no grant or delegation carries it.
  - The change feed matches `query()`'s exclusion, with one exception: marking a record unlisted
    emits a dedicated `unlist` op (kind `deleted`) so a subscriber that already knows the record
    is told to drop it; relisting emits `list` (kind `changed`), an ordinary upsert like
    `undelete`. Every other transition — created unlisted, an edit while already unlisted, a
    purge of a record that was never listed — needs no special-casing, since it falls out of
    checking the record's current state.

  See docs/spec/access-control.md § Unlisted records and docs/spec/events.md § The unlisted
  transition.

### Patch Changes

- Updated dependencies [[`9edf5d0`](https://github.com/haverstack/core/commit/9edf5d02925fc6db3d829c21e23150abf15d8a8f)]:
  - @haverstack/core@0.15.0

## 0.6.0

### Minor Changes

- [#207](https://github.com/haverstack/core/pull/207) [`7db6eaf`](https://github.com/haverstack/core/commit/7db6eaff9dd96eccbc9e96e7a104f3529aa708c9) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Relationship associations carry a discriminated `target` instead of a bare `recordId`

  A relationship's target now names which identifier space its value belongs to:
  `{ scope: 'record', recordId, stackUrl? }` for a Record here or in another stack,
  `{ scope: 'entity', entityId }` for a DID, and `{ scope: 'external', ns, id }` for
  anything outside the stack — an ATProto post, an ActivityPub actor, an email address,
  a URL. Core expresses the reference and never dereferences it, so no protocol is
  privileged.

  The `entity` arm closes a gap in the identity model rather than only enabling external
  references: group rosters stored member DIDs in a field typed `RecordId`, and the
  permission path compared the two as plain strings. A roster entry carrying a `record`
  target now confers nothing, even when its value equals a member's DID.

  `RecordFilter.relatedTo` moves with it. It names a label, a target, or both, and each
  is a pattern: a bare `label` matches every target under it, and an external target with
  no `id` matches a whole namespace. A `record` target with no `stackUrl` matches only
  local targets — absence names this stack rather than acting as a wildcard. Label-only
  and namespace-wide queries were not expressible before. "Carries any relationship at
  all" is deliberately not expressible, in line with `tags` and `hasAttachment`, which
  have no match-any form either.

  Reference-creation gating now applies only to a relationship naming a Record in this
  stack; the other arms name nothing core can resolve, so there is no access for the
  gate to protect. The SQLite association table gains `related_scope`, `related_ns` and
  `related_stack` columns, all part of the primary key — so two copies of one record on
  two networks are two associations rather than a silent no-op. Existing stack files
  predate those columns and must be recreated.

  Over the wire, the relationship filter's scope is implied by which parameters appear
  (`relatedTo`/`relatedToStack`, `relatedToEntity`, or `relatedToNs`/`relatedToId`), and
  a request mixing scopes is rejected with 400. At least one is always present, so the
  filter cannot encode to an empty query string and widen the query it meant to narrow.

  A target names exactly one thing, exactly one way, and both halves are enforced at
  runtime rather than only by the type — a target reaching a server in a request body,
  or a filter decoded from query parameters, is a plain object the type never saw. A
  `scope` outside the three, or an empty string where a target names something, is
  rejected with `StackValidationError`; a `relatedTo` naming neither a label nor a target
  is rejected with `StackQueryError` instead of matching every Record carrying a
  relationship. This stack is named by omitting `stackUrl`, never by sending an empty
  one: storage, association identity and the filter all read absent and empty as this
  stack, and reference-creation gating now reads them that way too, so both spellings of
  a local Record require read access to it.

### Patch Changes

- [#207](https://github.com/haverstack/core/pull/207) [`d69e53b`](https://github.com/haverstack/core/commit/d69e53b287394c968b960beafdda27d1123f8386) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Association query filters read through their indexes

  `tags`, `hasAttachment`, `attachmentFileId` and `relatedTo` were correlated
  `EXISTS` subqueries, which make SQLite scan every record and probe the association
  primary key for each. Phrased as semi-joins, the planner drives from the association
  side instead — reading the matching rows through `idx_assoc_kind_label`,
  `idx_assoc_kind_file_id`, `idx_file_refs_file_id` or `idx_assoc_related`, then looking
  up those records. The cost of an association filter becomes proportional to how many
  records match it rather than to how many the stack holds, so the gain grows with
  selectivity: the more precisely you ask, the more you save.

  Measured on 20k records with 4k associations, none of the four now needs a full table
  scan. `attachmentFileId` benefits most, at 8.8ms to 0.14ms, because SQLite resolves
  its two-sided condition as a multi-index OR across both indexes rather than scanning
  once and probing twice.

  Results are unchanged; this is the same set of records, found a different way.

- Updated dependencies [[`7db6eaf`](https://github.com/haverstack/core/commit/7db6eaff9dd96eccbc9e96e7a104f3529aa708c9)]:
  - @haverstack/core@0.14.0

## 0.5.1

### Patch Changes

- [#196](https://github.com/haverstack/core/pull/196) [`bc2224f`](https://github.com/haverstack/core/commit/bc2224f9dba882b3928d18a68d28d54fa966cb76) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Harden query sorting and the change-feed client.
  - Validate `sort.direction` (and `sort.field`) at the invariant layer: the
    types promise `'asc' | 'desc'`, but a type is not a runtime guard, and a
    SQLite record adapter interpolates the direction straight into `ORDER BY`.
    An out-of-range value is now refused with `StackQueryError` instead of
    reaching SQL, closing a blind-injection sink reachable from any untrusted
    caller (a delegated app, or a server mapping `?direction=`). The SQL query
    builder re-checks defensively.
  - Change-feed SSE decoder: hold a trailing `\r` across chunk boundaries so a
    CRLF frame split between its CR and LF decodes as one frame, and cap an
    unterminated frame's buffer so a peer that never closes one cannot exhaust
    client memory.
  - Change-feed client: report an unparseable record frame through `onError`
    and keep reading instead of dropping the connection; refuse a resume cursor
    outside the seq charset locally; and stop reconnecting after a fatal auth or
    authorization failure rather than looping with backoff.

## 0.5.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`d556069`](https://github.com/haverstack/core/commit/d5560696f3ec1d08e9d49f66b79cbf2f5036dfef)]:
  - @haverstack/core@0.13.0

## 0.4.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`779ddd6`](https://github.com/haverstack/core/commit/779ddd6599c8b9049ca6fbf1516a4a54705e9609)]:
  - @haverstack/core@0.12.0
