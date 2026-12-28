# @haverstack/commons

## 0.46.1

### Patch Changes

- [#549](https://github.com/haverstack/core/pull/549) [`a55f1e3`](https://github.com/haverstack/core/commit/a55f1e372cf01250505a6b6472439c64c4d0258d) Thanks [@cuibonobo-agent](https://github.com/apps/cuibonobo-agent)! - The README now appears on npm for every package, and a release is refused if any package lacks one.

## 0.46.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`8c874e1`](https://github.com/haverstack/core/commit/8c874e16f1a73bfbcd8e3e91d2daf289d33a1b81), [`a6b9e2d`](https://github.com/haverstack/core/commit/a6b9e2dcca8a497db459d3b0356d791faf2b6a87), [`9a33fc9`](https://github.com/haverstack/core/commit/9a33fc97564ea426f5a9727a7b88c106640c6e24), [`0e9ab13`](https://github.com/haverstack/core/commit/0e9ab1303540f06e156bc04740a46cc11b198f05), [`08f0b8a`](https://github.com/haverstack/core/commit/08f0b8acadd40e1da11b7f3d57caa26406feb97c), [`05c9975`](https://github.com/haverstack/core/commit/05c99758ff7a86df60b8fc6010b0297f8c31d654), [`93359fb`](https://github.com/haverstack/core/commit/93359fb131afabed3a793ac18a6789849c40735a), [`2d6f6c4`](https://github.com/haverstack/core/commit/2d6f6c4711cdb904d4b8f9cdb342fb86e9ae84fa), [`0212878`](https://github.com/haverstack/core/commit/02128783e39bc16e311dfc96f582e114591428c9), [`7da5404`](https://github.com/haverstack/core/commit/7da5404d550a698625132ade681432091ecc03c8), [`c190558`](https://github.com/haverstack/core/commit/c190558980d96f312dd55d45098c715d49add89b), [`b086b67`](https://github.com/haverstack/core/commit/b086b67ac31099534e2d4bd3b7b1c179efcaffec), [`14b97a8`](https://github.com/haverstack/core/commit/14b97a832a6854e1238de3de94ec20498f15a6db), [`bd28628`](https://github.com/haverstack/core/commit/bd286286edffa0816a374ad2ebf751c9821fa49a), [`9bc052b`](https://github.com/haverstack/core/commit/9bc052b94c26d2eae2b9510fbd9d71f76c7f8d72)]:
  - @haverstack/core@0.50.0

## 0.45.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`d499fb1`](https://github.com/haverstack/core/commit/d499fb1aba8e968102eb6bd1bbd313ee6a75012e), [`24b9cd0`](https://github.com/haverstack/core/commit/24b9cd0caebedefbedb7bd85a939f54a341f68c9), [`017e382`](https://github.com/haverstack/core/commit/017e382e8cb06dcc4545bd854c27cbe7bb3e0604)]:
  - @haverstack/core@0.49.0

## 0.44.0

### Minor Changes

- [#512](https://github.com/haverstack/core/pull/512) [`4461d9f`](https://github.com/haverstack/core/commit/4461d9fae941d345f382df324ae2669d0d030ac4) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Every parameter of the app-facing API (`StackClient`, `Stack`, `ScopedStack`, `Collection`) and of the adapter contract now accepts its readonly form, at every depth, so a list written `as const` is accepted without a cast: a manifest's `types` and `requests`, a grant's `actions`, association and access edits, `create()`'s `associations` and `permissions`, typed content, query filters and a subscription's `kinds`. `issueDelegation()` and `validateChain()` in `@haverstack/ucan` do the same for a policy, its `meta` and a chain.

  The readonly form is the new exported `DeepReadonly<T>`, and every data parameter is written with it, options included. `ReadonlyTypeSchema` and `ReadonlyFieldDef` are removed; write `DeepReadonly<TypeSchema>`. Named shapes no longer spell `readonly`: `DefineTypeOptions.schema`, `StackOptions.migrations`, `ElementWriteOptions.expectSet`, `VerifiedDelegation`'s `families`, `verbs` and `cids`, `Session` and `DidCredential`'s `delegationChain`, `ucan`'s `ValidChain.delegations` are plain arrays, `ucan`'s `Delegation` is no longer `Readonly`, and `validateChain()` returns a copy of the chain it was given. `@haverstack/core/testing` exports `ReadonlyRejecters<T>`, which names the methods of `T` that refuse a readonly argument, for pinning an adapter class in a type test.

  What a callee keeps now shares no object with its caller. `MemoryAdapter` kept the arrays it was handed and returned its stored objects, so a caller's later change reached the store; the SQLite adapters returned the caller's own record from `createRecord()` and `importRecord()`; and `Stack` cached the schema object passed to `defineType()` and returned its cached Types from `getType()` and `listTypes()`. A subscription kept the caller's filter, and a scoped view from `asActor()` kept the caller's delegation chain, which it re-verifies on every operation. Each now copies what it keeps and what it returns with the new exported `copy()`, whose result type `Owned<T>` removes `readonly` at every depth, and the adapter conformance suite tests both directions.

  A value the library freezes is typed `DeepReadonly<T>`: `TypeHandle`, `Migration`, `MigrationBuilder` and `FieldOrigin`. `typeHandle()` takes its options as one inferred `DeepReadonly` object. `applyMergePatch()`, `isAuthorityAssociation()`, `listBlobs()` on `Stack`, `ScopedStack`, `MemoryAdapter` and `APIAdapter`, `Stack.verifyDelegationChain()`'s `expect`, and `@haverstack/ucan`'s `ChainOptions` and `didVerifier()` options now take `DeepReadonly` parameters too, and `applyMergePatch()` returns `DeepReadonly` content, since it shares the values it was handed. `capabilities`, `ownerEntityId` and `writers` on `StackClient` and `StackRecordAdapter` are no longer `readonly`. An install plan's `manifest` is a plain copy, no longer frozen: an approval applies a manifest only when its plan has the approved fingerprint. `copy()` keeps a function as it is rather than refusing it.

### Patch Changes

- Updated dependencies [[`dcfbf02`](https://github.com/haverstack/core/commit/dcfbf02ac837ae3fcdcc3660b729cdf9ac9059a7), [`cfd7a72`](https://github.com/haverstack/core/commit/cfd7a7209dd543adb69b2b06aadcc2995c6c542a), [`31bf34f`](https://github.com/haverstack/core/commit/31bf34fd0474fb5a8b5d1676454e90cb0a8fa3af), [`0e71dfb`](https://github.com/haverstack/core/commit/0e71dfbcbb5ffa15c8dc328dbeaf6165b7f05e6a), [`4461d9f`](https://github.com/haverstack/core/commit/4461d9fae941d345f382df324ae2669d0d030ac4), [`dcfbf02`](https://github.com/haverstack/core/commit/dcfbf02ac837ae3fcdcc3660b729cdf9ac9059a7)]:
  - @haverstack/core@0.48.0

## 0.43.0

### Minor Changes

- [#491](https://github.com/haverstack/core/pull/491) [`7dd8019`](https://github.com/haverstack/core/commit/7dd8019d93b8be86204c2fcfb6bf13c3384be486) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Export `POLL` and `VOTE`, the `org.haverstack/poll@1` and `org.haverstack/vote@1` types, now Draft.

## 0.42.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`e75fd78`](https://github.com/haverstack/core/commit/e75fd787d653e0ef9257832121d3d5c7e90fdd35)]:
  - @haverstack/core@0.47.0

## 0.41.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`eeeaf69`](https://github.com/haverstack/core/commit/eeeaf694bac965db1756952919de1f2cbbf77f0a)]:
  - @haverstack/core@0.46.0

## 0.40.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`fae64b4`](https://github.com/haverstack/core/commit/fae64b480a193eb71fbf7ebb56d3da11d56f9f2f)]:
  - @haverstack/core@0.45.0

## 0.39.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`f1985fd`](https://github.com/haverstack/core/commit/f1985fdf6af7308c8f6f49e44ae5d06e911177df), [`c4ed857`](https://github.com/haverstack/core/commit/c4ed857a27ee0faea99b425afded4e4bae70e389), [`e0475d2`](https://github.com/haverstack/core/commit/e0475d2fdd09581310d819d3d2b5effe4191603c), [`b02e69c`](https://github.com/haverstack/core/commit/b02e69c4675e7397d2fca76c314261a9744053bf), [`7f3d108`](https://github.com/haverstack/core/commit/7f3d108100dbb7a358fdc8d1bb6e3edb2455ec45), [`2169cff`](https://github.com/haverstack/core/commit/2169cff10f9c30bc44966c8ce90f5394cf50620d)]:
  - @haverstack/core@0.44.0

## 0.38.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`29041aa`](https://github.com/haverstack/core/commit/29041aad7002ab5dc5b89ee306aaf6b39c102d55), [`73ed256`](https://github.com/haverstack/core/commit/73ed2566ebff1c32b32b6d24fef8d76344890dca), [`b263486`](https://github.com/haverstack/core/commit/b263486c238257dac15be43e7bae68d4f110d062), [`52f9486`](https://github.com/haverstack/core/commit/52f9486d9e5a0a7c6a6c6235e4336223e4c90cfa), [`18608e5`](https://github.com/haverstack/core/commit/18608e50a8c77288f6c235f006de87193b9bea52), [`f810209`](https://github.com/haverstack/core/commit/f8102090ae6ccf2cc971c901c6258a83c0c51afe), [`70e8c6a`](https://github.com/haverstack/core/commit/70e8c6a4886f84f57498100df28eb8a7b6e91b99), [`ffc1b1a`](https://github.com/haverstack/core/commit/ffc1b1a17d3cae8878a44a61603480e5fd4568f7), [`03a6199`](https://github.com/haverstack/core/commit/03a619915d042753a6cd5c2e1801e75677f99595), [`e707ca6`](https://github.com/haverstack/core/commit/e707ca6d3d68c34a26015f507228c7549d5844e7)]:
  - @haverstack/core@0.43.0

## 0.37.0

### Minor Changes

- [#415](https://github.com/haverstack/core/pull/415) [`f616aaa`](https://github.com/haverstack/core/commit/f616aaa741c97fe1de1cfb262081e1f378082051) Thanks [@cuibonobo](https://github.com/cuibonobo)! - A type handle carries what `defineType()` takes: `typeHandle({ id, name, schema, migratesFrom })`, with `migratesFrom` given as a handle or a `TypeId`. `defineType(handle)` and a manifest's `types` take it as written. Migrations are typed values built with `migration(from, to, fn)`, where `fn` is checked as the first handle's content to the second's, and are passed to `Stack.open(adapter, { migrations })`. `migratesFrom` must name an earlier version of the same family, and `typeHandle()` and `defineType()` refuse anything else. `migration()` checks that pairing within a family and builds a step into another family without it, so an app's own type can migrate into a commons type. `Stack.open()` refuses a set of migrations it could not walk: a duplicate `from`, a malformed TypeId, a step backwards within a family, or a cycle. `registerMigration()` and `MigrationFn` are removed. `@haverstack/commons` drops `CommonsType`; its exports are plain type handles.

### Patch Changes

- [#446](https://github.com/haverstack/core/pull/446) [`d0b7950`](https://github.com/haverstack/core/commit/d0b795047ec9f8920a717a075f091cfa2462dc66) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Typed access goes through collections. `client.collection(handle)` returns a `Collection` typed by the handle's content, with one signature per verb — `get`, `query`, `subscribe`, `create`, `mutate`, `patchContent`, `associate`, `dissociate`, `amendAssociations`, `grantAccess`, `revokeAccess`, `amendAccess`, `delete`, `undelete` and `restoreVersion` — every one returning a typed record without a re-read. A collection spans the handle's whole family and migrates each record in memory to the handle's version. A record stored at a newer version is a misfit: `query()` reports it in `misfits` and keeps the page and cursor, `get()` throws `MisfitError`, and `subscribe()` carries it as `misfit`. A content write to a record at an older version commits its migration as a write of its own first. `collection()` refuses a handle whose `migratesFrom` has no migration passed to `Stack.open()`.

  The handle-first overloads of `get`, `query`, `create`, `mutate`, `patchContent` and `subscribe` are removed, with `TypedRecord`, `TypedQuery`, `TypedChange`, `TypedChangeSet` and `TypedSubscribeOptions`. `PatchOf` is removed: a collection's patch type is `ContentPatch<C>`, derived from its content type, and `StoredContent<C>` is what its reads return.

- Updated dependencies [[`7d30040`](https://github.com/haverstack/core/commit/7d30040c4b61b8e5881604d0c042fec9c7e45122), [`98401c0`](https://github.com/haverstack/core/commit/98401c0a1a8b86fd2bfec74072ca3c3504320b66), [`a40cee0`](https://github.com/haverstack/core/commit/a40cee01aaaf37baf95be802f266ff1ee6ce320d), [`fdca4ca`](https://github.com/haverstack/core/commit/fdca4ca25760b19a79bc660404ebf95cf9c9048b), [`c427f43`](https://github.com/haverstack/core/commit/c427f435620c5766121723a54516f5a68df63561), [`90d800a`](https://github.com/haverstack/core/commit/90d800a8e86c079855a17627582f015186ffe081), [`7d30040`](https://github.com/haverstack/core/commit/7d30040c4b61b8e5881604d0c042fec9c7e45122), [`da5148b`](https://github.com/haverstack/core/commit/da5148bdb3e25e770e947df0c4c2af5b2a6f0f44), [`44fc3f6`](https://github.com/haverstack/core/commit/44fc3f645839c3a5a5eef3463826dcc0098bf089), [`d0b7950`](https://github.com/haverstack/core/commit/d0b795047ec9f8920a717a075f091cfa2462dc66), [`f616aaa`](https://github.com/haverstack/core/commit/f616aaa741c97fe1de1cfb262081e1f378082051), [`9b4adef`](https://github.com/haverstack/core/commit/9b4adef9bbb205ef27c161724dd2fe863254ffd2), [`89e0a07`](https://github.com/haverstack/core/commit/89e0a07b03ade71449cd20b7ad0333761c39a41f), [`55c33ba`](https://github.com/haverstack/core/commit/55c33ba3c0a55ec01796bce8b633fbad4a79cf76)]:
  - @haverstack/core@0.42.0

## 0.36.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`6782ac9`](https://github.com/haverstack/core/commit/6782ac9a5c4e9211d979011f6a5eb46068768760), [`de4e587`](https://github.com/haverstack/core/commit/de4e587155f36cf077f47311b2677905211ee062), [`8049dd0`](https://github.com/haverstack/core/commit/8049dd0fda562d9e491e375613e2378fc93a63a8), [`ef500b8`](https://github.com/haverstack/core/commit/ef500b8cc0ffde261ae1294ac54f8a64bd9428d3)]:
  - @haverstack/core@0.41.0

## 0.35.0

### Minor Changes

- [#399](https://github.com/haverstack/core/pull/399) [`f57b470`](https://github.com/haverstack/core/commit/f57b470a85ca7807db175658161aec35b26a1b69) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Export each commons type as a type handle (`id`, `baseId`, `schema`, plus `name`), so `stack.create(NOTE, …)` and the other typed overloads derive content types from the canonical schema. `CommonsType` is now generic over its schema.

### Patch Changes

- Updated dependencies [[`a23b58b`](https://github.com/haverstack/core/commit/a23b58bf2cb911bb094dcfa9533c57454f06ca24), [`20f636a`](https://github.com/haverstack/core/commit/20f636abf14ff485e1c493707e1e1e35a051d07b), [`fb55e1f`](https://github.com/haverstack/core/commit/fb55e1fb992f106d42239b295cf9ba93b2b2c81b), [`cb9643a`](https://github.com/haverstack/core/commit/cb9643a48c4ed8357cd1c2b2c90aeabbc36245aa), [`a1bea0e`](https://github.com/haverstack/core/commit/a1bea0e9ee2a420b238cbaa5592ec88c35976ca4), [`c5da1f5`](https://github.com/haverstack/core/commit/c5da1f53bddfcf8f68cabb10a9d2df48104c8d71), [`38e7e9a`](https://github.com/haverstack/core/commit/38e7e9a852b69871ef591cea6506ed0d42b9839d), [`090b27c`](https://github.com/haverstack/core/commit/090b27c1e88aa24b151073b0e1eb95c881f94ce1), [`1963d5d`](https://github.com/haverstack/core/commit/1963d5da5d5d268768641b18f2f66bc50cc29a11), [`bef7f3e`](https://github.com/haverstack/core/commit/bef7f3eaed7f034c744f6c4c95086c244ddac80d), [`1568139`](https://github.com/haverstack/core/commit/15681396bd7e8c40f8fe7c4674dc25bd34ae64d4), [`9326323`](https://github.com/haverstack/core/commit/9326323f9a0546deedafe21db09cbaee32e5f77e), [`abed267`](https://github.com/haverstack/core/commit/abed2670c3a9017d21f23b4b6a31bde7cd3cde8a), [`dba0895`](https://github.com/haverstack/core/commit/dba0895678fefe80452b20ecfd14215e65a10736), [`d122a0a`](https://github.com/haverstack/core/commit/d122a0ad5f66bac3267f46a651f0122bb96e09e5), [`a4f7b74`](https://github.com/haverstack/core/commit/a4f7b74849941e5b84d062879090e46359aad827), [`721cbe3`](https://github.com/haverstack/core/commit/721cbe326806e64ead903fddd6034658b6e5d7f8), [`22a33cb`](https://github.com/haverstack/core/commit/22a33cbf42e80f2311090ae67341607c7f4d976e), [`9e33c53`](https://github.com/haverstack/core/commit/9e33c53e6fb963c62ba36161acedeedea32167ab), [`5813d84`](https://github.com/haverstack/core/commit/5813d84e8a909254875e67de22e157ed11efb070)]:
  - @haverstack/core@0.40.0

## 0.34.0

### Minor Changes

- [#357](https://github.com/haverstack/core/pull/357) [`44c2f68`](https://github.com/haverstack/core/commit/44c2f684f006263fe92e1795901067904f5b787a) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Rename the `org.haverstack/photo@1` type to `org.haverstack/image@1` (export `PHOTO` → `IMAGE`), since paintings, drawings, scans, and screenshots belong in it as much as photos. Its required `file-ref` field is `file` (was `image`) and the capture-time field is `capturedAt` (was `takenAt`). See docs/commons/image.md.

## 0.33.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`a431168`](https://github.com/haverstack/core/commit/a43116869768b7f6e7f7a7bb9712d6821d831498), [`4a3bc8e`](https://github.com/haverstack/core/commit/4a3bc8e86f69296ce18413e2225e6f35557a3b1c)]:
  - @haverstack/core@0.39.0

## 0.32.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- [#346](https://github.com/haverstack/core/pull/346) [`1b0e0c7`](https://github.com/haverstack/core/commit/1b0e0c73e386cd9adc178a8b56a72944bd334f46) Thanks [@cuibonobo](https://github.com/cuibonobo)! - `defineType()` takes a single object: `defineType({ id, name, schema, migratesFrom? })`, and `DefineTypeOptions` is that whole argument. A new `BaseId` alias names a type family; `StackType.baseId`, `RecordFilter.baseId`, `migrateAll(baseId)` and `grantType()`/`revokeType()`'s `typeOrBaseId: TypeId | BaseId` use it. `migrateAll()`'s parameter is renamed from `baseTypeId` to `baseId`.
- Updated dependencies [[`ce4ac6d`](https://github.com/haverstack/core/commit/ce4ac6da617549745aee4b7ccc1aacad3d8007b7), [`cd467d9`](https://github.com/haverstack/core/commit/cd467d90cab977001bc4b097f9291c6c49fae226), [`2f12d0a`](https://github.com/haverstack/core/commit/2f12d0a6ed6adab7d04cf858f566bad18826cdc9), [`546e28c`](https://github.com/haverstack/core/commit/546e28cf1d78f3a088d7962272a7d3bd70a9ff62), [`147bbdf`](https://github.com/haverstack/core/commit/147bbdf8e8ce50c5865875b0c56e410fee01994f), [`83ded9c`](https://github.com/haverstack/core/commit/83ded9c2274d5e1ca29e8de4fa714a9da5eff2d1), [`e36923c`](https://github.com/haverstack/core/commit/e36923cf3799f8d3a13176c23b293f4967e4928b), [`987d533`](https://github.com/haverstack/core/commit/987d53303099fc9478a5f6708651c8a898c3008d), [`fa9e4b8`](https://github.com/haverstack/core/commit/fa9e4b8be57a22b63bb63479f89644ea52bf038b), [`ad14212`](https://github.com/haverstack/core/commit/ad142122b11c74aee921e61441691c1914425ed2), [`4caed17`](https://github.com/haverstack/core/commit/4caed174a242fac5698018a63762a53f9b642ff6), [`e4c8628`](https://github.com/haverstack/core/commit/e4c862860111a090fe1b08cd63e2da71e62f1e56), [`40b3757`](https://github.com/haverstack/core/commit/40b3757a93a2dd1a68a7fbb40273efe3503719a6), [`e3057db`](https://github.com/haverstack/core/commit/e3057db5af528136270b3c418bb0021d3727d5a5), [`1b0e0c7`](https://github.com/haverstack/core/commit/1b0e0c73e386cd9adc178a8b56a72944bd334f46), [`7cffb1d`](https://github.com/haverstack/core/commit/7cffb1dc8e33993082aaa83599ba2e031a1c5cde)]:
  - @haverstack/core@0.38.0

## 0.31.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`11444f6`](https://github.com/haverstack/core/commit/11444f694cfa6b24fbe926cf7420d3523a3fa95f)]:
  - @haverstack/core@0.37.0

## 0.30.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`2465107`](https://github.com/haverstack/core/commit/2465107a242b1a77ec16f6cbd16c6c4e85ffc1e5), [`2465107`](https://github.com/haverstack/core/commit/2465107a242b1a77ec16f6cbd16c6c4e85ffc1e5)]:
  - @haverstack/core@0.36.0

## 0.29.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`227ddf8`](https://github.com/haverstack/core/commit/227ddf8eede5c1ea5a88f2336f33c8bde6280070), [`4368d1b`](https://github.com/haverstack/core/commit/4368d1bd990721f91e5e70f833417aded60ecd8b), [`1d3d8b9`](https://github.com/haverstack/core/commit/1d3d8b998bd52ac0f0b88707a7116007779a226a), [`ea2b328`](https://github.com/haverstack/core/commit/ea2b328b59ae4e4f2fcb8743b0359e49b7a79deb), [`70075a2`](https://github.com/haverstack/core/commit/70075a268a8fbae909dfb5fe9dae04a53f13f2e9), [`b4b21db`](https://github.com/haverstack/core/commit/b4b21dbc208937817f26602fd53751601e6d43a0), [`93111dc`](https://github.com/haverstack/core/commit/93111dcb4989a35c5c5160eb46b418fd829ed50e)]:
  - @haverstack/core@0.35.0

## 0.28.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`5feb1cd`](https://github.com/haverstack/core/commit/5feb1cd1a58726df6e9ff113daab57c27935d843)]:
  - @haverstack/core@0.34.0

## 0.27.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`b164b5f`](https://github.com/haverstack/core/commit/b164b5f553967ae6190b5bd60ff42ad128724494), [`a0163e7`](https://github.com/haverstack/core/commit/a0163e73126e487579502cd36a0e1be9e27ba30d), [`dc6f3b2`](https://github.com/haverstack/core/commit/dc6f3b28e42f4ab6ffd5c14ef9465155c8f1eb14), [`b34de0d`](https://github.com/haverstack/core/commit/b34de0d5aceb933aff91b82714c47ad96e9f00b2)]:
  - @haverstack/core@0.33.0

## 0.26.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`8e42a7f`](https://github.com/haverstack/core/commit/8e42a7fc0bf13be2b2697f10efb21a88c95752fc)]:
  - @haverstack/core@0.32.0

## 0.25.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`14a63db`](https://github.com/haverstack/core/commit/14a63db7ba51ae20bcd8e27ff7c40da5afb81683), [`0052b6b`](https://github.com/haverstack/core/commit/0052b6b14a32e9ada2faa4454999c33d2847c61a)]:
  - @haverstack/core@0.31.0

## 0.24.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`1010033`](https://github.com/haverstack/core/commit/101003350a4bb8e590c1942339fc405bef31aeb8), [`974f10a`](https://github.com/haverstack/core/commit/974f10aec3ebc1ebf47041152da105dbbecfd1a2), [`e1420b0`](https://github.com/haverstack/core/commit/e1420b0e27a9027d4d00e61e47874e8b1685cff7), [`fca0f79`](https://github.com/haverstack/core/commit/fca0f79196c2703d4fea168e983d519249012719)]:
  - @haverstack/core@0.30.0

## 0.23.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`06b791c`](https://github.com/haverstack/core/commit/06b791cb4c5e15dd06442ab2ebfabb82cd014745), [`c8e70ab`](https://github.com/haverstack/core/commit/c8e70ab0576336d1f58bfd8054406e7f445ea2b4), [`64cda3b`](https://github.com/haverstack/core/commit/64cda3bb5b7b21ec9277695fea8fd78516d0e6ca)]:
  - @haverstack/core@0.29.0

## 0.22.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`12e1a4b`](https://github.com/haverstack/core/commit/12e1a4bf9db1086a6b546859171f3a7bf72db322), [`e134c5a`](https://github.com/haverstack/core/commit/e134c5a8935893131361bc2da4ecff0de6ab0a5b)]:
  - @haverstack/core@0.28.0

## 0.21.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`e40e814`](https://github.com/haverstack/core/commit/e40e8143cda1b4a97ce930cd4e7f6d7b6b3f077f)]:
  - @haverstack/core@0.27.0

## 0.20.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`0bd803f`](https://github.com/haverstack/core/commit/0bd803f607d39faa776d5dcc1cb8bcb722d99651)]:
  - @haverstack/core@0.26.0

## 0.19.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`8a31b4e`](https://github.com/haverstack/core/commit/8a31b4ecb0117c86e1c5004c52f73fec9730f625), [`a9f6ebf`](https://github.com/haverstack/core/commit/a9f6ebfc63824d604cd96647aaf862c9ad362275)]:
  - @haverstack/core@0.25.0

## 0.18.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`0c76cb7`](https://github.com/haverstack/core/commit/0c76cb7b51f2ea407521ae1df1ff0c8e5852d53e)]:
  - @haverstack/core@0.24.0

## 0.17.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`896b516`](https://github.com/haverstack/core/commit/896b5167d68690a307cba430ded97268c83fe218), [`e4119ea`](https://github.com/haverstack/core/commit/e4119eaa03f0510aa773b31cf36e860541857517)]:
  - @haverstack/core@0.23.0

## 0.16.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`d945ded`](https://github.com/haverstack/core/commit/d945ded1ead75e6e3e11a6088afa72dd889c8342), [`65476bd`](https://github.com/haverstack/core/commit/65476bd3f7aa025cec0790653bcc9cdb691bfce1)]:
  - @haverstack/core@0.22.0

## 0.15.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`64dfb36`](https://github.com/haverstack/core/commit/64dfb3621635438c9529b4be134b60cf936fb152)]:
  - @haverstack/core@0.21.0

## 0.14.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`59df7e6`](https://github.com/haverstack/core/commit/59df7e657a95cdc22a6f29c73c86e5d0e2d59b80), [`59df7e6`](https://github.com/haverstack/core/commit/59df7e657a95cdc22a6f29c73c86e5d0e2d59b80)]:
  - @haverstack/core@0.20.0

## 0.13.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`46691c5`](https://github.com/haverstack/core/commit/46691c57f6b3b79f3d008fc29b2382c5eb3da006)]:
  - @haverstack/core@0.19.0

## 0.12.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`5324f8e`](https://github.com/haverstack/core/commit/5324f8ec4ef6ef2225f3c05661e3d3d1d860512b), [`d0c0bb2`](https://github.com/haverstack/core/commit/d0c0bb25bae95f1285e2b2a0db980d0c4d215ac2), [`5324f8e`](https://github.com/haverstack/core/commit/5324f8ec4ef6ef2225f3c05661e3d3d1d860512b)]:
  - @haverstack/core@0.18.0

## 0.11.0

### Minor Changes

- [#221](https://github.com/haverstack/core/pull/221) [`9397db8`](https://github.com/haverstack/core/commit/9397db86737ec2290dd06569fff119b7c386c1e8) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Add `SITE`, the `org.haverstack/site@1` commons type: `title` and `baseUrl`
  required, `description` and `handle` optional. Lets one personal stack back
  several published sites — a root page's `parentId` names the site it belongs
  to, and a `{ kind: 'relationship', label: 'site', target: { scope: 'record',
recordId } }` association on an `article`, `photo`, `bookmark`, or `post`
  says which site(s) publish it, multi-valued for cross-posting. `page`'s
  `collection` roots scope to a site by composing that association into their
  query rather than storing site membership on the collection. See
  `docs/commons/site.md` and the updated `page.md`/`README.md` conventions.

## 0.10.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`d27cfe4`](https://github.com/haverstack/core/commit/d27cfe4fc09406abda36c1c93f071446e13ef7b8)]:
  - @haverstack/core@0.17.0

## 0.9.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`609c320`](https://github.com/haverstack/core/commit/609c320728ff47cae3997042685a9fc2f7a12150)]:
  - @haverstack/core@0.16.0

## 0.8.0

### Minor Changes

- [#211](https://github.com/haverstack/core/pull/211) [`4fb733c`](https://github.com/haverstack/core/commit/4fb733c0a40d46fd4c192d6e2ac2bdb95458e4c7) Thanks [@cuibonobo](https://github.com/cuibonobo)! - Add `org.haverstack/post@1` — the broadcast utterance, completing the fourth cell
  (speech / unbounded audience) of the commons' text-type contract 2×2.

  `POST` exports `{ text: required, format, url }`, no date field by design — uttering
  is creating, and a mirrored `publishedAt` would equal `createdAt` on every record. See
  `docs/commons/post.md` for the full rationale and conventions.

## 0.7.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`9edf5d0`](https://github.com/haverstack/core/commit/9edf5d02925fc6db3d829c21e23150abf15d8a8f)]:
  - @haverstack/core@0.15.0

## 0.6.0

### Minor Changes

- Released for a breaking change in `@haverstack/core`.

### Patch Changes

- Updated dependencies [[`7db6eaf`](https://github.com/haverstack/core/commit/7db6eaff9dd96eccbc9e96e7a104f3529aa708c9)]:
  - @haverstack/core@0.14.0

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
