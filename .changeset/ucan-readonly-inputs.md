---
'@haverstack/ucan': minor
---

`issueDelegation()` takes `pol` and `meta` as `Written<IpldValue>`, readonly at every depth, so a policy written `as const` is accepted. `IpldValue` stays the decoded shape.
