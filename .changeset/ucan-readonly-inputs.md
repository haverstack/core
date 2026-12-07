---
'@haverstack/ucan': minor
---

`issueDelegation()` takes `pol` and `meta` readonly at every depth, as the new `ReadonlyIpldValue`, so a policy written `as const` is accepted. `IpldValue` stays the decoded shape.
