---
'@haverstack/core': minor
---

An `_entity` card can record its identity's successor commitment. The new optional `successor` on `EntityContent` holds the commitment's envelope, base64url-encoded, and `Stack.open()`'s `ownerProfile` accepts it. It is immutable once set. A write that sets it is checked with the stack's `verifyDelegation` and refused with `StackConflictError` unless it is a one-link succession chain whose subject is the card's `did`, a `did:key`; a stack opened without `verifyDelegation` refuses every such write. Under `ScopedStack`, only the owner or the DID the card names, each acting alone, may set it, and anyone else gets `StackPermissionError`.
