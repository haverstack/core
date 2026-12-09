---
'@haverstack/core': minor
'@haverstack/adapter-api': minor
'@haverstack/adapter-local': minor
'@haverstack/record-adapter-sqlite': minor
'@haverstack/record-adapter-do-sqlite': minor
---

Every array in a public input type is `readonly`, so a list written `as const` is accepted wherever one is taken: typed content (`ContentOf<S>`, and so a collection's `create()` and `patchContent()`), `create()`'s `associations` and `permissions`, `editAssociations()`, `setAssociations()`, `editAccess()`, `setAccess()` (on `StackClient`, `Collection` and the adapter contract), grants, manifests, the list arms of `RecordFilter`, `ContentArm` and `CollectionQuery`, `ChangeFilter.kinds`, `Reach`, and `WireAuthTokenRequest.delegationChain`. What a Record stores and a call returns stays mutable.

A shape that is both written and stored is defined once, as stored, and written as the new `Written<T>`: `TypeGrant` derives from `GrantContent`, and `InstallRequest` from the new `RequestedGrant`, the request as an `_install` stores it, and a schema input is `Written<TypeSchema>`, replacing `ReadonlyTypeSchema` and `ReadonlyFieldDef`. `StoredContent` moves beside `ContentOf`, and `StoredContentOf<S>` is `StoredContent<ContentOf<S>>`. `InstallPlan`'s `requestsAdded`, `requestsRemoved` and `foreignRequests` are stored-shaped, and `InstallPlan` carries the manifest's `appId`, `name` and `version` in place of the manifest itself: `installApp()` takes the caller's manifest, so the plan has nothing to hand back. `hashSchema()` takes a `Written<TypeSchema>`. `filterValues()` on `@haverstack/core/adapter` reads a filter field naming one value or many.
