---
'@haverstack/core': patch
---

A migration write whose content fails validation now names the record and both TypeIds in its message. `migrateAll()`, `commitMigration()` and a collection's migrate-then-patch all go through it, so all three say the same.
