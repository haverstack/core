---
'@haverstack/core': minor
---

A failed migration names its record. Whatever stops `migrateAll()`, a `presentAt: 'latest'` read, or a collection's read or migrate-then-patch — a migration step that throws, a check on the write, or no migration bridging the record's version — now carries the record's id and both TypeIds before its message. The error keeps its class, code and fields and carries what was thrown as its `cause`. A migration step that throws something other than an `Error` now arrives as an `Error` with that value as its `cause`.
