---
'@haverstack/core': minor
---

In a stack whose `_config.rosterId` names a roster, a signed delegation acting as the stack's owner holds only while its principal is an `admin` on that roster. Removing someone from the roster, or pointing `rosterId` at a Group they don't administer, refuses their delegation with `DelegationRefusedError` at the next operation, ends a live subscription at its next delivery, and makes `verifyDelegationChain()` refuse it too, all without the owner's key. The rule only withdraws authority: issuing a delegation still needs the key, and a `_revocation` still refuses one whoever is on the roster. A stack with no `rosterId`, and a delegation from any other subject, are unaffected.
