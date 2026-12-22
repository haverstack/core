---
'@haverstack/core': patch
---

The doc comment on `MigrationBuilder.derive` says what deriving a field costs a content query: a filter or sort on that field leaves older versions out, reported through `skipped.older`, until `migrateAll()` migrates them.
