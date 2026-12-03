---
'@haverstack/core': patch
---

A failed migration names its record. Whatever stops `migrateAll()`, a `presentAt: 'latest'` read, or a collection's read or migrate-then-patch — a migration step that throws, or a check on the write — now carries the record's id and both TypeIds before its message, keeping its class and code.
