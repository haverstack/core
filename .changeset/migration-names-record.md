---
'@haverstack/core': patch
---

A migration write whose content fails validation now names the record and both TypeIds, and says to repair the record at its stored version and migrate again. `migrateAll()`, `commitMigration()` and a collection's migrate-then-patch all go through it, so all three say the same.
