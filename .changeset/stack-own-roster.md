---
'@haverstack/core': minor
---

`_config` can name the stack's own roster. The new optional `rosterId` on `ConfigContent` is the ID of the one `_group` record in the stack that says who its members are. The owner acting alone sets, changes or clears it with `patchContent('_config', { rosterId })`. A malformed ID is refused with `StackValidationError`, and one naming no live `_group` in the stack with `StackConflictError`, `restoreVersion()` included. While `_config` names a group, nobody can soft-delete it, purge it or migrate it out of `_group`: each throws `StackConflictError` until the designation is cleared or changed.

`ScopedStack` now refuses every write to `_config` unless the owner is acting alone, whatever the record's permissions say. A refused write or history read of `_config` throws `StackPermissionError` even for a requester who cannot read it, where it threw `StackNotFoundError`.
