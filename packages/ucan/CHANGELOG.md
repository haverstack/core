# @haverstack/ucan

## 0.3.1

### Patch Changes

- [#546](https://github.com/haverstack/core/pull/546) [`09ed994`](https://github.com/haverstack/core/commit/09ed994a3671cf442506d4ad19236c0ad147913b) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - README links to the spec and to other packages are absolute URLs, so they work on npm.

- [#549](https://github.com/haverstack/core/pull/549) [`a55f1e3`](https://github.com/haverstack/core/commit/a55f1e372cf01250505a6b6472439c64c4d0258d) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - The README now appears on npm for every package, and a release is refused if any package lacks one.

## 0.3.0

### Minor Changes

- [#530](https://github.com/haverstack/core/pull/530) [`93359fb`](https://github.com/haverstack/core/commit/93359fb131afabed3a793ac18a6789849c40735a) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - A stack can record that one identity follows another. `succeed([commitment, succession])`, on `Stack` and `ScopedStack`, checks the chain with the stack's `verifyDelegation`, its time bounds and its revocations, requires its root to be the commitment on the old DID's `_entity` card, and writes one `_succession` Record, a new built-in system type. It creates a card for the new DID when there is none. Under `asActor()`, only a session whose subject is the chain's audience may call it. Succession is one-shot: a DID that has succeeded another can't set a `successor`. `getSuccession(did)` returns `{ from, to }` or `null`. Both methods are on `StackClient`, so a custom implementation must add them.

  Delegations with a link issued by a succeeded DID are refused with `DelegationRefusedError`. For this, `VerifiedDelegation` gains `issuers`, the DID that issued each link, root first. `delegationVerifier()` reports it, and a custom `DelegationVerifier` must too.

- [#517](https://github.com/haverstack/core/pull/517) [`9bc052b`](https://github.com/haverstack/core/commit/9bc052b94c26d2eae2b9510fbd9d71f76c7f8d72) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - An identity can name its successor with UCAN delegations. `@haverstack/ucan` exports `SUCCEED_COMMAND` (`/haverstack/identity/succeed`), `issueSuccessorCommitment()` and `issueSuccession()`, whose output together is a chain from the old DID to the new one. `VerifiedDelegation` is now a union on `kind`: `VerifiedRecordDelegation`, with the fields it had, and `VerifiedSuccession`, without `families` or `verbs`. A custom `DelegationVerifier` must report `kind: 'record'` for the chains it accepts today. A session carrying a succession is refused with `DelegationRefusedError`.

  `delegationVerifier()` refuses a chain with a link naming `/haverstack` or `/`, which cover succession as well as the record verbs. Delegate `/haverstack/record` instead.

### Patch Changes

- [#524](https://github.com/haverstack/core/pull/524) [`0212878`](https://github.com/haverstack/core/commit/02128783e39bc16e311dfc96f582e114591428c9) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - README: the stack also checks a delegation acting as its owner against its own roster.

- [#532](https://github.com/haverstack/core/pull/532) [`bd28628`](https://github.com/haverstack/core/commit/bd286286edffa0816a374ad2ebf751c9821fa49a) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - The README names `/identity/succeed` as an endpoint that answers `DelegationRefusedError` with `invalid_delegation`, and shows how to present a succession to a stack behind a server.

- [#528](https://github.com/haverstack/core/pull/528) [`a6b9e2d`](https://github.com/haverstack/core/commit/a6b9e2dcca8a497db459d3b0356d791faf2b6a87) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - The README shows how to record a successor commitment on an `_entity` card.
- Updated dependencies [[`8c874e1`](https://github.com/haverstack/core/commit/8c874e16f1a73bfbcd8e3e91d2daf289d33a1b81), [`a6b9e2d`](https://github.com/haverstack/core/commit/a6b9e2dcca8a497db459d3b0356d791faf2b6a87), [`9a33fc9`](https://github.com/haverstack/core/commit/9a33fc97564ea426f5a9727a7b88c106640c6e24), [`0e9ab13`](https://github.com/haverstack/core/commit/0e9ab1303540f06e156bc04740a46cc11b198f05), [`08f0b8a`](https://github.com/haverstack/core/commit/08f0b8acadd40e1da11b7f3d57caa26406feb97c), [`05c9975`](https://github.com/haverstack/core/commit/05c99758ff7a86df60b8fc6010b0297f8c31d654), [`93359fb`](https://github.com/haverstack/core/commit/93359fb131afabed3a793ac18a6789849c40735a), [`2d6f6c4`](https://github.com/haverstack/core/commit/2d6f6c4711cdb904d4b8f9cdb342fb86e9ae84fa), [`0212878`](https://github.com/haverstack/core/commit/02128783e39bc16e311dfc96f582e114591428c9), [`7da5404`](https://github.com/haverstack/core/commit/7da5404d550a698625132ade681432091ecc03c8), [`c190558`](https://github.com/haverstack/core/commit/c190558980d96f312dd55d45098c715d49add89b), [`b086b67`](https://github.com/haverstack/core/commit/b086b67ac31099534e2d4bd3b7b1c179efcaffec), [`14b97a8`](https://github.com/haverstack/core/commit/14b97a832a6854e1238de3de94ec20498f15a6db), [`bd28628`](https://github.com/haverstack/core/commit/bd286286edffa0816a374ad2ebf751c9821fa49a), [`9bc052b`](https://github.com/haverstack/core/commit/9bc052b94c26d2eae2b9510fbd9d71f76c7f8d72)]:
  - @haverstack/core@0.50.0

## 0.2.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`d499fb1`](https://github.com/haverstack/core/commit/d499fb1aba8e968102eb6bd1bbd313ee6a75012e), [`24b9cd0`](https://github.com/haverstack/core/commit/24b9cd0caebedefbedb7bd85a939f54a341f68c9), [`017e382`](https://github.com/haverstack/core/commit/017e382e8cb06dcc4545bd854c27cbe7bb3e0604)]:
  - @haverstack/core@0.49.0

## 0.1.0

### Minor Changes

- [#512](https://github.com/haverstack/core/pull/512) [`4461d9f`](https://github.com/haverstack/core/commit/4461d9fae941d345f382df324ae2669d0d030ac4) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Every parameter of the app-facing API (`StackClient`, `Stack`, `ScopedStack`, `Collection`) and of the adapter contract now accepts its readonly form, at every depth, so a list written `as const` is accepted without a cast: a manifest's `types` and `requests`, a grant's `actions`, association and access edits, `create()`'s `associations` and `permissions`, typed content, query filters and a subscription's `kinds`. `issueDelegation()` and `validateChain()` in `@haverstack/ucan` do the same for a policy, its `meta` and a chain.

  The readonly form is the new exported `DeepReadonly<T>`, and every data parameter is written with it, options included. `ReadonlyTypeSchema` and `ReadonlyFieldDef` are removed; write `DeepReadonly<TypeSchema>`. Named shapes no longer spell `readonly`: `DefineTypeOptions.schema`, `StackOptions.migrations`, `ElementWriteOptions.expectSet`, `VerifiedDelegation`'s `families`, `verbs` and `cids`, `Session` and `DidCredential`'s `delegationChain`, `ucan`'s `ValidChain.delegations` are plain arrays, `ucan`'s `Delegation` is no longer `Readonly`, and `validateChain()` returns a copy of the chain it was given. `@haverstack/core/testing` exports `ReadonlyRejecters<T>`, which names the methods of `T` that refuse a readonly argument, for pinning an adapter class in a type test.

  What a callee keeps now shares no object with its caller. `MemoryAdapter` kept the arrays it was handed and returned its stored objects, so a caller's later change reached the store; the SQLite adapters returned the caller's own record from `createRecord()` and `importRecord()`; and `Stack` cached the schema object passed to `defineType()` and returned its cached Types from `getType()` and `listTypes()`. A subscription kept the caller's filter, and a scoped view from `asActor()` kept the caller's delegation chain, which it re-verifies on every operation. Each now copies what it keeps and what it returns with the new exported `copy()`, whose result type `Owned<T>` removes `readonly` at every depth, and the adapter conformance suite tests both directions.

  A value the library freezes is typed `DeepReadonly<T>`: `TypeHandle`, `Migration`, `MigrationBuilder` and `FieldOrigin`. `typeHandle()` takes its options as one inferred `DeepReadonly` object. `applyMergePatch()`, `isAuthorityAssociation()`, `listBlobs()` on `Stack`, `ScopedStack`, `MemoryAdapter` and `APIAdapter`, `Stack.verifyDelegationChain()`'s `expect`, and `@haverstack/ucan`'s `ChainOptions` and `didVerifier()` options now take `DeepReadonly` parameters too, and `applyMergePatch()` returns `DeepReadonly` content, since it shares the values it was handed. `capabilities`, `ownerEntityId` and `writers` on `StackClient` and `StackRecordAdapter` are no longer `readonly`. An install plan's `manifest` is a plain copy, no longer frozen: an approval applies a manifest only when its plan has the approved fingerprint. `copy()` keeps a function as it is rather than refusing it.

- [#502](https://github.com/haverstack/core/pull/502) [`cfd7a72`](https://github.com/haverstack/core/commit/cfd7a7209dd543adb69b2b06aadcc2995c6c542a) Thanks [@cuibonobo](https://github.com/cuibonobo)! - New package: issue, decode and validate UCAN Delegation 1.0 tokens. Verifies Ed25519, P-256 and secp256k1 issuers with canonical signatures, parses the UCAN policy language (refusing a malformed policy, never evaluating one), and checks what a chain is — signatures and the links from its subject to its audience — reporting its time bounds rather than enforcing them, since the caller owns the clock and the revocations. Powerline delegations are refused. `delegationVerifier()` is the verifier `Stack.open({ verifyDelegation })` takes, over the `/haverstack/record/create|read|update|delete` commands, reporting the families and verbs a chain names and each link's CID, refusing a policy it can't read as a list of families, and remembering a bounded number of did:key signatures by CID so per-operation reads stay cheap. `didVerifier({ resolveKey })` is the handshake's `verifyDid`, resolving keys exactly as chain validation does.

### Patch Changes

- Updated dependencies [[`dcfbf02`](https://github.com/haverstack/core/commit/dcfbf02ac837ae3fcdcc3660b729cdf9ac9059a7), [`cfd7a72`](https://github.com/haverstack/core/commit/cfd7a7209dd543adb69b2b06aadcc2995c6c542a), [`31bf34f`](https://github.com/haverstack/core/commit/31bf34fd0474fb5a8b5d1676454e90cb0a8fa3af), [`0e71dfb`](https://github.com/haverstack/core/commit/0e71dfbcbb5ffa15c8dc328dbeaf6165b7f05e6a), [`4461d9f`](https://github.com/haverstack/core/commit/4461d9fae941d345f382df324ae2669d0d030ac4), [`dcfbf02`](https://github.com/haverstack/core/commit/dcfbf02ac837ae3fcdcc3660b729cdf9ac9059a7)]:
  - @haverstack/core@0.48.0
