---
'@haverstack/core': minor
'@haverstack/adapter-api': minor
'@haverstack/adapter-local': minor
'@haverstack/record-adapter-sqlite': minor
'@haverstack/record-adapter-do-sqlite': minor
---

Every array in a public input type is `readonly`, so a list written `as const` is accepted wherever one is taken: `create()`'s `associations` and `permissions`, `editAssociations()`, `setAssociations()`, `editAccess()`, `setAccess()` (on `StackClient`, `Collection` and the adapter contract), `TypeGrant.actions`, an `AppManifest`'s `types` and `requests`, `InstallRequest.actions`, the list arms of `RecordFilter`, `ContentArm` and `CollectionQuery`, `ChangeFilter.kinds`, `Reach`, and `WireAuthTokenRequest.delegationChain`. `typeIsCompatible()` takes a `ReadonlyTypeSchema`, as `defineType()` and `isCompatible()` do. Stored content stays mutable: `GrantContent` and `InstallContent['requests']` no longer derive from the input types.
