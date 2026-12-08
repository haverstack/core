---
'@haverstack/ucan': minor
---

`issueDelegation()` takes `pol` and `meta` written from `DelegationPayload`'s, readonly at every depth, so a policy written `as const` is accepted. `IpldValue` stays the decoded shape.
