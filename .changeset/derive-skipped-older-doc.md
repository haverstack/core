---
'@haverstack/core': patch
---

The doc comment on `MigrationBuilder.derive` says what deriving a field costs a content query: a filter or sort on that field leaves older versions out, reported through `skipped.older`, until `migrateAll()` migrates them. The README's reading-list example warns that the app is behind on `misfits.length > 0 || page.skipped?.newer`, since a content query reports newer versions through `skipped.newer`.
