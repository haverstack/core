---
'@haverstack/core': minor
'@haverstack/adapter-api': minor
'@haverstack/adapter-conformance': minor
'@haverstack/record-adapter-sqlite': minor
'@haverstack/record-adapter-do-sqlite': minor
---

Succeeding the stack owner's identity moves ownership. When the old DID is `_config.ownerEntityId`, `succeed()` sets it to the new DID, along with the grants, permission elements and roster entries naming the old one. The new DID's card becomes the owner card that `getOwnerEntity()` returns and `ownerProfile` adopts, the reserved owner DID is the new one, and sessions for the old DID lose owner standing at their next operation. Every other write still refuses to change `ownerEntityId`.

An adapter's `ownerEntityId` now follows a `patchContent()` on `_config` that changes it, and the conformance suite checks that. `APIAdapter.succeed()` updates the adapter's `ownerEntityId` when it presents the owner's own succession.

A client that pins a server with `APIAdapter`'s `ownerEntityId` option, or passes a plain-string `ownerEntityId` to a local adapter's `open()`, must update the DID it expects after the owner is succeeded, and gets `OwnerMismatchError` until it does.
