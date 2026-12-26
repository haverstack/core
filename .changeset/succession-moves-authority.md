---
'@haverstack/core': minor
'@haverstack/adapter-conformance': minor
'@haverstack/record-adapter-sqlite': minor
'@haverstack/record-adapter-do-sqlite': minor
---

`succeed()` moves the old DID's authority to the new one. Grants, record-level permission elements and `_group` `member`/`admin` entries naming the old DID name the new one afterwards, as ordinary journalled writes; one the new DID already holds is not duplicated. When the old DID is the stack's owner, nothing moves. Moves left undone by a failure are finished by calling `succeed()` again with the same chain.

`createdBy`, `updatedBy`, journal actors and version snapshots keep the old DID. For access decisions the new DID counts as the author of what the old one wrote, and the old one no longer does: this covers `-own` actions, resharing, and downloading one's own upload.

A `Reach`'s `authored` arm takes `subjectIds`, a list, in place of `subjectId`. An adapter implementing `queryReadable()` matches a Record whose `createdBy.subjectId` is any of them, and an empty list matches none.
