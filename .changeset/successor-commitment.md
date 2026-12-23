---
'@haverstack/core': minor
'@haverstack/ucan': minor
---

An identity can name its successor with UCAN delegations. `@haverstack/ucan` exports `SUCCEED_COMMAND` (`/haverstack/identity/succeed`), `issueSuccessorCommitment()` and `issueSuccession()`, whose output together is a chain from the old DID to the new one. `VerifiedDelegation` is now a union on `kind`: `VerifiedRecordDelegation`, with the fields it had, and `VerifiedSuccession`, without `families` or `verbs`. A custom `DelegationVerifier` must report `kind: 'record'` for the chains it accepts today. A session carrying a succession is refused with `DelegationRefusedError`.

`delegationVerifier()` refuses a chain with a link naming `/haverstack` or `/`, which cover succession as well as the record verbs. Delegate `/haverstack/record` instead.
