# @haverstack/core

## 0.50.2

### Patch Changes

- [#556](https://github.com/haverstack/core/pull/556) [`5637284`](https://github.com/haverstack/core/commit/5637284e00ce559989f62b57377ebbe78856c2be) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - Content that contains itself more than once is refused promptly with a `StackValidationError` naming the circular reference, instead of appearing to hang the write.

  `patchContent()` checks a patch's size after its content, as `create()` does. A patch that is both invalid and larger than `limits.contentBytes` now rejects with `StackValidationError` rather than `StackPayloadTooLargeError`.

## 0.50.1

### Patch Changes

- [#549](https://github.com/haverstack/core/pull/549) [`a55f1e3`](https://github.com/haverstack/core/commit/a55f1e372cf01250505a6b6472439c64c4d0258d) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - The README now appears on npm for every package, and a release is refused if any package lacks one.

## 0.50.0

### Minor Changes

- [#533](https://github.com/haverstack/core/pull/533) [`8c874e1`](https://github.com/haverstack/core/commit/8c874e16f1a73bfbcd8e3e91d2daf289d33a1b81) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - `@haverstack/core/did` exports `didFromPublicKey()`, which names the did:key of an Ed25519 public `CryptoKey`.

- [#528](https://github.com/haverstack/core/pull/528) [`a6b9e2d`](https://github.com/haverstack/core/commit/a6b9e2dcca8a497db459d3b0356d791faf2b6a87) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - An `_entity` card can record its identity's successor commitment. The new optional `successor` on `EntityContent` holds the commitment's envelope, base64url-encoded, and `Stack.open()`'s `ownerProfile` accepts it. It is immutable once set. A write that sets it is checked with the stack's `verifyDelegation` and refused with `StackConflictError` unless it is a one-link succession chain whose subject is the card's `did`, a `did:key`; a stack opened without `verifyDelegation` refuses every such write. Under `ScopedStack`, only the owner or the DID the card names, each acting alone, may set it, and anyone else gets `StackPermissionError`.

- [#526](https://github.com/haverstack/core/pull/526) [`9a33fc9`](https://github.com/haverstack/core/commit/9a33fc97564ea426f5a9727a7b88c106640c6e24) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - Members can find the stack's own roster. The new `getStackRoster()` on `StackClient` returns the `_group` record that `_config.rosterId` names, or `null` when none is designated or the caller cannot read it. `ScopedStack` gates and presents it as `get()` does. Being designated gives nobody read access, so a group its members should see needs a `read` permission of its own.

  Over the wire it is the new `GET /roster`, which answers with the record, or `404` when there is no roster the caller can read. `APIAdapter.getStackRoster()` calls it, `@haverstack/wire-types` exports `WireRosterResponse`, and `@haverstack/conformance-fixtures` exports `getRosterFixtures`. A server must add the endpoint. An adapter may implement the optional `getStackRoster()` on `StackRecordAdapter`, and `Stack` then asks it instead of reading `_config`.

- [#529](https://github.com/haverstack/core/pull/529) [`0e9ab13`](https://github.com/haverstack/core/commit/0e9ab1303540f06e156bc04740a46cc11b198f05) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - The governance log is served over the wire. The new `GET /governance` takes `after` and `limit` and answers `{ entries, cursor }`. A server may return a page shorter than the `limit` asked for, and `cursor` is `null` only at the end of the log. It answers `403` to a requester who may not read the log, `404` when no roster is designated (or the requester may not learn of it), and `400` for a bad window. A server must add the endpoint, and one built on core answers it from `ScopedStack.getGovernanceLog()`.

  `APIAdapter.getGovernanceLog()` calls it and follows the cursor, so a member connected to a server gets the same log a local caller does. `@haverstack/core/wire` exports `parseGovernanceLogParams()`, `@haverstack/wire-types` exports `WireGovernanceLogEntry`, `WireGovernanceLogResponse` and `serializeGovernanceLogEntry()`, and `@haverstack/conformance-fixtures` exports `getGovernanceLogFixtures`. An adapter may implement the optional `getGovernanceLog()` on `StackRecordAdapter`, and `Stack` then asks it instead of reading the journals.

- [#527](https://github.com/haverstack/core/pull/527) [`08f0b8a`](https://github.com/haverstack/core/commit/08f0b8acadd40e1da11b7f3d57caa26406feb97c) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - Members can read the governance changes made while they were members. The new `getGovernanceLog({ after?, limit? })` on `StackClient` returns `{ entries, cursor }`, oldest first, where each entry is `{ recordId, entry }` and `entry` is a `RecordJournalEntry`. It covers every write to the roster `_config.rosterId` names, every write to a `_grant` whose grantee is that roster, and every change of `rosterId`. It is a view over existing journals and writes nothing.

  A member of the roster, past or present, sees the entries from while they were on it, authority elements included. The owner acting alone sees every entry. An app acting for someone else is refused with `StackPermissionError`, and a stack with no roster designated is refused with `StackNotFoundError`. The new types are `GovernanceLogEntry`, `GovernanceLogPage` and `GovernanceLogQuery`.

- [#540](https://github.com/haverstack/core/pull/540) [`05c9975`](https://github.com/haverstack/core/commit/05c99758ff7a86df60b8fc6010b0297f8c31d654) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - A Group can state its own rules for changing its roster. A `_charter` Record, a new built-in system type that only the owner acting alone may write, names a `_group` and lists which of `add-member`, `remove-member`, `add-admin`, `remove-admin`, `delete` and `undelete` need whose approval: a `count` of admins or members, or a share they must exceed (`moreThan`). `ScopedStack` enforces it. An action with no rule still takes one admin, and a Group with no charter behaves as it did. The owner is bound by none of it.

  The requester approves a change by making it, and everyone else with a ballot on an `org.haverstack/poll@1` linked to the Group, whose option `id` is `charterOptionId(groupId, change)`. Making the change spends the approval.

  `adminTermDays` limits an admin's standing, which lapses to a member's for every access decision, group management and signed delegations acting as the stack's owner included.

  `CHARTER_TEMPLATES` has starting points: `twoAdmins`, `recall` and `yearlyTerms`. The governance log includes the charter of the stack's own roster.

- [#530](https://github.com/haverstack/core/pull/530) [`93359fb`](https://github.com/haverstack/core/commit/93359fb131afabed3a793ac18a6789849c40735a) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - A stack can record that one identity follows another. `succeed([commitment, succession])`, on `Stack` and `ScopedStack`, checks the chain with the stack's `verifyDelegation`, its time bounds and its revocations, requires its root to be the commitment on the old DID's `_entity` card, and writes one `_succession` Record, a new built-in system type. It creates a card for the new DID when there is none. Under `asActor()`, only a session whose subject is the chain's audience may call it. Succession is one-shot: a DID that has succeeded another can't set a `successor`. `getSuccession(did)` returns `{ from, to }` or `null`. Both methods are on `StackClient`, so a custom implementation must add them.

  Delegations with a link issued by a succeeded DID are refused with `DelegationRefusedError`. For this, `VerifiedDelegation` gains `issuers`, the DID that issued each link, root first. `delegationVerifier()` reports it, and a custom `DelegationVerifier` must too.

- [#535](https://github.com/haverstack/core/pull/535) [`2d6f6c4`](https://github.com/haverstack/core/commit/2d6f6c4711cdb904d4b8f9cdb342fb86e9ae84fa) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - Succeeding the stack owner's identity moves ownership. When the old DID is `_config.ownerEntityId`, `succeed()` sets it to the new DID, along with the grants, permission elements and roster entries naming the old one. The new DID's card becomes the owner card that `getOwnerEntity()` returns and `ownerProfile` adopts, the reserved owner DID is the new one, and sessions for the old DID lose owner standing at their next operation. Every other write still refuses to change `ownerEntityId`.

  An adapter's `ownerEntityId` now follows a `patchContent()` on `_config` that changes it, and the conformance suite checks that. `APIAdapter.succeed()` updates the adapter's `ownerEntityId` when it presents the owner's own succession.

  A client that pins a server with `APIAdapter`'s `ownerEntityId` option, or passes a plain-string `ownerEntityId` to a local adapter's `open()`, must update the DID it expects after the owner is succeeded, and gets `OwnerMismatchError` until it does.

- [#524](https://github.com/haverstack/core/pull/524) [`0212878`](https://github.com/haverstack/core/commit/02128783e39bc16e311dfc96f582e114591428c9) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - In a stack whose `_config.rosterId` names a roster, a signed delegation acting as the stack's owner holds only while its principal is an `admin` on that roster. Removing someone from the roster, or pointing `rosterId` at a Group they don't administer, refuses their delegation with `DelegationRefusedError` at the next operation, ends a live subscription at its next delivery, and makes `verifyDelegationChain()` refuse it too, all without the owner's key. The rule only withdraws authority: issuing a delegation still needs the key, and a `_revocation` still refuses one whoever is on the roster. A stack with no `rosterId`, and a delegation from any other subject, are unaffected.

- [#538](https://github.com/haverstack/core/pull/538) [`7da5404`](https://github.com/haverstack/core/commit/7da5404d550a698625132ade681432091ecc03c8) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - Seal the content of the few Records a group would rather its host couldn't read. The new `@haverstack/core/seal` encrypts content in the client as a standard JWE (`dir`, `A256GCM`), so any client holding the key can open it. `sealContent(key, { recordId, type, content })` validates content against its Type and seals it for one Record; `openContent(keys, { recordId, content })` returns `{ typeId, content }`, or throws `SealedContentError` with the code `malformed`, `unknown-key`, `not-authentic` or `wrong-record`. A sealed Record is stored under an ordinary Type whose schema is `SEALED_SCHEMA`, which `isSealedType()` recognizes. A `SealingKey` is a key id and two callbacks, so core never holds the key; `generateSealingKeyBytes()`, `sealingKeyFromBytes()` and `sealingKeyId()` cover a key held in process. Servers and adapters need no change.

- [#518](https://github.com/haverstack/core/pull/518) [`c190558`](https://github.com/haverstack/core/commit/c190558980d96f312dd55d45098c715d49add89b) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - `_config` can name the stack's own roster. The new optional `rosterId` on `ConfigContent` is the ID of the one `_group` record in the stack that says who its members are. The owner acting alone sets, changes or clears it with `patchContent('_config', { rosterId })`. A malformed ID is refused with `StackValidationError`, and one naming no live `_group` in the stack with `StackConflictError`, `restoreVersion()` included. While `_config` names a group, nobody can soft-delete it, purge it or migrate it out of `_group`: each throws `StackConflictError` until the designation is cleared or changed.

  `ScopedStack` now refuses every write to `_config` unless the owner is acting alone, whatever the record's permissions say. A refused write or history read of `_config` throws `StackPermissionError` even for a requester who cannot read it, where it threw `StackNotFoundError`.

- [#531](https://github.com/haverstack/core/pull/531) [`14b97a8`](https://github.com/haverstack/core/commit/14b97a832a6854e1238de3de94ec20498f15a6db) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - `succeed()` moves the old DID's authority to the new one. Grants, record-level permission elements and `_group` `member`/`admin` entries naming the old DID name the new one afterwards, as ordinary journalled writes; one the new DID already holds is not duplicated. Moves left undone by a failure are finished by calling `succeed()` again with the same chain.

  `createdBy`, `updatedBy`, journal actors and version snapshots keep the old DID. For access decisions the new DID counts as the author of what the old one wrote, and the old one no longer does: this covers `-own` actions, resharing, and downloading one's own upload.

  A `Reach`'s `authored` arm takes `subjectIds`, a list, in place of `subjectId`. An adapter implementing `queryReadable()` matches a Record whose `createdBy.subjectId` is any of them, and an empty list matches none.

- [#532](https://github.com/haverstack/core/pull/532) [`bd28628`](https://github.com/haverstack/core/commit/bd286286edffa0816a374ad2ebf751c9821fa49a) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - A succession can be presented to a served stack. The new `POST /identity/succeed` takes `{ delegationChain }`, encoded as `/auth/token` encodes one, from a session whose subject is the chain's audience, and answers `{ from, to }`. A refused chain is `401` with code `invalid_delegation`, and one that contradicts what the stack holds is `409`. Presenting a recorded succession again answers `200`, even once its link has expired or been revoked. A server must add the endpoint, and one built on core answers it from `asActor(session).succeed(chain)`.

  `APIAdapter.succeed(chain)` calls it, rejecting with `DelegationRefusedError` or `StackConflictError`. `@haverstack/core/wire` exports `parseSucceedBody()` and `WireSucceedRequest`, `@haverstack/wire-types` exports `WireSucceedRequest` and `WireSucceedResponse`, and `@haverstack/conformance-fixtures` exports `succeedFixtures` and the real envelopes they carry.

- [#517](https://github.com/haverstack/core/pull/517) [`9bc052b`](https://github.com/haverstack/core/commit/9bc052b94c26d2eae2b9510fbd9d71f76c7f8d72) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - An identity can name its successor with UCAN delegations. `@haverstack/ucan` exports `SUCCEED_COMMAND` (`/haverstack/identity/succeed`), `issueSuccessorCommitment()` and `issueSuccession()`, whose output together is a chain from the old DID to the new one. `VerifiedDelegation` is now a union on `kind`: `VerifiedRecordDelegation`, with the fields it had, and `VerifiedSuccession`, without `families` or `verbs`. A custom `DelegationVerifier` must report `kind: 'record'` for the chains it accepts today. A session carrying a succession is refused with `DelegationRefusedError`.

  `delegationVerifier()` refuses a chain with a link naming `/haverstack` or `/`, which cover succession as well as the record verbs. Delegate `/haverstack/record` instead.

### Patch Changes

- [#525](https://github.com/haverstack/core/pull/525) [`b086b67`](https://github.com/haverstack/core/commit/b086b67ac31099534e2d4bd3b7b1c179efcaffec) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - Source comments call the arrangement of a stack's SQLite database its "storage format", and the number naming it the "format version", as `docs/spec/portability.md` § The portable format defines them. No behavior changes.

## 0.49.0

### Minor Changes

- [#513](https://github.com/haverstack/core/pull/513) [`d499fb1`](https://github.com/haverstack/core/commit/d499fb1aba8e968102eb6bd1bbd313ee6a75012e) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - A collection reads a record's history. `getVersion()`, `getVersions()` and `getJournal()` join `Collection<C>`, and a snapshot reads as `restoreVersion()` would bring it back: migrated in memory to the handle's version as a `CollectionVersion<C>`. A snapshot at a newer version makes `getVersion()` throw `MisfitError` and appears in `getVersions().misfits` as a `VersionMisfit`. A snapshot from before the record entered the family is `null` from `getVersion()` and left out of `getVersions()`. For a record outside the family, `getVersion()` answers `null` and `getVersions()` and `getJournal()` throw `StackNotFoundError`. `getJournal()` returns `StackClient.getJournal()`'s entries unchanged.

  `MisfitError.record` is now optional: the error carries either the `record` or the `snapshot` that does not fit, so TypeScript code reading `err.record.id` needs a check. Only `getVersion()` throws one with a `snapshot`.

### Patch Changes

- [#515](https://github.com/haverstack/core/pull/515) [`24b9cd0`](https://github.com/haverstack/core/commit/24b9cd0caebedefbedb7bd85a939f54a341f68c9) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - The doc comment on `MigrationBuilder.derive` says what deriving a field costs a content query: a filter or sort on that field leaves older versions out, reported through `skipped.older`, until `migrateAll()` migrates them. The README's reading-list example warns that the app is behind on `misfits.length > 0 || page.skipped?.newer`, since a content query reports newer versions through `skipped.newer`.

- [#516](https://github.com/haverstack/core/pull/516) [`017e382`](https://github.com/haverstack/core/commit/017e382e8cb06dcc4545bd854c27cbe7bb3e0604) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - The README's reading-list example requests `_attachment` in its manifest, since uploads are `_attachment` records and `putAttachment()` is refused without a create grant. It also says which query reports newer-version records where: an unfiltered one in `misfits`, a content filter or sort through `skipped.newer`. The manifest is typed `DeepReadonly<AppManifest>`, so the example compiles with type handles in `types`.

## 0.48.0

### Minor Changes

- [#495](https://github.com/haverstack/core/pull/495) [`dcfbf02`](https://github.com/haverstack/core/commit/dcfbf02ac837ae3fcdcc3660b729cdf9ac9059a7) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `@haverstack/core/wire` exports `contentDispositionFilename()`, the one encoder for an attachment filename in `Content-Disposition`: a quoted ASCII fallback plus an RFC 8187 `filename*`. `attachmentContentDisposition()` builds a download's header from it — every download now carries one, `inline` unless the type was forced — and `APIAdapter` now sends it on upload. `parseUploadFilename()` is renamed `parseContentDispositionFilename()`, beside the encoder it inverts, and decodes `filename*` only when its charset is UTF-8. Download fixtures pin the disposition and filename on forced and inline downloads alike, and upload fixtures expect the new header.

- [#502](https://github.com/haverstack/core/pull/502) [`cfd7a72`](https://github.com/haverstack/core/commit/cfd7a7209dd543adb69b2b06aadcc2995c6c542a) Thanks [@cuibonobo](https://github.com/cuibonobo)! - A subject's signed delegation can let an app act for them. A `Session` is an `Actor` with an optional `delegationChain`; `TokenSession` is one with `principalId` populated, and both `asActor(session)` and `StackTokenStore.createToken(session)` take it. `Stack.open(adapter, { verifyDelegation })` takes the verifier that reads a chain — its signatures, links, families, verbs, time bounds and each link's CID — and core decides whether it holds, against one clock and the stack's own revocations. Every verb of a delegated view checks it first, so a chain that no longer holds earns the new `DelegationRefusedError` (an authentication failure, answered with 401) from every verb alike, a session on a stack without a verifier included, and a subscription checks it at each delivery, ending on a refusal. `Stack.verifyDelegationChain(chain, { principalId, subjectId? })` asks the same in one call, present exactly when the stack has a verifier. A delegation must name its families, and each is read as a grant naming the principal, through the same per-grant check a stored grant goes through; a chain that conveys nothing by that reading is refused. `verifyAuthChallenge()` takes a `verifyDid` callback that, when given, decides every DID. A `DidCredential` may carry a `delegationChain`, and `parseAuthTokenBody()` reads one. New `_revocation@1` system type, ungrantable and written by the owner alone like `_grant`: a live one naming any link's CID refuses the chain. New exported types: `Session`, `VerifiedDelegation`, `DelegationVerifier`, `RecordVerb`, `DidSignatureVerifier` and `RevocationContent`.

- [#505](https://github.com/haverstack/core/pull/505) [`31bf34f`](https://github.com/haverstack/core/commit/31bf34fd0474fb5a8b5d1676454e90cb0a8fa3af) Thanks [@cuibonobo](https://github.com/cuibonobo)! - A migration now declares where each of the target's fields comes from, instead of listing steps. `migration(from, to, declare)` passes `declare` a builder typed by both handles, and `declare` returns `fields({ … })`, one origin per field: `field(source)` or `field(source, table)` for a source field, renamed or remapped; `constant(value)`; `derive(fn)`; or `absent()` for no value. For example, `migration(BookV1, Book, ({ fields, field }) => fields({ status: field('status', { done: 'finished' }) }))`.

  Every origin reads the record as stored, so a declaration has no order and names each field once. The compiler checks each origin against the field it is declared for: target and source field names, a constant's type, what a `field()` carries and a table's keys and values, and what a `derive` returns, so a `derive` from free text into an enum must map every value, and a `field()` from free text into an enum does not compile. A target field the declaration leaves out is carried from the source field of the same name, and may be left out only where that carry would compile as a `field()`: any other, including one the source does not declare, required or optional, must be named, so a rename cannot be left out. A source field the target does not declare is removed without being named.

  The `rename`, `map`, `add`, `drop` and `derive` exports, the step types and `Migration.steps` are removed; `MigrationBuilder`, `MigrationFields`, `DeclaredFields` and `Origin` are exported.

- [#508](https://github.com/haverstack/core/pull/508) [`0e71dfb`](https://github.com/haverstack/core/commit/0e71dfbcbb5ffa15c8dc328dbeaf6165b7f05e6a) Thanks [@cuibonobo](https://github.com/cuibonobo)! - A failed migration names its record. Whatever stops `migrateAll()`, a `presentAt: 'latest'` read, or a collection's read or migrate-then-patch — a migration step that throws, or a check on the write — now carries the record's id and both TypeIds before its message, and what was thrown as its `cause`. It is always a `StackError`: one that already is keeps its class, code and fields; anything else a migration step throws, an app's own error or a non-Error, now arrives as a `StackMigrationError`.

  `presentAt: 'latest'` and `migrateAll()` now migrate a family to one target: the end of the registered chain from the family's top, the highest version the app instance defines or a migration passed to it names. A collection's target stays its handle. `migrateAll()` refuses a stored record no migration carries to that target, where it used to skip it, and a `presentAt: 'latest'` read refuses one rather than stopping short of the target.

- [#512](https://github.com/haverstack/core/pull/512) [`4461d9f`](https://github.com/haverstack/core/commit/4461d9fae941d345f382df324ae2669d0d030ac4) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Every parameter of the app-facing API (`StackClient`, `Stack`, `ScopedStack`, `Collection`) and of the adapter contract now accepts its readonly form, at every depth, so a list written `as const` is accepted without a cast: a manifest's `types` and `requests`, a grant's `actions`, association and access edits, `create()`'s `associations` and `permissions`, typed content, query filters and a subscription's `kinds`. `issueDelegation()` and `validateChain()` in `@haverstack/ucan` do the same for a policy, its `meta` and a chain.

  The readonly form is the new exported `DeepReadonly<T>`, and every data parameter is written with it, options included. `ReadonlyTypeSchema` and `ReadonlyFieldDef` are removed; write `DeepReadonly<TypeSchema>`. Named shapes no longer spell `readonly`: `DefineTypeOptions.schema`, `StackOptions.migrations`, `ElementWriteOptions.expectSet`, `VerifiedDelegation`'s `families`, `verbs` and `cids`, `Session` and `DidCredential`'s `delegationChain`, `ucan`'s `ValidChain.delegations` are plain arrays, `ucan`'s `Delegation` is no longer `Readonly`, and `validateChain()` returns a copy of the chain it was given. `@haverstack/core/testing` exports `ReadonlyRejecters<T>`, which names the methods of `T` that refuse a readonly argument, for pinning an adapter class in a type test.

  What a callee keeps now shares no object with its caller. `MemoryAdapter` kept the arrays it was handed and returned its stored objects, so a caller's later change reached the store; the SQLite adapters returned the caller's own record from `createRecord()` and `importRecord()`; and `Stack` cached the schema object passed to `defineType()` and returned its cached Types from `getType()` and `listTypes()`. A subscription kept the caller's filter, and a scoped view from `asActor()` kept the caller's delegation chain, which it re-verifies on every operation. Each now copies what it keeps and what it returns with the new exported `copy()`, whose result type `Owned<T>` removes `readonly` at every depth, and the adapter conformance suite tests both directions.

  A value the library freezes is typed `DeepReadonly<T>`: `TypeHandle`, `Migration`, `MigrationBuilder` and `FieldOrigin`. `typeHandle()` takes its options as one inferred `DeepReadonly` object. `applyMergePatch()`, `isAuthorityAssociation()`, `listBlobs()` on `Stack`, `ScopedStack`, `MemoryAdapter` and `APIAdapter`, `Stack.verifyDelegationChain()`'s `expect`, and `@haverstack/ucan`'s `ChainOptions` and `didVerifier()` options now take `DeepReadonly` parameters too, and `applyMergePatch()` returns `DeepReadonly` content, since it shares the values it was handed. `capabilities`, `ownerEntityId` and `writers` on `StackClient` and `StackRecordAdapter` are no longer `readonly`. An install plan's `manifest` is a plain copy, no longer frozen: an approval applies a manifest only when its plan has the approved fingerprint. `copy()` keeps a function as it is rather than refusing it.

- [#495](https://github.com/haverstack/core/pull/495) [`dcfbf02`](https://github.com/haverstack/core/commit/dcfbf02ac837ae3fcdcc3660b729cdf9ac9059a7) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Migrating a record is gated once on `ScopedStack`: only the owner acting alone, or an installed app migrating a live record within its own families, may do it. `commitMigration()` and a `restoreVersion()` of a snapshot from another family both pass the write gate and then this one, so write access in the family a record was migrated into no longer moves it back into a family the requester does not reach, and the destination family's binding fields are checked against the family being restored into. A restore within the family stays an ordinary write. `commitMigration()` now answers a requester who cannot read the record as for a missing one, as every other write does.

## 0.47.0

### Minor Changes

- [#487](https://github.com/haverstack/core/pull/487) [`e75fd78`](https://github.com/haverstack/core/commit/e75fd787d653e0ef9257832121d3d5c7e90fdd35) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `StackClient` is now everything a session can ask of a stack, and `ScopedStack` decides each one, so a server built on it makes no ownership or permission determination of its own. `StackClient` gains `defineType()`, `getType()`, `listTypes()`, `typeIsCompatible()`, and the optional `listBlobs()` and `head()`, which `Stack` has exactly when its adapter does and `ScopedStack` exactly when its `Stack` does. `ScopedStack` refuses `defineType()`, `listBlobs()` and `head()` to all but the owner acting alone.

  `ScopedStack.answerInstall(manifest)` answers an install request for the session's own key, `installed` or `pending`, refusing anonymous and delegated sessions.

  `createOptionsFromWireRecord(body, scoped)` takes the `ScopedStack` the server will create through, in place of a session and the owner's id, and reads its new `ownerActingAlone`. `isOwnerActingAlone()` is removed.

  `InstallRequestResult` is exported from `@haverstack/core` instead of `@haverstack/adapter-api`.

  `MemoryAdapter.head` in `@haverstack/core/testing` is now an optional field, as `listBlobs` is, so a test subclass can remove it; a caller invoking it directly asserts it present (`adapter.head!()`).

## 0.46.0

### Minor Changes

- [#484](https://github.com/haverstack/core/pull/484) [`eeeaf69`](https://github.com/haverstack/core/commit/eeeaf694bac965db1756952919de1f2cbbf77f0a) Thanks [@cuibonobo](https://github.com/cuibonobo)! - The owner acting alone reads a soft-deleted Record whole under `ScopedStack`, on every channel: `get()`, `query()`, a soft delete's answer and the change feed. They hold the unscoped `Stack`'s standing, which projects nothing, so a hosted stack read over the wire is read as it is stored. Everyone else, a delegated owner included, still reads the tombstone. Deletion stays visible: a soft-deleted Record is excluded until a read passes `includeDeleted`, and carries `deletedAt` when it does.
  - A copy out of a hosted stack carries soft-deleted Records whole, and `Stack` over `APIAdapter` opened as the owner reads them as it does over a local adapter. Collection there no longer misses what a soft-deleted Record references.
  - `getEntityByDid()` finds a soft-deleted card for every reader who may read it, as `identity.md` says it should: the tombstone to anyone else, the card whole to the owner acting alone. `ScopedStack` matches the card as stored, then gates and presents it as `get()` does; it matched after presenting, against a tombstone's emptied `did`, and so found none.
  - Fixtures: `delete-record-soft` and the change feed's delete mutation are answered whole to the owner; `get-record-after-soft-delete` names a non-owner requester and keeps the tombstone; `get-record-after-soft-delete-owner` is new.

## 0.45.0

### Minor Changes

- [#482](https://github.com/haverstack/core/pull/482) [`fae64b4`](https://github.com/haverstack/core/commit/fae64b480a193eb71fbf7ebb56d3da11d56f9f2f) Thanks [@cuibonobo](https://github.com/cuibonobo)! - A hosted stack's owner can copy it out over the wire with `copyStack(host, create)`.
  - `head()`, an optional adapter method, says where a store's writes stand: the same string until anything is written, a different one after. A head read while a write is in flight matches no other. Every local adapter has one, counted by `trackWrites()` in `@haverstack/core/adapter`, which wraps each write method listed by the new `StoreWriteMethod` type; `combineAdapters()` and `LocalAdapter` combine both halves'.
  - `copyStack()` reads the source's head before and after, and refuses with `StackConflictError` if they differ. A source or target without `head()` is refused with `InvalidAdapterError`.
  - `listBlobs({ afterFileId?, limit? })` pages in `fileId` order on every blob adapter. `blobWindow()`, `FILE_ID_RE` and `assertFileId()` in `@haverstack/core/adapter` are shared by the blob adapters.
  - `GET /blobs` and `GET /head` serve the owner acting alone, advertised in discovery as `blobs: { list: true }` and `head: { read: true }`. `APIAdapter.listBlobs()` and `APIAdapter.head()` are present only when advertised. `@haverstack/wire-types` adds `WireBlobsResponse`, `WireHeadResponse`, `serializeBlobInfo()`, `supportsBlobListing()` and `supportsHead()`; `@haverstack/core/wire` adds `parseBlobsParams()`.
  - Every record adapter states `writers: 'owner' | 'shared'`, who writes its store. `Stack` reads it, not the presence of `subscribeChanges()`, to refuse scoping a shared stack, and refuses `subscribe()` with `StackBadRequestError` on a shared stack with no relay. `APIAdapter` is `'shared'`, and its `subscribeChanges()` is present only when discovery advertises a feed; `requestInstall()` likewise only when discovery advertises install requests. `APIAdapterCapabilityError` is removed.
  - Conformance fixtures for both endpoints and their discovery keys; the adapter conformance suites check that `head()`, where an adapter has one, moves on every write method and stands still across reads.

## 0.44.0

### Minor Changes

- [#478](https://github.com/haverstack/core/pull/478) [`f1985fd`](https://github.com/haverstack/core/commit/f1985fdf6af7308c8f6f49e44ae5d06e911177df) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Every install apply names the plan it approves. `installApp(manifest, { did, fingerprint })` replaces `installApp(plan)`: it plans the manifest again for `did` and refuses with `StackConflictError` unless the result is the plan whose `fingerprint` it was given, so a server that shows the owner a plan in one request and applies it in another checks the approval exactly as an in-process caller passing `plan.fingerprint` does. `InstallPlan` carries that `fingerprint`: a SHA-256 over the plan the owner sees, in canonical form — schemas by `schemaHash`, every list as a set — with no Record's `version` in it, so neither a reordering store nor an edit no plan shows makes an approval stale. A list of requests is held to one rule wherever it is written — a manifest or an `_install` Record: each request a grant `grantType()` would accept, each family requested once, and an `_install`'s `defines` listing each version once. An action list is a set written without repeats: `grantType()`, a `_grant` write, a manifest's requests and an `_install` write all refuse an action named twice with `StackValidationError`, a stored list still read as a set. A manifest's refusals are reported together, each at its path in the manifest. `InstallAppOptions` is exported from `@haverstack/core`.

- [#481](https://github.com/haverstack/core/pull/481) [`c4ed857`](https://github.com/haverstack/core/commit/c4ed857a27ee0faea99b425afded4e4bae70e389) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Every immutable field follows one rule. `_config.ownerEntityId`, the `did`/`appId` bindings and `_attachment`'s `fileId`, `mimeType` and `size` are declared in one table and checked on `patchContent()`, `restoreVersion()` and `commitMigration()` alike; a migration is asked over the family the record leaves.
  - Changing or clearing an immutable field throws `StackConflictError` (`409 conflict`) with the message `Cannot change <family>.<field>: it is immutable once set.` Bindings and attachment fields previously threw `StackValidationError` (422).
  - A new `_attachment` record whose `mimeType` conflicts with the one established for its `fileId` throws `StackConflictError` (`409 conflict`) instead of `StackValidationError` (422), like a second claim on a DID binding.
  - Restating a stored value is no change: a patch that sends an `_attachment` record's current `mimeType` is accepted.
  - Every content write — create, patch, restore and migrate — asks the same claim checks: binding uniqueness, and `mimeType` establishment for a record entering the `_attachment` family. `restoreVersion()` previously skipped attachment fields, binding uniqueness and `mimeType` establishment.
  - A write that would change several immutable fields is refused naming the first.
  - Fixtures: `error-validation-attachment-mimetype-conflict-on-create` is renamed `error-conflict-attachment-mimetype-on-create` and answers 409; `error-validation-attachment-mimetype-immutable-on-update` is replaced by `error-conflict-attachment-mimetype-change`; `error-conflict-config-owner-change` carries the shared message.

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

- [#468](https://github.com/haverstack/core/pull/468) [`7f3d108`](https://github.com/haverstack/core/commit/7f3d108100dbb7a358fdc8d1bb6e3edb2455ec45) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Authority is gated the same way whenever it is written.
  - Resharing needs read on the Record: `editAccess()`, `setAccess()` and `setUnlisted()` refuse a creator who cannot read their Record, such as one removed from the roster that conveyed it, or a drop-box contributor.
  - `permissions` and `unlisted` at `create()` pass the same gate, asked of the Record the create would make.
  - A roster entry no longer counts on the principal's side of a delegated request, so a delegated app neither manages a `_group` nor creates one, even with its own DID on the roster. The owner's own software acting for a subject still can.

- [#477](https://github.com/haverstack/core/pull/477) [`2169cff`](https://github.com/haverstack/core/commit/2169cff10f9c30bc44966c8ce90f5394cf50620d) Thanks [@cuibonobo](https://github.com/cuibonobo)! - A time value carries what it means: a `date`'s form says whether it is a moment, a calendar day or a wall-clock reading (see docs/spec/data-model.md § Types). Nothing reads a stack-wide timezone, so `_config` holds only `{ ownerEntityId }`.
  - `timezone` is removed from `ConfigContent` and the `_config@1` schema, from every adapter's `open()` options, from `stack.timezone` and `StackRecordAdapter` and every adapter that exposed it, and from the discovery response (`DiscoveryResponse` and the discovery fixtures; `discovery-omits-absent-timezone` is removed).
  - `StackIdentity` and `identityOf()` are removed: `ConfigContent` is what an adapter holds, and `newStoreSeed()` stores the one it is given whole.

## 0.43.0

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

- [#465](https://github.com/haverstack/core/pull/465) [`ffc1b1a`](https://github.com/haverstack/core/commit/ffc1b1a17d3cae8878a44a61603480e5fd4568f7) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `Stack` resolves every query default before an adapter sees the query: the sort (`createdAt`, newest first, when none is named), its direction, and the page size (50, capped at 1000). `queryRecords()` and `queryReadable()` take an `AdapterQuery` whose `sort` and `limit` are always present, built by `resolveQuery()`, which `@haverstack/core/adapter` exports beside `AdapterQuery` and `AdapterSort`. No adapter carries a default of its own, and `APIAdapter` always sends the sort, direction and limit.

  `createdAt` is the floor of `sort.fields`: every adapter orders by it, and `normalizeCapabilities()` reads it into any list a server declares. The conformance suite checks that an adapter declares it.

  Every query entry point runs two checks, both exported from `@haverstack/core/adapter`: `resolveQuery()` for the query's shape, and `assertQueryCapabilities(query, capabilities)` for its filter and sort together. `assertSortCapability` is no longer exported. A sort must name exactly one of `field`, `contentField` or `contentFieldByType`, so a `direction` alone, in process or as `?direction=` on the wire, is refused.

  Every `limit` — on `query()`, `getVersions()` and `getJournal()` — is a positive integer, and anything else is refused with `StackBadRequestError` by `Stack`. A journal `limit` of 0 is now refused. The wire parsers decode shape only and leave the range to `Stack`: `parseQueryBody()` decodes a numeric `limit` as given, and `parsePositiveInt` is renamed `parseUnsignedInt`, since it always accepted 0.

  `APIAdapter.queryRecords()` trusts the query it is given. `Stack` has already checked it against `APIAdapter`'s capabilities, so a query the server cannot answer is refused with the same `StackBadRequestError`, naming the capability, that any adapter's would get, and still before a request is sent. `APIAdapterCapabilityError` now covers only the endpoints discovery advertises beside `capabilities` (`'changes'` and `'installs'`), and `@haverstack/adapter-api` no longer re-exports `MissingCapability`. `AdapterQuery` carries no `presentAt`, which `Stack` applies itself. `resolveQuery()` takes a `PlainQuery`, the same shape `parseQueryParams()` and `parseQueryBody()` now return.

- [#458](https://github.com/haverstack/core/pull/458) [`03a6199`](https://github.com/haverstack/core/commit/03a619915d042753a6cd5c2e1801e75677f99595) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Ask `ScopedStack`'s authority and reference gates inside `Stack`'s element-set retry, against the read each attempt writes from, so a write admitted on authority a concurrent write withdraws is refused rather than landed.

- [#461](https://github.com/haverstack/core/pull/461) [`e707ca6`](https://github.com/haverstack/core/commit/e707ca6d3d68c34a26015f507228c7549d5844e7) Thanks [@cuibonobo](https://github.com/cuibonobo)! - State what a scoped requester may do as a `Reach` per verb — `create`, `read`, `update`, `delete` — and answer every grant- and permission-based gate from it: a type fence for a delegated principal, and within it the types reached whole, the types reached where the subject authored, and the permission-element sets that carry the verb, a `write` beside its grantee's `read` or `anyone`. `get()`, refusals and the change feed ask the read reach of one record, write gates ask the update or delete reach, `create()` asks the create reach of the record it would make, and `query()` hands the read reach to the adapter's new `queryReadable(query, reach)`, which matches it as one more condition — so pages, cursors and whether a cursor comes back are decided among readable records alone, and a cursor never names a record the requester cannot read. A requester's grants, rosters and reaches are each read at most once per operation, and a subscription holds them until a `_grant` or `_group` event clears them. `asEntity()`/`asActor()` refuse with `ScopeUnavailableError` — replacing `RelayScopeError` — over a stack whose adapter lacks `queryReadable()` or relays changes. `MemoryAdapter`, the SQLite adapters and `LocalAdapter` implement it; `inReach()` in `@haverstack/core/adapter` is the reference predicate, and the conformance suite holds adapters to it. The SQLite adapters bind every list a query carries — a filter's type, app and author lists, its tags, and every list in a reach — as one JSON parameter, so neither a reach nor a filter list of any length runs into Durable Object SQLite's 100-parameter cap. `MemoryAdapter`'s cursor names the last record a page held rather than an offset, so a page resumes after it however the matched set moved, as the SQL adapters' cursors do.

### Patch Changes

- [#459](https://github.com/haverstack/core/pull/459) [`52f9486`](https://github.com/haverstack/core/commit/52f9486d9e5a0a7c6a6c6235e4336223e4c90cfa) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Hold `ScopedStack`'s system-family rules in one table that every write verb consults, so the `_app` binding and owner-DID fences are asked of `create()`, `patchContent()`, `restoreVersion()` and `commitMigration()` alike.

- [#459](https://github.com/haverstack/core/pull/459) [`70e8c6a`](https://github.com/haverstack/core/commit/70e8c6a4886f84f57498100df28eb8a7b6e91b99) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Read a record-level permission's grantee with the same evaluator a `_grant`'s uses, so a stored grantee the write would refuse — an unknown `kind`, or a group arm with no `member`/`admin` role — confers nothing rather than being read as a group's members.

## 0.42.0

### Minor Changes

- [#439](https://github.com/haverstack/core/pull/439) [`7d30040`](https://github.com/haverstack/core/commit/7d30040c4b61b8e5881604d0c042fec9c7e45122) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Grantees are checked by one validator, whether they arrive as a permission element, in a `_grant` record, or as a `grantType()`/`listTypeGrants()`/`revokeType()` target:
  - A permission element's grantee errors carry the failing field's path (`permissions[0].grantee.entityId` rather than `permissions[0].grantee`).
  - A group grantee missing both `groupId` and `role` reports both problems, on every surface.
  - A grant target's refusal is still a 400, now naming every problem after `Invalid grant target:`.
  - Every grantee message ends with a period, like the other association messages. The `_grant` fixtures that pin these messages are updated to match.

  `revokeType()` now matches a stored grant's actions as a set, so the order they were named in, or an action named twice, no longer stops a revoke from matching.

- [#449](https://github.com/haverstack/core/pull/449) [`a40cee0`](https://github.com/haverstack/core/commit/a40cee01aaaf37baf95be802f266ff1ee6ce320d) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Migrations are declared steps. `migration(from, to, steps)` takes a list built from `rename`, `map`, `add`, `drop` and `derive`, replacing the function form, and checks the list against both handles' schemas when it runs: a step naming a field that is not there, a carried field the target would refuse, or a required field nothing produces throws `StackMigrationError`. `Migration` carries its `steps`.

  A collection's content filter or sort now spans the older versions its migrations translate it to, rather than only the handle's version. A key across a `rename` or `add` translates; one across a `derive`, or a sort across a `map`, narrows that version and sets `skipped.older` as before. Two query shapes carry it, each gated by a new capability that is a cap on keys: `filter.contentByType` (a content predicate per `typeId`, never beside `content` or `contentPresent`) and `sort.contentFieldByType` (a sort field or a reduced constant per `typeId`). `StackCapabilities` gains `filter.contentByType` and `sort.contentFieldByType`; local adapters declare 64, and `normalizeCapabilities()` reads an absent or malformed cap as 0. `parseQueryBody()` accepts both shapes. Conformance fixtures pin both shapes and their 400s, and the adapter conformance suite checks them.

- [#433](https://github.com/haverstack/core/pull/433) [`fdca4ca`](https://github.com/haverstack/core/commit/fdca4ca25760b19a79bc660404ebf95cf9c9048b) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `enum` is a field kind: `{ kind: 'enum', values: [...] }` replaces `{ kind: 'string', enum: [...] }`. `defineType()` refuses the `enum` key on any field. `isCompatible()` now checks enums: a required enum accepts only an enum candidate whose values it lists all of, and a required `string` or `text` accepts an enum. An enum becoming a plain `string` is additive; a `string` becoming an enum needs a version bump. A typed read types an enum field as its listed values or any other string (`StoredContentOf`, `UnlistedValue`) and no longer throws on an unlisted value, since an enum can widen in place; typed writes still take only the listed values (`ContentOf`, `PatchOf`). `migration()` types both sides as `StoredContentOf`, so a step carries an unlisted value through. A typed `subscribe()` delivers a record that `migrateAll()` moves off the handle's version without its `record`, instead of throwing in the dispatcher. Conformance fixtures pin a 422 for a value outside the list and a 409 for removing values. The adapter conformance suite checks that an enum field sorts by value.

- [#445](https://github.com/haverstack/core/pull/445) [`c427f43`](https://github.com/haverstack/core/commit/c427f435620c5766121723a54516f5a68df63561) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Export `isAuthorityAssociation` from `@haverstack/core`, for apps that split a journal entry's association changes between `amendAssociations()` and `amendAccess()`, and `partitionAssociations` and `AUTHORITY_ASSOCIATION_KINDS` from `@haverstack/core/adapter`, for storage engines that keep both halves in one table.

- [#436](https://github.com/haverstack/core/pull/436) [`90d800a`](https://github.com/haverstack/core/commit/90d800a8e86c079855a17627582f015186ffe081) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `StackRecordAdapter.subscribeChanges()` takes `SubscribeOptions`, the same options a subscriber passes to `subscribe()`. `SubscribeChangesOptions` is gone from `@haverstack/core/adapter`; it had the same fields, and `Stack` already forwarded every one of them, the subscriber's own `onError` included. A new `MutateOptions` type in `@haverstack/core/adapter` names the options every version-bumping adapter mutation takes. `GrantContent` and `InstallRequest` are now derived from `TypeGrant`.

- [#439](https://github.com/haverstack/core/pull/439) [`7d30040`](https://github.com/haverstack/core/commit/7d30040c4b61b8e5881604d0c042fec9c7e45122) Thanks [@cuibonobo](https://github.com/cuibonobo)! - A record `id` using the reserved `_` prefix is now refused as `Invalid ID "<id>": uses the reserved "_" prefix.`, the same `Invalid <field> "<value>": <reason>.` shape every other record-ID refusal uses. The `error-bad-request-id-reserved-prefix` fixture pins the new wording.

- [#447](https://github.com/haverstack/core/pull/447) [`44fc3f6`](https://github.com/haverstack/core/commit/44fc3f645839c3a5a5eef3463826dcc0098bf089) Thanks [@cuibonobo](https://github.com/cuibonobo)! - A collection's `filter.content`, `filter.contentPresent` and `sort.contentField` are typed from its content type: a typo'd field, a value outside an enum, an object value (which never matches) or a nested sort field no longer compiles. Adds `ContentPathOf<C>` and `SortableFieldOf<C>`.

  A collection query with a content filter or sort reaches only records stored at the handle's version, since a predicate in the handle's shape cannot be translated into another version's. Its first page sets `skipped.older` or `skipped.newer` when records at another version match the rest of the query.

- [#446](https://github.com/haverstack/core/pull/446) [`d0b7950`](https://github.com/haverstack/core/commit/d0b795047ec9f8920a717a075f091cfa2462dc66) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Typed access goes through collections. `client.collection(handle)` returns a `Collection` typed by the handle's content, with one signature per verb — `get`, `query`, `subscribe`, `create`, `mutate`, `patchContent`, `associate`, `dissociate`, `amendAssociations`, `grantAccess`, `revokeAccess`, `amendAccess`, `delete`, `undelete` and `restoreVersion` — every one returning a typed record without a re-read. A collection spans the handle's whole family and migrates each record in memory to the handle's version. A record stored at a newer version is a misfit: `query()` reports it in `misfits` and keeps the page and cursor, `get()` throws `MisfitError`, and `subscribe()` carries it as `misfit`. A content write to a record at an older version commits its migration as a write of its own first. `collection()` refuses a handle whose `migratesFrom` has no migration passed to `Stack.open()`.

  The handle-first overloads of `get`, `query`, `create`, `mutate`, `patchContent` and `subscribe` are removed, with `TypedRecord`, `TypedQuery`, `TypedChange`, `TypedChangeSet` and `TypedSubscribeOptions`. `PatchOf` is removed: a collection's patch type is `ContentPatch<C>`, derived from its content type, and `StoredContent<C>` is what its reads return.

- [#415](https://github.com/haverstack/core/pull/415) [`f616aaa`](https://github.com/haverstack/core/commit/f616aaa741c97fe1de1cfb262081e1f378082051) Thanks [@cuibonobo](https://github.com/cuibonobo)! - A type handle carries what `defineType()` takes: `typeHandle({ id, name, schema, migratesFrom })`, with `migratesFrom` given as a handle or a `TypeId`. `defineType(handle)` and a manifest's `types` take it as written. Migrations are typed values built with `migration(from, to, fn)`, where `fn` is checked as the first handle's content to the second's, and are passed to `Stack.open(adapter, { migrations })`. `migratesFrom` must name an earlier version of the same family, and `typeHandle()` and `defineType()` refuse anything else. `migration()` checks that pairing within a family and builds a step into another family without it, so an app's own type can migrate into a commons type. `Stack.open()` refuses a set of migrations it could not walk: a duplicate `from`, a malformed TypeId, a step backwards within a family, or a cycle. `registerMigration()` and `MigrationFn` are removed. `@haverstack/commons` drops `CommonsType`; its exports are plain type handles.

- [#413](https://github.com/haverstack/core/pull/413) [`9b4adef`](https://github.com/haverstack/core/commit/9b4adef9bbb205ef27c161724dd2fe863254ffd2) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `StackValidationError`'s message header names what was validated: record content keeps "Content validation failed", a type schema reads "Schema validation failed", and argument checks read "Invalid arguments". `associate()`/`dissociate()` and `grantAccess()`/`revokeAccess()` report list errors under `associations`/`permissions`, the parameter the caller passed, rather than `changes`. `deserializeError()` keeps the header a server sent.

- [#431](https://github.com/haverstack/core/pull/431) [`89e0a07`](https://github.com/haverstack/core/commit/89e0a07b03ade71449cd20b7ad0333761c39a41f) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `Stack` and `ScopedStack` accept an internal write expectation on every write verb — the record's Type family, and on a content write its exact version — checked against the read each write already makes, so a typed write is refused before anything lands and costs no extra round trip. A typed `mutate()` or `patchContent()` now uses it: a record of another family is not found, and one stored at another version of the family is still refused with `StackBadRequestError`. `ScopedStack.amendAssociations()` and `amendAccess()` take their options third and `surface` fourth, as `Stack`'s do.

### Patch Changes

- [#437](https://github.com/haverstack/core/pull/437) [`98401c0`](https://github.com/haverstack/core/commit/98401c0a1a8b86fd2bfec74072ca3c3504320b66) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Organize the `./wire`, `./did` and `./adapter` subpath modules into folders of their own. The subpath exports are unchanged.

- [#438](https://github.com/haverstack/core/pull/438) [`da5148b`](https://github.com/haverstack/core/commit/da5148bdb3e25e770e947df0c4c2af5b2a6f0f44) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Split `Stack` and `ScopedStack` into folders of smaller modules — the `StackClient` interface and its option types, the migration registry, system Type definitions, write invariants, app installs, type grants, attachment cleanup, scope authority and the scoped change feed each live in a file of their own — and fold logic the two classes repeated into shared helpers. The public API and behaviour are unchanged.

- [#450](https://github.com/haverstack/core/pull/450) [`55c33ba`](https://github.com/haverstack/core/commit/55c33ba3c0a55ec01796bce8b633fbad4a79cf76) Thanks [@cuibonobo](https://github.com/cuibonobo)! - README: "Writing an app" covers collections, typed migrations and app installs, and the quick start works through a collection.

## 0.41.0

### Minor Changes

- [#400](https://github.com/haverstack/core/pull/400) [`6782ac9`](https://github.com/haverstack/core/commit/6782ac9a5c4e9211d979011f6a5eb46068768760) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `POST /installs` lets an app present its manifest for the owner to approve, as the key its session authenticated with: `202 { status: 'pending' }` until approved, `200 { status: 'installed', install }` once applying it would change nothing. Discovery advertises it with `installs: { requests: true }`. `APIAdapter.requestInstall()` sends it, `parseInstallBody()` and `isPlanEmpty()` serve it, and `installApp()` gives each linked key read on its own `_install` record. A manifest may define only types in its own namespace (the family's namespace is the `appId`) and commons types, which it defines without claiming.

- [#400](https://github.com/haverstack/core/pull/400) [`de4e587`](https://github.com/haverstack/core/commit/de4e587155f36cf077f47311b2677905211ee062) Thanks [@cuibonobo](https://github.com/cuibonobo)! - An installed app's `commitMigration()` is held to the file-reference gate. Requests compare as sets of actions, and a plan that changes only `name` or `version` is no longer empty.

- [#400](https://github.com/haverstack/core/pull/400) [`8049dd0`](https://github.com/haverstack/core/commit/8049dd0fda562d9e491e375613e2378fc93a63a8) Thanks [@cuibonobo](https://github.com/cuibonobo)! - App installs: `Stack.planInstall()`, `installApp()` and `uninstallApp()` apply an app's manifest (its types and the grants it requests) as one reviewable act, stored as a new `_install@1` system type that cannot be granted and only the owner acting alone may write. An installed app may commit migrations within the type families its install claims, to versions the owner approved, when it holds `update-any` on them. `migrateAll()` takes `{ sweep: 'listed' }` for a non-owner and returns `{ migrated, skipped }`.

- [#401](https://github.com/haverstack/core/pull/401) [`ef500b8`](https://github.com/haverstack/core/commit/ef500b8cc0ffde261ae1294ac54f8a64bd9428d3) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Cap content nesting at 32 levels inside `open` containers too, the same cap declared fields meet. A deeper value is a `StackValidationError` at its path rather than a stack overflow.

## 0.40.0

### Minor Changes

- [#390](https://github.com/haverstack/core/pull/390) [`a23b58b`](https://github.com/haverstack/core/commit/a23b58bf2cb911bb094dcfa9533c57454f06ca24) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `StackRecordAdapter.associate()` and `dissociate()` are replaced by `amendAssociations(id, changes, opts?)`, which applies a list of `AssociationEdit` as one write. `POST /records/:id/associations` and `/permissions` take `{ changes }` and the `/delete` sub-paths are removed. `parseAssociationEditsBody()` and `assertOneSurface()` are exported from `@haverstack/core`.

- [#388](https://github.com/haverstack/core/pull/388) [`20f636a`](https://github.com/haverstack/core/commit/20f636abf14ff485e1c493707e1e1e35a051d07b) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Content fields are never `null`: `create()` and `commitMigration()` drop top-level fields set to `null` or `undefined` (and the same inside declared nested objects, not `open` ones) before storing, and `create()` returns the stored content. `MemoryAdapter` no longer keeps `undefined`-valued keys.

- [#389](https://github.com/haverstack/core/pull/389) [`fb55e1f`](https://github.com/haverstack/core/commit/fb55e1fb992f106d42239b295cf9ba93b2b2c81b) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Content must be plain JSON at every depth, `open` containers included: a `Date`, `NaN`, `Infinity`, a class instance and the like are refused at their path. A `Date` in a `date` field is refused with a message saying to pass `toISOString()` or a `"YYYY-MM-DD"` string, and validation names a `Date` as `a Date` wherever it reports the type it got.

- [#386](https://github.com/haverstack/core/pull/386) [`cb9643a`](https://github.com/haverstack/core/commit/cb9643a48c4ed8357cd1c2b2c90aeabbc36245aa) Thanks [@cuibonobo](https://github.com/cuibonobo)! - An argument that means a whole type family takes a `BaseId` and refuses a versioned `TypeId` with a `StackValidationError` naming the family to pass instead. This covers `migrateAll()`, `grantType()`, `revokeType()` (whose `typeOrBaseId` is now `baseId`), and `RecordFilter.baseId` / `ChangeFilter.baseId`.

  `GrantContent.typeId` is renamed `baseId`, and the `_grant@1` schema with it. Every `_grant` write now refuses a versioned or protected-system-type target, not only `grantType()`, and a stored grant whose `baseId` carries an `@version` suffix confers nothing. The `_grant@1` fixtures carry `baseId`, and two new fixtures pin the `POST /records` refusals.

- [#385](https://github.com/haverstack/core/pull/385) [`a1bea0e`](https://github.com/haverstack/core/commit/a1bea0e9ee2a420b238cbaa5592ec88c35976ca4) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `Stack.get()` and `ScopedStack.get()` hide soft-deleted records by default, as `query()` does: `get(id)` on a tombstone answers `null`. Pass `{ includeDeleted: true }` to read it back. Adds `parseGetRecordParams()` for `GET /records/:id`.

- [#390](https://github.com/haverstack/core/pull/390) [`c5da1f5`](https://github.com/haverstack/core/commit/c5da1f53bddfcf8f68cabb10a9d2df48104c8d71) Thanks [@cuibonobo](https://github.com/cuibonobo)! - A journal `remove` names its subject `association` instead of `previous`, so `previous` appears only on `repoint`. `AssociationEdit` is exported: the journal's shape without `repoint`.

- [#394](https://github.com/haverstack/core/pull/394) [`38e7e9a`](https://github.com/haverstack/core/commit/38e7e9a852b69871ef591cea6506ed0d42b9839d) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `associate()`, `dissociate()`, `grantAccess()` and `revokeAccess()` take arrays, each call one atomic write and one journal entry, and `amendAssociations()` / `amendAccess()` apply a list of adds and removes as one write. Granting edit access is `grantAccess(id, [read, write])`; `write` never implies `read`. `repoint` is refused as input.

- [#383](https://github.com/haverstack/core/pull/383) [`bef7f3e`](https://github.com/haverstack/core/commit/bef7f3eaed7f034c744f6c4c95086c244ddac80d) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `getVersions()` takes an optional `VersionsQuery` (`beforeVersion`, `limit`) and pages newest first, in the shape of `getJournal()`'s `JournalQuery`; omitting both reads every version. `GET /records/:id/versions` takes `?limit=` and `?beforeVersion=` and answers `{ versions, cursor }`, with `parseVersionsParams()` in `@haverstack/core/wire` to decode them. `APIAdapter` follows `cursor` to the end when no `limit` is given.

- [#395](https://github.com/haverstack/core/pull/395) [`1568139`](https://github.com/haverstack/core/commit/15681396bd7e8c40f8fe7c4674dc25bd34ae64d4) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `StackPermissionError` requires a `message`, and every refusal now names what was refused: the verb, Record and type for a Record the requester can read, and the ID the caller passed for a reference or attachment.

- [#391](https://github.com/haverstack/core/pull/391) [`9326323`](https://github.com/haverstack/core/commit/9326323f9a0546deedafe21db09cbaee32e5f77e) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `grantAccess()` and `revokeAccess()` throw `StackConflictError` on a soft-deleted record, like the other verbs that edit one.

- [#382](https://github.com/haverstack/core/pull/382) [`abed267`](https://github.com/haverstack/core/commit/abed2670c3a9017d21f23b4b6a31bde7cd3cde8a) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Rename the change kind `deleted` to `removed`. It names what a subscriber does with its copy, and covers both a soft delete and an unlist; `ops` still says which. The set stays `created`, `changed`, `removed`, `purged`, and the `?kind=` filter and journal `kind` column take the new value.

- [#380](https://github.com/haverstack/core/pull/380) [`dba0895`](https://github.com/haverstack/core/commit/dba0895678fefe80452b20ecfd14215e65a10736) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Open every identity-holding adapter with a single async `open()`. `NativeSQLiteRecordAdapter` and `LocalAdapter` replace `initialize()`/`open()`/`openOrInitialize()` with `open({ path, create?, ownerEntityId?, … })`, where `create` is `'never'` (default), `'ifMissing'` or `'exclusive'`. `DoSQLiteRecordAdapter.openOrInitialize()` is now `open()`. `APIAdapter`'s `expectedOwnerEntityId` option is renamed `ownerEntityId`. A plain-string `ownerEntityId` is checked against an existing store on every adapter, and a mismatch throws the new `OwnerMismatchError` from `@haverstack/core/adapter`, replacing `LocalAdapterOwnerMismatchError` and `APIAdapterOwnerMismatchError`. `MemoryAdapter` and `IncapableMemoryAdapter` (`@haverstack/core/testing`) are opened with `await X.open({ ownerEntityId })`; `ownerEntityId` is required.

- [#384](https://github.com/haverstack/core/pull/384) [`d122a0a`](https://github.com/haverstack/core/commit/d122a0ad5f66bac3267f46a651f0122bb96e09e5) Thanks [@cuibonobo](https://github.com/cuibonobo)! - A sort that names a field now defaults to ascending, native or content field alike, as `ORDER BY` does; a query with no sort still returns `createdAt`, newest first. `Stack.query()` resolves both defaults before an adapter sees the query, so `queryRecords()` always receives an explicit `direction`. `listTypeGrants()` states its newest-first order rather than inheriting it.

- [#389](https://github.com/haverstack/core/pull/389) [`a4f7b74`](https://github.com/haverstack/core/commit/a4f7b74849941e5b84d062879090e46359aad827) Thanks [@cuibonobo](https://github.com/cuibonobo)! - String fields can declare `enum: [...]`, a non-empty list of allowed values. Validation refuses a value outside the list, `defineType()` refuses a malformed list, schema drift treats adding an `enum` or removing values as a change that needs a version bump, and the schema hash sorts the values.

- [#385](https://github.com/haverstack/core/pull/385) [`721cbe3`](https://github.com/haverstack/core/commit/721cbe326806e64ead903fddd6034658b6e5d7f8) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `Stack.mutate()`, `patchContent()`, `associate()`, `dissociate()` and `restoreVersion()` throw `StackConflictError` on a soft-deleted record, as `ScopedStack` already did. Call `undelete()` first.

- [#392](https://github.com/haverstack/core/pull/392) [`22a33cb`](https://github.com/haverstack/core/commit/22a33cbf42e80f2311090ae67341607c7f4d976e) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Add `typeHandle()` and the derived `ContentOf` and `PatchOf` types, with typed overloads of `get`, `query`, `create`, `mutate`, `patchContent` and `subscribe` on `Stack` and `ScopedStack` that take a handle. A typed read checks the record is the handle's Type and refuses an unlisted enum value or a tombstone. `defineType()` accepts a handle's `id` and `schema`.

- [#382](https://github.com/haverstack/core/pull/382) [`5813d84`](https://github.com/haverstack/core/commit/5813d84e8a909254875e67de22e157ed11efb070) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `MemoryAdapter.getVersions()` returns versions newest first, matching the SQLite adapters and `APIAdapter`. The order is now stated in the spec and `StackRecordAdapter`, and pinned by an `adapter-conformance` test.

### Patch Changes

- [#387](https://github.com/haverstack/core/pull/387) [`090b27c`](https://github.com/haverstack/core/commit/090b27c1e88aa24b151073b0e1eb95c881f94ce1) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `MemoryAdapter` copies blob bytes in `putBlob()` and `getBlob()`, so callers can no longer change stored blobs through a shared array.

- [#396](https://github.com/haverstack/core/pull/396) [`1963d5d`](https://github.com/haverstack/core/commit/1963d5da5d5d268768641b18f2f66bc50cc29a11) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Document the two layers of an app — a data layer over `StackClient` and an owner-run install function over `Stack` — and that migration registration runs at every startup. The spec now states that `POST /types` is served to the owner acting alone.

- [#397](https://github.com/haverstack/core/pull/397) [`9e33c53`](https://github.com/haverstack/core/commit/9e33c53e6fb963c62ba36161acedeedea32167ab) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Document that an unfiltered `query()` returns every readable record, system records included, so an app filters by `typeId`, `baseId` or `appId` to get its own.

## 0.39.0

### Minor Changes

- [#353](https://github.com/haverstack/core/pull/353) [`a431168`](https://github.com/haverstack/core/commit/a43116869768b7f6e7f7a7bb9712d6821d831498) Thanks [@cuibonobo](https://github.com/cuibonobo)! - The `./wire` request parsers refuse input their endpoint does not define instead of ignoring it. `parseQueryParams()`, `parseChangeParams()` and `parseJournalParams()` throw `StackBadRequestError` for an unknown query param, a repeat of a param that names one value, or a boolean param other than `true`/`false`. `parseQueryBody()` does the same for an unknown key at any depth, a non-object body, a non-boolean `includeDeleted`/`includeUnlisted` or a non-string `cursor`. `createOptionsFromWireRecord()` refuses a key no wire record carries. The rule is specified in docs/spec/wire-format.md § Unrecognized input, and four new error fixtures cover it.

- [#356](https://github.com/haverstack/core/pull/356) [`4a3bc8e`](https://github.com/haverstack/core/commit/4a3bc8e86f69296ce18413e2225e6f35557a3b1c) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `@haverstack/core/wire` adds a parser for every remaining endpoint core specifies, so a server no longer keeps its own list of their param and field names: `parseAuthChallengeBody()`, `parseAuthTokenBody()`, `parseEntityPatchBody()`, `parseTypeBody()`, `parseMigrationBody()`, `parseDeleteParams()`, `parseDownloadParams()` and `parseAssociationParams()`. Each refuses an unknown name or a malformed boolean with `StackBadRequestError`, and a known body field of the wrong type with `StackValidationError`. Two error fixtures pin a non-boolean `purge` and an unknown key on `POST /auth/token`.

  `Stack` refuses an association, permission or grant-target element carrying a key its kind does not define, at every depth, with `StackBadRequestError`. This applies on every write that takes an element, on a `relatedTo` filter target, and on `grantType()`, `revokeType()` and `listTypeGrants()`. A `_grant` record's `grantee` is held to the same keys and refused with `StackValidationError`. A new error fixture pins an unknown key on a permission grantee.

## 0.38.0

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

- [#351](https://github.com/haverstack/core/pull/351) [`546e28c`](https://github.com/haverstack/core/commit/546e28cf1d78f3a088d7962272a7d3bd70a9ff62) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Follow-ups to the API consistency pass.
  - The `Stack` prefix is reserved for the `StackError` taxonomy. The local errors outside it are renamed: `StackClosedError` → `UseAfterCloseError` and `StackRelayScopeError` → `RelayScopeError`.
  - Every `@haverstack/core` export has exactly one entry point. `StackAdapter` moves from the root to `@haverstack/core/adapter`, beside its record and blob halves; `TokenSession` moves from the root to `@haverstack/core/wire`, beside `StackTokenStore` and `TokenInfo`; `ContentFilterReach` and `MissingCapability` are no longer exported from `@haverstack/core/adapter`, only the root; and `@haverstack/core/wire` no longer re-exports the root's errors (`StackValidationError`, and `StackQueryError` under its new name `StackBadRequestError`).
  - `LocalAdapter.openOrInitialize()` throws `LocalAdapterOwnerMismatchError` (with `expectedOwnerEntityId`, `actualOwnerEntityId` and `path`) on an owner mismatch, and releases the database lock before throwing. `APIAdapterOwnerMismatchError`'s `expectedOwner`/`actualOwner` fields are now `expectedOwnerEntityId`/`actualOwnerEntityId`, matching.
  - `DiskBlobAdapter` takes an options object, `new DiskBlobAdapter({ dir })`, like `S3BlobAdapter`.

- [#348](https://github.com/haverstack/core/pull/348) [`147bbdf`](https://github.com/haverstack/core/commit/147bbdf8e8ce50c5865875b0c56e410fee01994f) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Replace the `hasAttachment` and `attachmentFileId` filters with `attachment: { label?, fileId? }`, shaped like `relatedTo`: at least one half is required, and both halves together match a single association. The wider "does this record reference the file" question — attachment associations plus top-level `file-ref` fields, used by `deleteAttachment()` and garbage collection — moves to `referencesFileId`. On the wire, `GET /records` takes `attachmentLabel`, `attachmentFileId` and `referencesFileId`. `assertValidRelatedTo` becomes `assertValidAssociationFilters(filter)`, which also refuses an empty `attachment` filter.

- [#343](https://github.com/haverstack/core/pull/343) [`83ded9c`](https://github.com/haverstack/core/commit/83ded9c2274d5e1ca29e8de4fa714a9da5eff2d1) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Rename `StackQueryError` to `StackBadRequestError`, matching its wire code `bad_request`. It is thrown for any malformed request — bad record IDs, empty change sets, malformed TypeIds, unknown types, unusable `since` cursors, and every `./wire` parser — not only queries. The wire code and HTTP status are unchanged.

- [#329](https://github.com/haverstack/core/pull/329) [`e36923c`](https://github.com/haverstack/core/commit/e36923cf3799f8d3a13176c23b293f4967e4928b) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `ChangeFilter` is a subset of `RecordFilter`, and every key means the same thing in both, so one filter drives `query()` and `subscribe()` alike. `typeId` is now an exact match; a subscriber that wants the whole type family passes `baseId`, which `GET /changes` carries as `?baseId=`. `createdBy` accepts lists and `principalId`, as on `RecordFilter` (`?createdByPrincipal=` on the wire). A `migrate` or `restore` that changes a record's type is delivered to subscribers of the type it left as well as the one it entered.

- [#350](https://github.com/haverstack/core/pull/350) [`987d533`](https://github.com/haverstack/core/commit/987d53303099fc9478a5f6708651c8a898c3008d) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Make every `ChangeOp` a verb and spell permanent deletion one way. The record-level ACL op `'permissions'` is now `'reshare'`. Permanent deletion is `purge` everywhere: `delete(id, { purge: true })` (was `{ hard: true }`), `deleteRecord(id, { purge: true })` on every adapter, `DELETE /records/:id?purge=true` on the wire (was `?hard=true`), and the op `'purge'` (was `'hard-delete'`), matching the existing `'purged'` kind.

- [#341](https://github.com/haverstack/core/pull/341) [`fa9e4b8`](https://github.com/haverstack/core/commit/fa9e4b8be57a22b63bb63479f89644ea52bf038b) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Tighten the public surface. `ScopedStack` can no longer be constructed directly — `Stack.asEntity()`/`asActor()` are the only way to obtain one — and it now exposes read-only `principalId` and `subjectId`. `Stack.assertOpen()` and `Stack.relaysChanges` are private. The adapter-only types `SnapshotOptions`, `BumpVersionOptions`, `JournalEntryInput` and `JournalOptions` move from the root to `@haverstack/core/adapter`, and the root adds `DefineTypeOptions` and `AppId`. `StackClient` types ID parameters as `RecordId`/`FileId`, and `StackRecordAdapter.subscribeChanges` resolves to `Unsubscribe`.

- [#349](https://github.com/haverstack/core/pull/349) [`ad14212`](https://github.com/haverstack/core/commit/ad142122b11c74aee921e61441691c1914425ed2) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Rename the change feed's resume cursor from `seq` to `cursor`, so it no longer shares a name with the journal's per-record `seq`. `RecordChange.seq` is now `RecordChange.cursor`, the `ready` frame carries `{"cursor": …}`, and `isValidSeq()` is now `isValidCursor()`. The journal window's exclusive bound `JournalQuery.sinceSeq` (and the `?sinceSeq=` query param) is now `afterSeq`.

- [#326](https://github.com/haverstack/core/pull/326) [`4caed17`](https://github.com/haverstack/core/commit/4caed174a242fac5698018a63762a53f9b642ff6) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Record-level permission grantees now discriminate on `kind` instead of `scope`, matching type-level grant grantees: `{ kind: 'entity', entityId }` and `{ kind: 'group', groupId, role }`. The shared arms are exported as `Grantee`, which replaces `PermissionGrantee`, with `GroupRole` naming `'member' | 'admin'`; `GrantGrantee` is `Grantee` plus `{ kind: 'authenticated' }`. The `GrantTarget` alias is removed in favor of `GrantGrantee`. Relationship targets (`RelationshipTarget`, `RelationshipTargetPattern`) move to `kind` too — `{ kind: 'record' | 'entity' | 'external', … }` — so an entity target and an entity grantee are the same value.

- [#330](https://github.com/haverstack/core/pull/330) [`e4c8628`](https://github.com/haverstack/core/commit/e4c862860111a090fe1b08cd63e2da71e62f1e56) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `putAttachment()` on `Stack`, `ScopedStack` and `StackClient` takes an options object: `putAttachment(data, { mimeType, filename?, appId? })`, exported as `PutAttachmentOptions`. The adapter capability `putAttachmentWithMetadata(data, opts)` takes the same object, and `APIAdapter` implements it.

- [#344](https://github.com/haverstack/core/pull/344) [`40b3757`](https://github.com/haverstack/core/commit/40b3757a93a2dd1a68a7fbb40273efe3503719a6) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Rename `RecordChanges` (the `mutate()` input) to `RecordChangeSet`, and `RECORD_CHANGE_KEYS` to `RECORD_CHANGE_SET_KEYS`, so the input no longer differs by one letter from the `RecordChange` event `subscribe()` delivers. Type-only; no runtime or wire effect.

- [#342](https://github.com/haverstack/core/pull/342) [`e3057db`](https://github.com/haverstack/core/commit/e3057db5af528136270b3c418bb0021d3727d5a5) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Rename the static factory `Stack.create(adapter, opts)` to `Stack.open(adapter, opts)`, so it no longer shares a name with the record-creating `stack.create(typeId, content)`. An adapter with no `ownerEntityId` now throws the exported `InvalidAdapterError` (outside the `StackError` root) instead of a plain `Error`.

- [#346](https://github.com/haverstack/core/pull/346) [`1b0e0c7`](https://github.com/haverstack/core/commit/1b0e0c73e386cd9adc178a8b56a72944bd334f46) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `defineType()` takes a single object: `defineType({ id, name, schema, migratesFrom? })`, and `DefineTypeOptions` is that whole argument. A new `BaseId` alias names a type family; `StackType.baseId`, `RecordFilter.baseId`, `migrateAll(baseId)` and `grantType()`/`revokeType()`'s `typeOrBaseId: TypeId | BaseId` use it. `migrateAll()`'s parameter is renamed from `baseTypeId` to `baseId`.

- [#345](https://github.com/haverstack/core/pull/345) [`7cffb1d`](https://github.com/haverstack/core/commit/7cffb1dc8e33993082aaa83599ba2e031a1c5cde) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Reshape the type-level grant methods to mirror the record-level `grantAccess(id, permission)`, and put their layer in their names:
  - `Stack.grant(target, [{ typeId, actions }])` is `Stack.grantType(typeOrBaseId, { actions, grantee })`: subject first, grantee inside the element. It creates and returns one `_grant` record; the batch form is removed, so call it once per type. The element type is exported as `TypeGrant`.
  - `Stack.revoke(target, [{ typeId, actions }])` is `Stack.revokeType(typeOrBaseId, { actions, grantee })`, returning the grants it withdrew.
  - `Stack.listGrants()` is `Stack.listTypeGrants()`.
  - All three return records typed with `content: GrantContent`.

  `typeOrBaseId` accepts a bare baseId as well as a versioned TypeId. The record-level `grantAccess()`/`revokeAccess()` are unchanged.

## 0.37.0

### Minor Changes

- [#318](https://github.com/haverstack/core/pull/318) [`11444f6`](https://github.com/haverstack/core/commit/11444f694cfa6b24fbe926cf7420d3523a3fa95f) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Add `deleteAndReturn()` — an atomic read-and-destroy, for a caller that needs the record too

  Hard delete leaves nothing to read once the row is destroyed, so a caller
  that also needs the record for its own response — a server building `DELETE
/records/:id?hard=true`'s body, in particular — had to read the record
  separately before calling `delete()`. That opened a window between the read
  and the destroy: a concurrent write with no `If-Match` to fence it could land
  in the gap, get destroyed by the purge, and never appear in the response.

  `Stack.deleteAndReturn()` and `ScopedStack.deleteAndReturn()` close it:
  `delete()`'s own read-and-destroy, reported back instead of discarded.
  `{ record, referencedFileIds }` — `record` is the record exactly as it stood
  at the moment of destruction for a hard delete, or the resulting tombstone
  for a soft one, captured inside the same write rather than a read beforehand.
  `delete()` is unchanged, now expressed as `deleteAndReturn()` with `record`
  dropped. `ScopedStack.deleteAndReturn()` is gated identically to `delete()`,
  including the existence/visibility check that produces `404` ahead of the
  `403` permission gate.

  `@haverstack/conformance-fixtures` gains `deleteRecordSequenceFixtures`,
  pinning that a hard delete's response reflects a write landing immediately
  before it rather than a copy read earlier.

## 0.36.0

### Minor Changes

- [#312](https://github.com/haverstack/core/pull/312) [`2465107`](https://github.com/haverstack/core/commit/2465107a242b1a77ec16f6cbd16c6c4e85ffc1e5) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Keep listing state out of what a record conveys about a file

  Both reads behind `getAttachment()`'s access rule ask what a record
  conveys, not which records exist, so neither is narrowed by `unlistedAt`.
  The reference scan already said so; the uploader clause did not, on either
  the content-filtered path or the in-memory fallback an adapter reaching no
  content takes. Unlisting your own `_attachment@1` record therefore took
  away access to bytes you had uploaded yourself — a withdrawal spelled by a
  flag defined not to withhold the record, let alone what it confers.

  `combineAdapters()` now forwards `StackRecordAdapter.subscribeChanges()`,
  on the same terms as every other optional method. Dropping it left a
  combined stack quietly emitting only its own writes while a remote record
  backend's feed went unread, and `Stack.relaysChanges` reading false meant a
  scoped subscription stopped refusing a feed it cannot narrow.

- [#312](https://github.com/haverstack/core/pull/312) [`2465107`](https://github.com/haverstack/core/commit/2465107a242b1a77ec16f6cbd16c6c4e85ffc1e5) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Read a `_grant`'s `typeId` and `actions` as data at evaluation

  A `_grant` Record reaching storage without passing `grant()` — an import, a
  direct adapter write, a foreign server's response — carries whatever shape
  it arrived with. Evaluation already read the grantee that way, asking for
  its `kind` and refusing an empty `entityId`/`groupId`; it now asks the same
  of the two fields beside it.

  A `typeId` that is not a non-empty string names no family, and an `actions`
  that is not a list names no verbs — the Record confers nothing rather than
  conferring what a looser reading would produce. `actions` is the sharp one:
  membership in a string is substring matching, so an `actions` of
  `'delete-any read-any'` previously conveyed `delete-any` **and** found its
  required read companion spelled in the same string. An entry the action
  vocabulary does not hold is now dropped from a list that otherwise stands.

  A grant naming no `typeId` also took every scoped read down with it rather
  than conferring nothing: `query()` raised a `TypeError` out of the family
  comparison for every requester, and a scoped subscription dropped events.

  `revoke()` reads the stored list rather than the recognized one, so a grant
  carrying an unrecognized action is not withdrawn by a target that omits it.
  A malformed grant confers nothing and stays visible to `listGrants()`,
  which is how an owner takes away something `grant()` never wrote.

## 0.35.0

### Minor Changes

- [#308](https://github.com/haverstack/core/pull/308) [`227ddf8`](https://github.com/haverstack/core/commit/227ddf8eede5c1ea5a88f2336f33c8bde6280070) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Make a Group's deletion withdraw it, and a grant's listing state decide nothing

  Three lifecycle rules that authority resolution read differently from how
  each family is withdrawn:
  - **A soft-deleted `_group` Record carries no roster.** Every place a roster
    is resolved — a record-level `group` grantee, a group-targeted grant, and
    the coverage arm of `listGrants()` — now reads a tombstone as naming
    nobody, so deleting a Group withdraws what it conveyed and `undelete()`
    restores it, exactly as `revoke()`/`undelete()` work on a `_grant` Record.
    Group management still reads the roster off the Record it was handed, so
    an `admin` continues to hold a Group they deleted and can undelete it.
  - **`_grant` Records are read with unlisted Records included.** Withholding
    a grant from enumeration no longer disarms it: listing state decides which
    queries enumerate a Record, never what it confers. `listGrants()` and
    `revoke()` read the same set, so an unlisted grant stays visible to the
    owner who wants to withdraw it.
  - **An `anyone` element carries `read` or nothing.** One labelled otherwise
    was already refused at the write and is now read as naming no reach at
    evaluation too — it conveys no read of its own and does not satisfy the
    `read` a `write` element needs beside it.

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

- [#308](https://github.com/haverstack/core/pull/308) [`ea2b328`](https://github.com/haverstack/core/commit/ea2b328b59ae4e4f2fcb8743b0359e49b7a79deb) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Drop a `permissions` key the reshare gate read as inert

  `ScopedStack.mutate()` decides whether a change set's `permissions` key moves
  the ACL against the record it read for the gate; `Stack.mutate()` recomputes
  that delta against its own read and writes the key only where its delta is
  non-empty. Those are two reads, so a key forwarded on the strength of the
  first could replace the ACL on the strength of the second — a requester
  holding the write bit but no reshare authority could restate the set beside a
  content patch and silently withdraw an element granted in between.

  The key is now dropped rather than forwarded once the gate has established it
  moves nothing, so what reaches the write is only ever what the gate
  authorized. A requester who may reshare keeps the key's ordinary replacing
  semantics, concurrency included.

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

- [#307](https://github.com/haverstack/core/pull/307) [`93111dc`](https://github.com/haverstack/core/commit/93111dcb4989a35c5c5160eb46b418fd829ed50e) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Spell a Grant's reach affirmatively, in a required `grantee`

  `GrantContent.granteeEntityId`/`granteeGroupId` are replaced by one required
  `grantee` discriminated on `kind`: `{ kind: 'entity', entityId }`,
  `{ kind: 'group', groupId, role }`, or `{ kind: 'authenticated' }` for any
  authenticated entity. The tier is read off the discriminant, so no dropped
  field widens a grant's reach — a `_grant` Record arriving without a grantee
  fails schema validation instead of becoming a grant to everyone, and one
  carrying an unknown `kind` or an empty `entityId`/`groupId` confers nothing
  however it reached storage. Mutual exclusivity is a property of the type
  rather than a documented convention.

  `role` is required on the group arm, matching the record-permission side:
  `role: 'member'` is the wider set — an admin satisfies it — and
  `role: 'admin'` the narrower.

  The two "everyone" tiers reach different audiences and now share no word. A
  Grant's `{ kind: 'authenticated' }` reaches any entity holding a DID; a
  Record permission's `{ kind: 'anyone' }` reaches anonymous requesters too.

  Each arm's own fields are required on every write, not only at the helper.
  `create()`, `patchContent()`, `restoreVersion()` and `commitMigration()`
  refuse a `_grant` whose `entity` arm carries no `entityId`, whose `group` arm
  carries no `groupId` or role, or whose grantee names an unknown `kind`, with
  `StackValidationError`. A closed `object` field holds one `properties` set,
  so the schema can only require `kind`; without this an arm missing its own
  field would store, answer 200, and deny forever.

  `GrantTarget` is the same union, so the target passed to
  `grant()`/`revoke()`/`listGrants()` is the grantee the record carries, and
  `null` no longer does double duty as "default grant" and "default-only
  listing". A group target matches whole, role included, so a revoke aimed at a
  group's admins leaves its members' grant standing.

  `listGrants()` takes a `GrantQuery` — the same union, widened by a
  listing-only `role: 'any'` that returns every grant naming a group whichever
  role it carries. `'any'` is not a role an entity can hold and never reaches
  storage; `grant()` and `revoke()` reject it. Every arm but `entity` answers
  identity — what `grant()` would have written with the same argument — while
  the `entity` arm answers coverage, so its result is not a preview of what
  `revoke()` would withdraw.

  `revoke()` returns the grants it withdrew, as they stood, instead of `void`.
  Matching nothing stays a no-op rather than an error — re-running a revocation
  is safe — but the empty array now says so, where the silence did not.

### Patch Changes

- [#311](https://github.com/haverstack/core/pull/311) [`4368d1b`](https://github.com/haverstack/core/commit/4368d1bd990721f91e5e70f833417aded60ecd8b) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Comments only: give each rule one home and link to it from the sites that depend on it, rather than re-arguing it at each. No behavior change.

- [#310](https://github.com/haverstack/core/pull/310) [`70075a2`](https://github.com/haverstack/core/commit/70075a268a8fbae909dfb5fe9dae04a53f13f2e9) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Point spec citations at the document that now carries the rule

  The 404-over-403 rule moved out of `docs/spec/access-control.md` into its own
  `docs/spec/disclosure.md`. JSDoc on `ScopedStack` and one conformance
  fixture's description cited the old section, and both ship — the comments in
  `.d.ts`, the description in the fixture data. No behavior changes.

## 0.34.0

### Minor Changes

- [#296](https://github.com/haverstack/core/pull/296) [`5feb1cd`](https://github.com/haverstack/core/commit/5feb1cd1a58726df6e9ff113daab57c27935d843) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Give the change journal its own association shape, and write down the erasure boundary around a purge.

  A journal entry's three association lists become one tagged list, `associations: AssociationChange[]`, with `add`, `repoint` and `remove` arms. Each element carries the state it displaced, so an inverse is read off one element instead of joined across two lists against a key that was never identity. A removal now keeps the annotation it carried, which makes it as undoable as a re-point. The change feed keeps its two flat lists unchanged; they are flattened out of the entry's list, so the two halves cannot disagree. The `journal` table replaces its three `associations_*` columns with one, and `GET /records/:id/journal` carries the new field.

  An association list holding one identity twice is now refused with `StackValidationError` rather than collapsed, and every adapter keys associations by identity.

  `delete()` returns `{ referencedFileIds }`: a purge deletes no bytes, but it destroys the only rows naming the files the record referenced, so it reports them and the caller makes the intentional `deleteAttachment()` call. A hard delete over the wire answers `200` with the record it destroyed rather than `204`, which is where a client reads that report.

  `getJournal()` throws `StackNotFoundError` for a record that does not exist or was purged, instead of answering an empty log — an empty log means "nothing changed" unconditionally.

## 0.33.1

### Patch Changes

- [#294](https://github.com/haverstack/core/pull/294) [`b40731a`](https://github.com/haverstack/core/commit/b40731a0ae54689772e38729615a7bc753be58d0) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Build a change's two halves from one object, and correct the spec the journal left behind

  **`Stack` now names a change once.** A mutation writes its change twice — the
  durable half travels into the adapter's transaction ahead of the write, and the
  live half is built from the record that write produced — and until now each verb
  spelled both out separately. "The entry set is the event set" was a sentence in
  the spec enforced by nothing: eleven emission sites reconciled against eight
  journal sites only by reading each one, and the mutate path already stated the
  same actor two different ways.

  Both halves now come off one `PendingChange`, so a verb cannot journal one thing
  and announce another, and the rule that a hard delete writes no entry is a
  property of that object rather than something two call sites remember.

  No public API moves — neither builder was exported — and every reachable case
  resolves its actor exactly as before: read off the record for a version-bumping
  write, which stamped it, and off the request for `associate()`/`dissociate()`,
  which did not.

  **The surrounding spec caught up with the three changes that landed before it.**
  - `docs/spec/journal.md` is a document of its own, indexed from `docs/spec.md`.
    The journal has its own wire endpoint, permission gate and erasure rule; it had
    outgrown being a subsection of Versioning, and `wire-format.md § Journal` now
    defers to it instead of re-arguing five of its rules.
  - `data-model.md § Mutations` no longer teaches that every `mutate()` produces a
    version. A change set whose only key is `associations` produces none, which is
    the whole point of decoupling them, and this was the one document a reader
    meets that rule in.
  - `attachments.md` claimed nothing retains the `attachmentRecordId` a re-point
    discarded. The journal's `associationsReplaced` does, which is what makes a
    re-point undoable rather than merely observable.
  - `wire-format.md § Journal` documents `associationsReplaced`, which the wire
    already serialized and a fixture already pinned.
  - `spec.md`'s `StackClient` listing names `getJournal`, `subscribe`,
    `commitMigration`, `getEntityByDid` and `getOwnerEntity`, all of which the
    interface has and the list did not.
  - `StackClient.getJournal()`'s doc comment no longer says there is no wire
    surface. There is one.

- [#292](https://github.com/haverstack/core/pull/292) [`fd71019`](https://github.com/haverstack/core/commit/fd7101948d23b438e227dd03417201a10513585c) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Harden `MemoryAdapter`'s pagination cursor codec. The cursor descriptor embeds `sort.contentField` verbatim, so a non-Latin-1 field name made bare `btoa()` throw an `InvalidCharacterError` (a `DOMException`, not a `StackError`) out of an otherwise valid query — it now goes through the same explicit UTF-8 step the SQLite adapters' codec uses. Decoding also rejects a negative offset, which was previously accepted and slid the page window to the end of the result set.

## 0.33.0

### Minor Changes

- [#287](https://github.com/haverstack/core/pull/287) [`b164b5f`](https://github.com/haverstack/core/commit/b164b5f553967ae6190b5bd60ff42ad128724494) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `associate()`/`dissociate()` events report what they moved

  `RecordChange` gains `associationsAdded`/`associationsRemoved`, present
  whenever `ops` includes `associate`/`dissociate`. Previously a subscriber
  learned only that _some_ association changed — recovering which one, or
  what an attachment association's `attachmentRecordId` changed to, meant
  fetching the whole record.

  Both fields report only what is true **now**, the same convention every
  other field on `RecordChange` follows:
  - `associationsAdded` is each association as it now stands, current
    annotation included — a re-point (a new `attachmentRecordId` on an
    association the record already held) surfaces here under its new value.
  - `associationsRemoved` is identity only (`kind`/`label`, plus `fileId` for
    an attachment) — an attachment's `attachmentRecordId` is never repeated
    on removal, the same way a `purged` frame never carries the content it
    destroyed.

  This does not make an association overwrite recoverable after the fact:
  associations are never snapshotted (see the `associations-outside-versioning`
  changeset), so a re-point's old `attachmentRecordId` still isn't retained
  anywhere — these fields only let a subscriber who is listening at the
  moment of the change observe it, in place of a fetch of the whole record.
  Retroactive recovery is tracked separately.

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

- [#291](https://github.com/haverstack/core/pull/291) [`dc6f3b2`](https://github.com/haverstack/core/commit/dc6f3b28e42f4ab6ffd5c14ef9465155c8f1eb14) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Serve the change journal over the wire

  `GET /records/:id/journal` reads a record's change journal, so
  `getJournal()` answers over `adapter-api` instead of refusing. It was the
  one required `StackClient` method the adapter fronting a server could never
  answer, which made "required" mean "required except where it matters" — and
  it left the argument that took associations out of version history only
  half true. Associations were dropped from snapshots because the journal
  keeps what an inverse cannot reconstruct; over the wire that store was
  unreachable, so an `attachmentRecordId` a re-point discarded was gone for
  good. `associationsReplaced` is now readable wherever a stack lives.

  `APIAdapterCapabilityError` accordingly drops `'journal'` from its
  `capability` union, and refuses nothing for this surface any more.

  **The endpoint is mandatory, not advertised in discovery.** A server with
  no journal has only one spelling available to it — an empty log — and that
  is the answer it must not give, since a caller reconstructing an
  association's history cannot tell it from "nothing changed". A feed can be
  advertised because a client can be told up front it will not get a live
  connection; a log is a question with a wrong answer.

  **Responses are paged, and the local contract is not.** `{ entries, cursor }`
  mirrors a query envelope: a server MAY answer a page shorter than the
  `limit` asked for — this is the one read with no ceiling when `limit` is
  omitted, so it needs that freedom — and `cursor` is the only end-of-log
  signal. `APIAdapter.getJournal()` follows it to the end, so "omitting
  `limit` reads the whole log" holds identically whatever page size a server
  picks and no caller has to know which adapter it is on.

  **`previousParentId` is the one field on any response where `null` is a
  value rather than an input spelling.** Absent means the entry is not a
  reparent; present and `null` means the record moved out of the root.
  Everywhere else — a record body, a snapshot — both collapse to absent,
  which here would lose which of the two happened.

  New: `WireJournalEntry`, `WireJournalResponse` and `serializeJournalEntry()`
  from `@haverstack/wire-types`, `parseJournalParams()` from
  `@haverstack/core/wire` so a server decodes the window with the grammar the
  client builds it with, and four `getJournalFixtures` plus a `403` case
  pinning the mutate-surface gate. `serializeChangeActor()` is now shared by
  a change frame and a journal entry rather than inlined in one of them.

  The journal stays per-record: `seq` is dense from 1 per record, so this
  endpoint reads the history of a record you can already name and does not
  answer "which records changed while I was disconnected". A reconnect still
  reconciles that by query, as it did before.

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

## 0.32.0

### Minor Changes

- [#284](https://github.com/haverstack/core/pull/284) [`8e42a7f`](https://github.com/haverstack/core/commit/8e42a7fc0bf13be2b2697f10efb21a88c95752fc) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Let an attachment association name the upload it came from, with an optional `attachmentRecordId`.

  Attachments are content-addressed, but their metadata is per-upload: two byte-identical uploads share one `fileId` and get one `_attachment` record each. A `kind: 'attachment'` Association carried only `{ label, fileId }`, so two records referencing the same bytes were indistinguishable, and resolving a display name through `getAttachmentRecords(fileId)[0]` gave every one of them the _first_ uploader's filename.

  `attachmentRecordId` names the `_attachment` record whose upload established a particular reference. It is optional, validated when written — the named record must exist, be in the `_attachment` family, and carry the association's own `fileId`, with one refusal for every way of failing so it is no existence oracle — and best-effort afterwards: the record it names can be deleted, and every reader falls back.

  `resolveReferencedAttachment()` (exported from `@haverstack/core/wire`) applies the resolution order over the records `getAttachmentRecords()` returns: the named record, else the requester's own, else the first-recorded. A download has no reference to carry a pointer, so `GET /attachments/:fileId` resolves the last two steps and a client holding the association passes what it resolved as `?filename`.

  The pointer stays outside association identity, which is still `(kind, label)` plus `fileId`. `dissociate()` matches without it, garbage collection and the `attachmentFileId` filter go on asking their `fileId`-level question, and an `associate()` naming a different one re-points the association already there — a version-bumping write, not a second reference to the same file. The association written is the association stored, so leaving the field off one that carries it clears it, rather than merging the old value forward. The SQLite adapters store it in a column outside the associations primary key and upsert on conflict.

## 0.31.0

### Minor Changes

- [#279](https://github.com/haverstack/core/pull/279) [`14a63db`](https://github.com/haverstack/core/commit/14a63db7ba51ae20bcd8e27ff7c40da5afb81683) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Exempt the owner acting alone from the reference-creation gate, so the answers a caller-named `parentId` owes are reachable through a `ScopedStack`.

  `canReadReferent()` resolved the destination and refused a missing one before `Stack` ran either of the checks a caller-named `parentId` is owed. Because a record that does not exist is unreadable by everyone, the owner's documented exemption from the gate — keyed on readability — silently stopped applying to absence, and both `validateParentId()`'s `StackQueryError` (wire: 400) and `assertParentExists()`'s `StackConflictError` (wire: 409) collapsed into `StackPermissionError` for every requester going through a scope.

  The owner acting alone now passes the gate before the lookup, handing the question to `Stack`. This grants nothing — there is no record in their own stack the owner may not read — and the anti-oracle property is unchanged for every other requester, for whom missing and unreadable remain one indistinguishable refusal. Delegation does not carry the exemption on either side.

  One consequence follows: the owner may name a `relationship` target that does not exist, exactly as an unscoped `Stack` allows. `restoreVersion()` is unaffected — it already skipped the whole snapshot-gating block for the owner acting alone, so the spec's promise that a snapshot naming a since-hard-deleted container restores anyway was already honored there.

- [#278](https://github.com/haverstack/core/pull/278) [`0052b6b`](https://github.com/haverstack/core/commit/0052b6b14a32e9ada2faa4454999c33d2847c61a) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Name the missing capability on the refusal itself, and remove the copy of the rule that re-derived it.

  `StackQueryError` now carries a `capability` field — the path into adapter capabilities the query needed (`'filter.content'`, `'filter.contentPresent'`, `'filter.search'`, `'sort.fields'`, `'sort.contentField'`), or undefined when the query's own shape was what was wrong. `assertQueryCapabilities()` and `assertSortCapability()` set it at each refusal. `APIAdapter.queryRecords()` reads it instead of re-deriving the answer from the query, which it could disagree with: a query that both sorted by an undeclared field and used an undeclared `filter.search` reported the sort as the missing capability while the message named the search.

  `filtersContent()` and the `MissingCapability` type are now exported from `@haverstack/core/adapter`; `adapter-api` re-exports `MissingCapability` under its existing name. `MissingCapability` is also exported from `@haverstack/core`'s main entry, where `StackQueryError` itself ships — app code catching a refusal from `Stack.query()` needs the type to name the field it just read.

  `@haverstack/core/wire` now exports `assertQueryTravels()`, the build-side half of the refusal `parseQueryParams()`/`parseQueryBody()` already apply to the two `Query` fields with no wire encoding. `APIAdapter.queryRecords()` calls it before choosing an encoding, so a direct adapter call carrying `filter.baseId` or `presentAt` is refused the same way at every content reach. Previously only the `POST /records/query` body carried them as far as the server's `400`: the `GET /records` params have nowhere to put them, so the same query came back as an unfiltered result set. (`Stack.query()` resolves `baseId` and applies `presentAt` itself, so queries made through it were never affected.)

  `APIAdapter.createRecord()`, `commitMigration()`, `undeleteRecord()` and `restoreVersion()` now report a server that answers a version-bumping mutation with no Record body, as the other mutations already did, instead of raising a `TypeError` from reading the body that never arrived.

## 0.30.0

### Minor Changes

- [#272](https://github.com/haverstack/core/pull/272) [`1010033`](https://github.com/haverstack/core/commit/101003350a4bb8e590c1942339fc405bef31aeb8) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `generateId()` carries into the next millisecond when a millisecond's suffix space is spent, instead of throwing. The suffix opens on a random draw and increments from there, so the room a millisecond has left was itself random — a draw near the top of the range could exhaust it after a single further ID, and minting failed with `IdGenerationOverflowError` while the millisecond looked far from full. The prefix now advances and a fresh suffix is drawn, so IDs stay unique, strictly ascending, and well-formed, and minting never fails for want of room.

  `IdGenerationOverflowError` is removed; nothing can throw it.

- [#275](https://github.com/haverstack/core/pull/275) [`974f10a`](https://github.com/haverstack/core/commit/974f10aec3ebc1ebf47041152da105dbbecfd1a2) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `NATIVE_SORT_FIELDS` is exported from `@haverstack/core`, and
  `NativeSortField` is derived from it. The three native sort columns had
  been spelled out four times across three packages — core's own wire-request
  parser, `normalizeCapabilities()` in wire-types, the cursor decoder in
  sqlite-shared, and the type itself — so adding a fourth column meant
  finding all four. Each site now narrows against the one array, following
  the same array-is-the-source-of-truth shape `GRANT_ACTIONS` already uses.
  No behavior change: the set of accepted sort fields is what it was.

### Patch Changes

- [#275](https://github.com/haverstack/core/pull/275) [`e1420b0`](https://github.com/haverstack/core/commit/e1420b0e27a9027d4d00e61e47874e8b1685cff7) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `assertValidSort()` narrows against `NATIVE_SORT_FIELDS` rather than its
  own copy of the three column names, and names that array's contents in the
  error a rejected sort field gets. It is the gate every query passes through
  before an adapter sees it, so it was the copy a fourth native column could
  least afford to be missing from — the wire parser would accept the field
  and this would still refuse it, with no error pointing at the cause. No
  behavior change: the set of accepted sort fields is what it was.

- [#274](https://github.com/haverstack/core/pull/274) [`fca0f79`](https://github.com/haverstack/core/commit/fca0f79196c2703d4fea168e983d519249012719) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Split `stack.ts` into focused modules. The `Stack` and `ScopedStack`
  classes, the error taxonomy, the query sanitizers, grant coverage, DID
  bindings, record-id validation and the change-set helpers now live in
  their own files. Exported names and their types are unchanged — nothing a
  consumer can observe.

## 0.29.0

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

- [#267](https://github.com/haverstack/core/pull/267) [`64cda3b`](https://github.com/haverstack/core/commit/64cda3bb5b7b21ec9277695fea8fd78516d0e6ca) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Hold content to the type's schema, and hold a schema to being one

  **Behavior change: a content field the record's type does not declare is refused with
  `StackValidationError` (wire: 422)** — on `create()`, in a content patch, and on
  `commitMigration()` against the destination type — naming the field and the path it
  sits at. It holds at every depth: an undeclared key inside a declared `object`, or
  inside the `object` an `array` declares as its items, is refused with its full path
  (`address.postcode`, `emails[1].label`).

  The schema is the record's shape. A key outside it is a typo, a stale writer, or a
  caller reaching for something that is not content at all, and accepting it makes all
  three look like a write that worked. The third is what motivated this: content is its
  own namespace, so a `parentId` in a content patch writes a content field of that name and
  never the native one, leaving a `content.parentId` beside a native `parentId` holding
  something else, with nothing downstream reading it. That now names the field and
  points the caller back at the verb they wanted.

  **The rule is about the schema, not about the names.** A type is free to declare
  `parentId`, `version` or `createdAt` as content — a bookmark's `parentId` naming the
  upstream record it was clipped from is an ordinary field — and once declared it is
  patched like any other. Nothing is reserved by resemblance to a native field, and the
  same check catches `titel` and `craetedAt`, which no list of names would.

  ## Open containers

  An `object` or `array` field declared `open: true` is not validated inside — the
  schema places a container there and says nothing about its interior. That is the
  deliberate way to store a shape a schema cannot describe: an imported blob, a payload
  whose keys are data, or a heterogeneous or null-bearing list (a declared array has
  never accepted a `null` element, so this is the only spelling for one).

  A container declares either its interior or `open`, never neither: `ArrayFieldDef` and
  `ObjectFieldDef` are unions, so `{ kind: 'object' }` on its own does not type-check.
  Opacity is a claim the schema makes rather than something inferred from a missing
  `items`/`properties`, so forgetting to describe a container's elements is a compile
  error instead of a silently unchecked field.

  An open container is still held to its own kind — an open `object` refuses an array,
  an open `array` refuses an object — which is why this is a flag on the container kinds
  rather than an "any JSON here" kind of its own: a type meaning "a list, contents
  unspecified" can still say so. It is exempt from the schema only. Content field names
  are still checked at every depth inside one, since that rule is about what a filter
  path can address rather than about what the type promised. Query reach is unchanged: a
  content path walks into an open container, because the query engine reads the content
  rather than the schema.

  Open and declared are different shapes, not degrees of one. They hash differently, so
  `schemaHash` tells them apart. Changing a type from one to the other is schema drift in
  **both** directions — closing an open container refuses content it used to accept, and
  opening a declared one accepts content it used to refuse — so neither is an
  additive-in-place change, and the remedy is a version bump. `isCompatible()` reads them
  the same way: an open candidate satisfies a required container only where the required
  side asks nothing of its interior, since a bag promises a consumer nothing to read.

  ## What a schema may declare

  A schema is a promise that a field is meaningful, so a promise nothing can satisfy is
  refused where it is written. `defineType()` already applied that to a declared name no
  filter could ever address; two more cases join it, both answering
  `StackValidationError` (wire: 422 on `POST /types`).

  **`defineType()` refuses a schema declaring `__proto__`, `constructor` or `prototype`
  as a top-level field name**, at exactly the scope the write rule holds — a nested
  declaration names a field a record can carry, so it is left alone. A declaration
  cannot license what the write rule refuses, so accepting one defined a field no record
  could carry; where the declaration was `required`, it defined a type no record could
  satisfy at all, since supplying the field is refused as a reserved key and omitting it
  is refused as a missing required field.

  **Fixed: `defineType()` reports a malformed schema instead of failing inside the
  machinery that reads it.** It takes a `TypeSchema`, but a schema arriving at
  `POST /types` is parsed JSON no compiler has seen, so every malformed shape is
  reachable: a definition that is not an object, one naming no `kind` or an unrecognized
  one, a non-boolean `required`/`open`, a container declaring neither its interior nor
  `open`, and a container declaring both (contradictory — one of the two would have to be
  ignored, and nothing says which). Two of them threw a raw `TypeError` out of schema
  hashing; the rest were accepted and defined a field whose every write failed against an
  expectation the schema never stated (`Expected undefined, got string`), sending the
  caller looking through their content for a bug that was in their type. All now name
  each bad field and what is wrong with it, checked recursively through `properties` and
  `items`.

  `__proto__`, `constructor` and `prototype` remain refused as top-level _content_ keys
  independently of the schema, including inside an open container.

  ## What does not change

  **Additive-in-place evolution is unchanged in mechanism and narrower in what it
  licenses.** Validation runs on write and the schema lives in the stack, so a reader
  holding an older idea of a type still reads records carrying fields it was never taught
  about, and a content patch still preserves fields the caller didn't name. What
  changed is that _writing_ a new field means declaring it first — a `defineType()` call
  with the field added, which is already the additive-legal path, not a version bump.

  A content patch validating against the record's **own stored type** rather than the latest is
  what keeps this safe across a migration: an unswept `@1` record answers to `@1`'s
  schema, so a field that exists only in `@2` is refused until `migrateAll()` moves the
  record. A field can only ever be added to a schema in place, so a stored record cannot
  accumulate content its own type does not declare.

  **For server authors:** the content rule is a `Stack` invariant that a server built on
  core inherits through ordinary record validation, and a third content-key rule for a
  server mapping request bodies onto storage directly to apply itself. It answers **422**
  (code `validation`) on `POST /records`, inside a `PATCH /records/:id` content patch, and on
  `POST /records/:id/migrate`. The two schema rules answer **422** on `POST /types`.

## 0.28.0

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

## 0.27.0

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

## 0.26.0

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

## 0.25.0

### Minor Changes

- [#253](https://github.com/haverstack/core/pull/253) [`8a31b4e`](https://github.com/haverstack/core/commit/8a31b4ecb0117c86e1c5004c52f73fec9730f625) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Sort by a top-level content field: `query({ sort: { contentField: 'publishedAt', direction: 'desc' } })`. A consumer wanting a bounded page in a meaningful order previously had to page the whole matched set and sort it in memory — a cost that grew with the stack while the page stayed the same size.

  `QuerySort` gains a `contentField` member beside `field` rather than widening `field` to a string: a content field may be named `version`, and a `'content.'` prefix collides with the filter path separator. Over the wire the two are `?sortContent=` and `?sort=`, and a request naming both is refused.

  The ordering is defined once in core so no two adapters answer one query differently. A field orders as the kind its schema declares — dates as instants, booleans as false-then-true — a record holding no value at the field sorts last in both directions, numbers precede text where types disagree about a field name, and text orders by a case- and accent-folded key (`apple`, `Émile`, `Zebra`) rather than by code point. What that fold does not promise — locale tailoring, script-aware or natural-number ordering — is stated in `docs/spec/data-model.md` § Text ordering.

  SQLite-backed adapters materialize a `content_sort` index, maintained on every write alongside `file_refs`, and only for top-level scalars — the same line `file-ref` indexing draws.

  `AdapterCapabilities` gains `contentFieldSort`, and `sortableFields` is now enforced rather than merely declared: a sort an adapter has not declared throws `StackQueryError` instead of being answered in some other order. `sortableFields` is typed `NativeSortField[]`, since content fields are unbounded and an adapter that indexes content for sorting indexes every top-level scalar.

  `MemoryAdapter` now honors `sort`, where it previously returned insertion order whatever the query asked for.

- [#253](https://github.com/haverstack/core/pull/253) [`a9f6ebf`](https://github.com/haverstack/core/commit/a9f6ebfc63824d604cd96647aaf862c9ad362275) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Add `filter.contentPresent`, the question an exact-match filter value cannot ask: which records hold a value at a path at all. A `null` content filter already matched "no value at the path, or a value that is null" — this is the other side, and without it an app wanting only the records that _have_ a field had to carry a redundant boolean beside it.

  ```ts
  query({ filter: { contentPresent: ['publishedAt'] } }); // published articles
  query({ filter: { content: { publishedAt: null } } }); // drafts
  ```

  It lists paths, all of which must hold a value (an intersection, like `tags`), and an empty list filters nothing. A path holds a value when at least one non-null value is reachable at it, so it reads an array element-wise exactly as a content filter does. Where a path is multi-valued the two filters are not strict complements — `tags: [null, 'x']` satisfies both — which falls out of element-wise matching rather than being a special case.

  `AdapterCapabilities` gains `contentPresenceQuery`, a third content flag beside `nestedContentQuery` and for the same reason: a server promising to match a content value has not thereby promised to answer whether one is there, and reading it as such would hand a client the unfiltered superset that ignoring the filter produces. It travels in the `POST /records/query` body only, as `filter.content` does.

## 0.24.0

### Minor Changes

- [#250](https://github.com/haverstack/core/pull/250) [`0c76cb7`](https://github.com/haverstack/core/commit/0c76cb7b51f2ea407521ae1df1ff0c8e5852d53e) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Add `Stack.getAttachmentRecords(fileId)`, the candidate set `firstRecordedAttachment()` orders: every `_attachment` record describing a file, family-wide by `baseId`, including soft-deleted and unlisted records, content-filtered only where the adapter declares `contentFieldQuery`, and cursor-walked to exhaustion. Sorted earliest-recorded first, so `records[0]` is the record that establishes the file's `mimeType` and the two helpers compose without the caller re-sorting. Core exported the tie-breaker but not the lookup that safely feeds it, leaving every server to re-derive a query with three ways to get it wrong.

  It lands on `Stack` and deliberately not on `StackClient`: the lookup answers a presentation question about an access decision already made, so a scoped version would impose a second, different permission check and silently drop metadata the requester is entitled to.

  `_attachment` lookups are now family-wide throughout, where they were pinned to `_attachment@1`. A record migrated to a later version of the family now establishes the file's `mimeType` (so a conflicting later upload is rejected, where it was previously accepted), is purged by `deleteAttachment()`, and is seen by `collectAttachmentGarbage()` — which previously could not discover a file whose only metadata record had been migrated.

  `StackRecordAdapter.deleteUnreferencedAttachmentRecords()` takes `metadataTypeIds: TypeId[]` in place of a single `metadataTypeId`. Core resolves the `_attachment` family to concrete typeIds before the call, so adapters still need no `baseId` concept of their own.

## 0.23.0

### Minor Changes

- [#248](https://github.com/haverstack/core/pull/248) [`896b516`](https://github.com/haverstack/core/commit/896b5167d68690a307cba430ded97268c83fe218) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Add `createOptionsFromWireRecord()` to `@haverstack/core/wire`

  `POST /records` is the one endpoint where a client sends a whole record and
  the server may trust only part of it, and the three dispositions its fields
  take — stamped, conditionally dropped, forwarded — are not derivable from a
  field's name. A server got them right by naming each field it wanted and
  never reading `entityId`, which nothing enforces: the obvious
  `create(body.typeId, body.content, { ...body })` forwards a self-reported
  `entityId` and `principalId`, has no symptom, and passes every fixture.

  The helper takes a body, a `TokenSession` and the owner's DID, and returns
  the `typeId`, `content` and options `ScopedStack.create()` takes.
  `entityId` and `principalId` are absent from the returned type rather than
  merely unread. `createdAt`/`updatedAt` are dropped by value for anyone but
  the owner acting alone — every client sends both on every create, so
  forwarding them unfiltered turns an ordinary grantee create into a `403`.
  `unlistedAt` becomes `unlisted: true` for everyone, leaving the refusal to
  `ScopedStack`.

  `isOwnerActingAlone()` is exported beside it and now backs `ScopedStack`'s
  own owner-only gates, so the tier a server applies to a session and the one
  core enforces are one definition. A server needs it for hard delete,
  `commitMigration()` and `includeUnlisted` regardless.

  A present field whose value is the wrong shape is refused rather than
  dropped: a dropped `id` mints a different record than the one the client
  asked for, and a dropped `unlistedAt` publishes one the client meant to
  withhold. Which error class says so follows whether the failure names a
  field of the record being written — `StackQueryError` (400) for a body that
  is not a create request at all, `StackValidationError` (422), carrying the
  path, for one that is.

- [#246](https://github.com/haverstack/core/pull/246) [`e4119ea`](https://github.com/haverstack/core/commit/e4119eaa03f0510aa773b31cf36e860541857517) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Add the parse half of the request encoding to `@haverstack/core/wire`

  `adapter-api` builds requests and nothing in core parsed them, so every
  mirror pair was split across repositories with the parse side hand-written
  per implementation. `parseQueryParams()`, `parseQueryBody()`,
  `parseChangeParams()`, `parseIfMatch()` and `parseUploadFilename()` are now
  exported, and the round trip against the builders is pinned by a test rather
  than by each implementer transcribing the query-parameter table correctly.

  The parsers do not clamp `limit` — a ceiling is deployment policy — and do
  not gate on capabilities, which stays a separate `assertQueryCapabilities()`
  call.

  Two behavioural changes come with them. A malformed `If-Match` is now
  refused with `StackQueryError` instead of read as an absent header, which
  had silently degraded a fenced write to unconditional last-writer-wins. And
  `filter.baseId` and `presentAt`, which have no wire encoding, are refused
  rather than dropped: dropping either answers with a result set wider, or
  staler, than the one that was asked for.

  `parseDate()` moves to core and `@haverstack/wire-types` re-exports it, so
  the request and response sides share one definition.

## 0.22.0

### Minor Changes

- [#243](https://github.com/haverstack/core/pull/243) [`d945ded`](https://github.com/haverstack/core/commit/d945ded1ead75e6e3e11a6088afa72dd889c8342) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Add `getEntityByDid()` and `getOwnerEntity()` to `StackClient`, resolving a DID to its `_entity` card with the rules that make the answer single-valued: family-wide by `baseId` (so a card migrated to a later type version still resolves), including soft-deleted cards (which still reserve their `did`), and matched in memory when the adapter doesn't declare `contentFieldQuery`. Every caller that needed this lookup was re-deriving it, and two existing implementations (`Stack.ensureOwnerEntity()` in this repo, `entityRoutes`'s `resolveOwnerRecordId()` in the server) disagreed on the rules.

  `getOwnerEntity()` is `getEntityByDid()` for the one DID every stack reserves — the owner's own, named by `ownerEntityId`.

  Under `ScopedStack`, the result is filtered to what the request may read, and `includeUnlisted` is honored only for the owner acting alone — matching what `query()` itself permits rather than throwing. `null` therefore covers three cases that share one answer (missing, unreadable, or unlisted-and-not-permitted) and is never evidence a card is absent, per the anti-oracle rule.

  `Stack.ensureOwnerEntity()`'s bootstrap probe is now implemented in terms of `getEntityByDid()`, so there is one lookup rather than two.

- [#244](https://github.com/haverstack/core/pull/244) [`65476bd`](https://github.com/haverstack/core/commit/65476bd3f7aa025cec0790653bcc9cdb691bfce1) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `associate()`, `dissociate()`, `setPermissions()` and `setUnlisted()` now return the record they produced

  All four returned `Promise<void>` while every other version-bumping method on `StackClient` — `update()`, `undelete()`, `restoreVersion()`, `commitMigration()` — returns the record. Their wire endpoints already answer with a Record body (`docs/spec/wire-format.md` § Records) and `APIAdapter` already parses it, so the record was being fetched and then discarded. Callers can now report what they wrote without a second read.

  A no-op (a duplicate association, removing one that isn't there, a deep-equal permission set, setting `unlistedAt` to the state it already holds) returns the record unchanged: what marks it a no-op is the version that didn't move, not an answer that never came.

  `delete()` is deliberately unchanged — a hard delete leaves no record and no version to return.

  This is source-compatible for callers that ignore the return value; it is breaking only for code that structurally implements `StackClient` itself.

## 0.21.1

### Patch Changes

- [#236](https://github.com/haverstack/core/pull/236) [`d6b1fc3`](https://github.com/haverstack/core/commit/d6b1fc3cdc4e5f1511a780f1b328aae79408d398) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Harden the non-owner `_attachment@1` create carve-out so it no longer depends implicitly on `fileId`'s `kind: 'string'` schema declaration.

  `hasReadableReference()` — shared by `canAccessFile()` and the carve-out that lets a non-owner add an additional `_attachment@1` metadata record without re-uploading bytes — now excludes `_attachment@1` records from matching outright, rather than relying on `fileId` not being a `file-ref` field to keep a requester's own prior metadata record from satisfying it. No observable behavior change: the carve-out already refused a requester's own prior record for the same `fileId`, this just makes that guarantee hold on its own terms instead of by way of a schema detail declared elsewhere.

## 0.21.0

### Minor Changes

- [#232](https://github.com/haverstack/core/pull/232) [`64dfb36`](https://github.com/haverstack/core/commit/64dfb3621635438c9529b4be134b60cf936fb152) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Ask two guards for the value a caller supplied rather than for the key they named, so an explicit `undefined` is no longer read as a claim on the field it names.

  `ScopedStack.create()` refuses `createdAt`/`updatedAt` to everyone but the owner acting alone. That refusal now tests both options for a value: `undefined` carries no date, `Stack.create()` already reads it as absent, and a grantee passing one gets the ordinary current-time stamp instead of `StackPermissionError`. A server dropping the two fields from a non-owner `POST /records` body may therefore drop them by value — deleting the keys and setting them to `undefined` are both drops.

  `update()` now rejects a top-level patch key whose value is `undefined` with `StackValidationError` (422). A merge patch spells "leave this alone" by omission and "remove this" with `null`, and has no third state left for `undefined` — which cannot arrive over the wire in any case, since JSON has neither a literal for it nor a `JSON.stringify` that emits one. Accepting it resolved the ambiguity two ways at once: storage dropped the key, while the presence checks a patch passes through read it as a value. The visible effect was on `_app` cards, where a write-holder patching `{ did: undefined }` was refused for repointing a DID it never sent — a permission error naming a field the caller did not set, for a patch the owner got a validation error for. `ScopedStack.update()` applies the check ahead of its own binding fences, so the malformed patch is now the same error for every requester.

## 0.20.0

### Minor Changes

- [#227](https://github.com/haverstack/core/pull/227) [`59df7e6`](https://github.com/haverstack/core/commit/59df7e657a95cdc22a6f29c73c86e5d0e2d59b80) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Refuse a record-level `access: 'group'` permission whose `groupId` names a Record outside the `_group` family. Only a `_group` Record carries a roster; without the check, an app modelling its own `member`/`admin` relationship links turned every Record a permission was pointed at into an ACL, and a Record migrated out of `_group` kept resolving after it stopped being a group. Type-level grants already applied this rule — record-level permissions now match. Access that depended on the old behavior stops resolving: point the permission at a real `_group` Record.

- [#227](https://github.com/haverstack/core/pull/227) [`59df7e6`](https://github.com/haverstack/core/commit/59df7e657a95cdc22a6f29c73c86e5d0e2d59b80) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Raise `StackQueryError` (`bad_request`/400) rather than a bare `Error` for a `typeId` no definition exists for and for a malformed TypeId. Both are client-reachable over the wire, and an error outside the `StackError` taxonomy has no code for a server to map, so ordinary requests answered as 500s.

## 0.19.0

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

## 0.18.0

### Minor Changes

- [#220](https://github.com/haverstack/core/pull/220) [`5324f8e`](https://github.com/haverstack/core/commit/5324f8ec4ef6ef2225f3c05661e3d3d1d860512b) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Apply the attachment download safe-list to the whole `Content-Type` candidate, not a prefix of it. `isSafeAttachmentContentType()` now requires a single well-formed MIME type (`type/subtype` plus optional parameters), so a multi-type value such as `image/png,text/html` — which a browser resolves to its last type while a check stopping at the first `;` reads the first — is forced to `application/octet-stream` rather than served as-is.

- [#220](https://github.com/haverstack/core/pull/220) [`d0c0bb2`](https://github.com/haverstack/core/commit/d0c0bb25bae95f1285e2b2a0db980d0c4d215ac2) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Present a soft-deleted Record as a tombstone under `ScopedStack`, and refuse mutations aimed at one.

  `get()` and `query({ includeDeleted: true })` return identity, clock, `version`, `deletedAt` and `permissions` with an empty `content` and no associations, `parentId` or authorship; the change feed carries the same projection, so no channel serves more of a deleted Record than a fetch by ID does. `permissions` is retained because it decides whether the caller may `undelete()`; history is deliberately exempt and still serves the content, since reviewing a Record is how a caller decides to restore it.

  `update()`, `associate()`, `dissociate()`, `setPermissions()`, `setUnlisted()` and `restoreVersion()` now throw `StackConflictError` on a soft-deleted Record — asked after the authority decision, so a requester who cannot read it still gets `StackNotFoundError` rather than learning the ID names something. `undelete()` and `commitMigration()` are unaffected.

  This resolves a contradiction between the spec's two accounts of soft delete: `versioning.md` called a soft-deleted Record a tombstone whose "current state is gone" while the implementation served it whole.

- [#220](https://github.com/haverstack/core/pull/220) [`5324f8e`](https://github.com/haverstack/core/commit/5324f8ec4ef6ef2225f3c05661e3d3d1d860512b) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Let a readable unlisted record convey access to the file it references. `ScopedStack.getAttachment()` and the reference-creation gate scan referencing records with `includeUnlisted`, so a requester the record's own permissions admit reaches its attachment on the same terms as a listed record — unlisted governs enumeration, not reach.

## 0.17.0

### Minor Changes

- [#218](https://github.com/haverstack/core/pull/218) [`d27cfe4`](https://github.com/haverstack/core/commit/d27cfe4fc09406abda36c1c93f071446e13ef7b8) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `SubscribeOptions` gains `since`, a resume cursor forwarded to the adapter as
  `SubscribeChangesOptions.since` — the missing half of resumption. The plumbing on
  the adapter side already existed (`APIAdapter.subscribeChanges()` has honored
  `since` since it shipped, turning it into `Last-Event-ID`), but nothing on
  `Stack.subscribe()` or `ScopedStack.subscribe()` could pass one in. A consumer can
  now persist the last `seq` present on a delivered `RecordChange` and hand it back
  on the next `subscribe()` call to resume where it left off, rather than getting
  every change from the present onward after every restart. Note that a relaying
  stack delivers its own local writes through the same handler and those carry no
  `seq`, so what a consumer holds is the last cursor it saw, not the last change's.

  `since` means something only where a relay exists: a stack with no third party
  whose writes could have been missed has no cursor it could ever have minted.
  Passing `since` to a stack that relays nothing — including through
  `ScopedStack.subscribe()`, which never has a relay of its own — now throws
  `StackQueryError` rather than silently starting from the present, which would let
  the caller believe it resumed when it did not.

  A cursor outside the framable base64url charset is refused by `subscribe()` with
  the same `StackQueryError`, rather than being handed down for whichever adapter is
  underneath to reject in its own way — a malformed cursor now reports identically
  everywhere, the same posture `query()` already takes with a filter no adapter
  declared. The value stays opaque: this asks whether it can be framed, never what
  it means.

  `onReset` can now fire on the very first connection, when `since` names a cursor
  the far end will not honor (a `resume: false` server, an expired cursor) — that is
  a gap too, and the one an app most needs to hear about.

## 0.16.0

### Minor Changes

- [#214](https://github.com/haverstack/core/pull/214) [`609c320`](https://github.com/haverstack/core/commit/609c320728ff47cae3997042685a9fc2f7a12150) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Add `createdAt`/`updatedAt` options to `Stack.create()`, so an app — or a stack owner, through
  their own server — can import an existing corpus with its real dates instead of every record
  landing stamped with the import moment.
  - Unconditional on unscoped `Stack.create()`, like the existing client-minted `id` option.
    `ScopedStack.create()` accepts the same two fields, but only from the stack owner acting
    alone (undelegated, authenticated as themselves — the same tier that already gates hard
    delete, `commitMigration()`, and `includeUnlisted`); a grantee, or a delegated app acting for
    the owner, is refused with `StackPermissionError`. Over the wire, an owner-authenticated
    `POST /records` may carry both fields — but unlike `entityId`/`principalId`, which
    `ScopedStack` silently overrides, these are refused, and every client sends them on every
    create. A server must drop them from a non-owner body itself rather than forwarding it.
  - Omit `id` and it is derived from `createdAt`'s timestamp, so the two agree by construction.
    Supply both, and they are checked against each other using the same `idTimestampSkewMs`
    tolerance the ordinary `id`-vs-current-time check already uses (default 24 hours; `null`
    disables this check too) — disagreement beyond that tolerance throws `StackValidationError`
    rather than silently diverging. An owner's plain `id`-only create through `ScopedStack` is
    unaffected — it still gets the ordinary `id`-vs-current-time check, not this one.
  - `updatedAt` defaults to `createdAt`, not to the actual current time, so a plain import
    doesn't fabricate a fake edit and inflate version history. An `updatedAt` earlier than
    `createdAt` is a validation error, including when `createdAt` defaulted to now.
  - Both fields must be valid Dates within the range a record ID's timestamp prefix can
    encode (1970-01-01 through 3084-12-12); anything else is a `StackValidationError`. An
    `Invalid Date` in particular is refused rather than stored, since its `NaN` timestamp
    would silently switch off the checks above instead of failing them.
  - Dates are copied on the way in, so an import loop that advances and reuses a single
    `Date` across rows doesn't retro-edit the records it already wrote.

  See docs/spec/data-model.md § Record IDs.

## 0.15.0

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

## 0.14.0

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

## 0.13.1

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

## 0.13.0

### Minor Changes

- [#193](https://github.com/haverstack/core/pull/193) [`d556069`](https://github.com/haverstack/core/commit/d5560696f3ec1d08e9d49f66b79cbf2f5036dfef) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Relay changes that originate elsewhere. `Stack.subscribe()` now opens the adapter's feed alongside its own emitter, so a subscriber to a remote stack hears about writes made by anyone, and `onReset` — until now a documented option that could never fire — reaches the app when a gap opens that resumption could not close.

  `APIAdapter.subscribeChanges()` consumes `GET /changes` as SSE over `fetch`: refused locally when discovery advertises no feed, resolved once the server's `ready` frame makes subscribe-then-query gap-free, resumed with `Last-Event-ID`, reconnected with exponential backoff and full jitter, and re-authenticated through the existing single-flight 401 path.

  A relay is opened per subscription and carries that subscription's filter, because `entityId` and `parentId` are answerable only where the record is. A scoped view of a stack that relays refuses to subscribe with the new `StackRelayScopeError` rather than narrow a feed it cannot re-scope.

## 0.12.0

### Minor Changes

- [#185](https://github.com/haverstack/core/pull/185) [`779ddd6`](https://github.com/haverstack/core/commit/779ddd6599c8b9049ca6fbf1516a4a54705e9609) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Stop `ScopedStack` refusals from confirming which record IDs exist.

  A record the request cannot read now answers exactly as a missing one does. `ScopedStack.get()` returns `null` for an unreadable record instead of throwing `StackPermissionError`, and `update()`, `associate()`, `dissociate()`, `setPermissions()`, `delete()`, `undelete()`, `getVersions()`, `getVersion()` and `restoreVersion()` throw `StackNotFoundError` rather than `StackPermissionError` where the requester holds no read access. `StackPermissionError` is now reserved for a requester who can read the record — over the wire, 403 is earned by readability and everything else is 404.

  Record IDs encode their creation millisecond and increment within it, so the old distinction let anyone holding one ID confirm its same-millisecond siblings. Callers that branch on `StackPermissionError` to detect "exists but forbidden" will see `StackNotFoundError`/`null` instead; the distinction is still available to server operators, which `docs/spec/wire-format.md` § Server implementation checklist now asks them to log.

  Unaffected: refusals that never read the record — `commitMigration()`, `deleteAttachment()` and `collectAttachmentGarbage()` answer identically whether or not it exists — and reference-creation gating, which continues to collapse missing and inaccessible targets onto `StackPermissionError`.

  Fixtures gain `error-not-found-record-the-requester-cannot-read`, so a server that answers 403 there now fails conformance.

## 0.11.2

### Patch Changes

- [#184](https://github.com/haverstack/core/pull/184) [`fb33761`](https://github.com/haverstack/core/commit/fb33761ed30ddc26d9fd5beb4c1559267e2d01dc) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Correct the `repository` URL to the `git+https://github.com/haverstack/core.git` form npm validates provenance against.
