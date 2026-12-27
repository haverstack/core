---
'@haverstack/keys': minor
---

Create an identity whose key stays offline, and recover it by succession. `createIdentity({ store, deviceName, shares? })` generates an identity and a successor key, signs the commitment to the successor, and delegates to a new device key in the store. It returns both written-down keys as SLIP-39 phrases and stores neither. `delegateDevice({ identityPhrases, store, deviceName, expectedDid? })` adds a device later. `recoverIdentity({ phrases, commitment, newDid, exp? })` rebuilds the successor key and returns the `[commitment, succession]` chain the new identity presents to `succeed()`. The device delegation names no record families, so a session's chain needs a further link, signed by the device, that does. A recovered identity can't commit to another successor. The package now depends on `@haverstack/ucan`.
