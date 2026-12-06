---
'@haverstack/core': minor
---

A failed migration names its record. Whatever stops `migrateAll()`, a `presentAt: 'latest'` read, or a collection's read or migrate-then-patch — a migration step that throws, or a check on the write — now carries the record's id and both TypeIds before its message, and what was thrown as its `cause`. It is always a `StackError`: one that already is keeps its class, code and fields; anything else a migration step throws, an app's own error or a non-Error, now arrives as a `StackMigrationError`.

`presentAt: 'latest'` and `migrateAll()` now migrate a family to one target: the end of the registered chain from the family's top, the highest version the app instance defines or a migration passed to it names. A collection's target stays its handle. `migrateAll()` refuses a stored record no migration carries to that target, where it used to skip it, and a `presentAt: 'latest'` read refuses one rather than stopping short of the target.
