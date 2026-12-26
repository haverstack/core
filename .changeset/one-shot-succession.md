---
'@haverstack/core': minor
'@haverstack/ucan': minor
---

A stack can record that one identity follows another. `succeed([commitment, succession])`, on `Stack` and `ScopedStack`, checks the chain with the stack's `verifyDelegation`, its time bounds and its revocations, requires its root to be the commitment on the old DID's `_entity` card, and writes one `_succession` Record, a new built-in system type. It creates a card for the new DID when there is none. Under `asActor()`, only a session whose subject is the chain's audience may call it. Succession is one-shot: a DID that has succeeded another can't set a `successor`. `getSuccession(did)` returns `{ from, to }` or `null`. Both methods are on `StackClient`, so a custom implementation must add them.

Delegations with a link issued by a succeeded DID are refused with `DelegationRefusedError`. For this, `VerifiedDelegation` gains `issuers`, the DID that issued each link, root first. `delegationVerifier()` reports it, and a custom `DelegationVerifier` must too.
