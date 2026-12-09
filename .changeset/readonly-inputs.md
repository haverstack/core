---
'@haverstack/core': minor
'@haverstack/adapter-api': minor
'@haverstack/adapter-local': minor
'@haverstack/record-adapter-sqlite': minor
'@haverstack/record-adapter-do-sqlite': minor
---

A list is mutable only where its holder owns it. Every list a parameter borrows is `readonly`, so a list written `as const` is accepted wherever one is taken: typed content (`ContentOf<S>`, and so a collection's `create()` and `patchContent()`), `create()`'s `associations` and `permissions`, `editAssociations()`, `setAssociations()`, `editAccess()`, `setAccess()`, grants, manifests, the list arms of `RecordFilter`, `ContentArm` and `CollectionQuery`, `ChangeFilter.kinds`, `Reach`, `WireAuthTokenRequest.delegationChain`, and the adapter contract's `createRecord()`, `importRecord()` and `saveType()`. What a store holds and a call returns is owned, and stays mutable.

A parameter takes a named shape as the new `DeepReadonly<T>`, replacing the hand-written `ReadonlyTypeSchema` and `ReadonlyFieldDef`: `TypeGrant` derives from `GrantContent`, `InstallRequest` from the new `RequestedGrant` (the request as an `_install` stores it), and schema parameters, `hashSchema()`'s included, are `DeepReadonly<TypeSchema>`. Keeping a borrowed value takes ownership of it with `own()` on `@haverstack/core/adapter`, a deep copy; `MemoryAdapter` now keeps its own copy of what it is handed. `StoredContent` moves beside `ContentOf`, and `StoredContentOf<S>` is `StoredContent<ContentOf<S>>`. `InstallPlan`'s `requestsAdded`, `requestsRemoved` and `foreignRequests` are owned `RequestedGrant`s. `filterValues()` on `@haverstack/core/adapter` reads a filter field naming one value or many.
