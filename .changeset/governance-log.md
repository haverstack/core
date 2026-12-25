---
'@haverstack/core': minor
---

Members can read the governance changes made while they were members. The new `getGovernanceLog({ after?, limit? })` on `StackClient` returns `{ entries, cursor }`, oldest first, where each entry is `{ recordId, entry }` and `entry` is a `RecordJournalEntry`. It covers every write to the roster `_config.rosterId` names, every write to a `_grant` whose grantee is that roster, and every change of `rosterId`. It is a view over existing journals and writes nothing.

A member of the roster, past or present, sees the entries from while they were on it, authority elements included. The owner acting alone sees every entry. An app acting for someone else is refused with `StackPermissionError`, and a stack with no roster designated is refused with `StackNotFoundError`. The new types are `GovernanceLogEntry`, `GovernanceLogPage` and `GovernanceLogQuery`.
