# @haverstack/ucan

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
