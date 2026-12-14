---
'@haverstack/ucan': minor
---

`issueDelegation()` borrows its options as `DeepReadonly<DelegationOptions>`, so a `pol` or `meta` written `as const` is accepted. `ValidChain` holds its own copy of the delegations it validated.
