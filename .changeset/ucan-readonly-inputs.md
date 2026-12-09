---
'@haverstack/ucan': minor
---

`issueDelegation()` takes `pol` and `meta` as `DeepReadonly` forms of `DelegationPayload`'s, so a policy written `as const` is accepted. `IpldValue` stays the decoded shape.
