---
'@haverstack/core': minor
---

A Group can state its own rules for changing its roster. A `_charter` Record, a new built-in system type that only the owner acting alone may write, names a `_group` and lists which of `add-member`, `remove-member`, `add-admin`, `remove-admin`, `delete` and `undelete` need whose approval: a `count` of admins or members, or a share they must exceed (`moreThan`). `ScopedStack` enforces it. An action with no rule still takes one admin, and a Group with no charter behaves as it did. The owner is bound by none of it.

The requester approves a change by making it, and everyone else with a ballot on an `org.haverstack/poll@1` linked to the Group, whose option `id` is `charterOptionId(groupId, change)`. Making the change spends the approval.

`adminTermDays` limits an admin's standing, which lapses to a member's for every access decision, group management and signed delegations acting as the stack's owner included.

`CHARTER_TEMPLATES` has starting points: `twoAdmins`, `recall` and `yearlyTerms`. The governance log includes the charter of the stack's own roster.
