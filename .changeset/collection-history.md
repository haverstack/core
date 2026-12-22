---
'@haverstack/core': minor
---

A collection reads a record's history. `getVersion()`, `getVersions()` and `getJournal()` join `Collection<C>`, and a snapshot reads as `restoreVersion()` would bring it back: migrated in memory to the handle's version as a `CollectionVersion<C>`. A snapshot at a newer version makes `getVersion()` throw `MisfitError`, which carries it as `snapshot` in place of `record`, now optional, and appears in `getVersions().misfits` as a `VersionMisfit`. A snapshot from before the record entered the family is `null` from `getVersion()` and left out of `getVersions()`. For a record outside the family, `getVersion()` answers `null` and `getVersions()` and `getJournal()` throw `StackNotFoundError`. `getJournal()` returns `StackClient.getJournal()`'s entries unchanged.
