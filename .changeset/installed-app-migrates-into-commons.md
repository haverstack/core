---
'@haverstack/core': minor
'@haverstack/conformance-fixtures': minor
---

An installed app can migrate its own type into a family it doesn't own, such as a commons type. Its manifest asks with `migratesInto: [{ from, to }]`, `planInstall()` shows the owner `migrationsAdded` and `migrationsRemoved`, and the `_install` record keeps what was approved. The app needs `update-any` on its own family and `create` on the target. New fixtures pin an admitted and a refused commit over the wire, and an install request carrying the entry.
