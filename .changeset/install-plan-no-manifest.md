---
'@haverstack/core': minor
---

`InstallPlan` carries the manifest's `appId`, `name` and `version` in place of the manifest itself. `installApp()` takes the caller's manifest and plans it again, so the plan never handed one back.
