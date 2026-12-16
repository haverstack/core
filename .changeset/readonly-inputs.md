---
'@haverstack/core': minor
'@haverstack/adapter-api': minor
'@haverstack/adapter-local': minor
'@haverstack/record-adapter-sqlite': minor
'@haverstack/record-adapter-do-sqlite': minor
'@haverstack/commons': minor
'@haverstack/adapter-conformance': minor
---

A list is mutable only where its holder owns it. Every named shape is defined once, plain, with mutable lists — `StackRecord`, `TypeSchema`, `TypeGrant`, `InstallRequest`, `AppManifest`, `CreateRecordOptions`, `RecordFilter`, `ContentArm`, `ChangeFilter`, `Reach`, `Session`, `ContentOf<S>` among them — and every parameter borrows its value as the new `DeepReadonly<T>`, so a value written `as const` is accepted wherever one is taken. That covers `StackClient`, `Collection` and every content parameter (`create()`'s content, `patchContent()`'s patch, `commitMigration()`'s content), `Stack.grantType()`, `planInstall()`, `installApp()` and the adapter contract, `createRecord()`, `importRecord()`, `saveType()`, `queryRecords()`, `queryReadable()` and every write's options among them. `ReadonlyTypeSchema` and `ReadonlyFieldDef` are removed.

Keeping a borrowed value takes ownership of it with the new `own()`, a deep copy: `MemoryAdapter` keeps its own copy of everything it is handed and returns copies of what it holds, `Stack.getType()` and `listTypes()` return copies of the cached Types, and a subscription keeps its own filter. `TypeHandle`'s fields are plain. `Lenders<I>` on `@haverstack/core/testing` names the methods of `I` that take an argument they do not borrow, for a type test that holds a boundary to the rule. `StoredContent` is exported from `type-handle.ts`, beside `ContentOf`. `filterValues()` on `@haverstack/core/adapter` reads a filter field naming one value or many. `StoredContentOf<S>` is `StoredContent<ContentOf<S>>`, which admits enum values the handle does not list.
