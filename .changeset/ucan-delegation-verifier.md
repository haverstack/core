---
'@haverstack/ucan': minor
---

New package: issue, decode and validate UCAN Delegation 1.0 tokens. Verifies Ed25519, P-256 and secp256k1 issuers with canonical signatures, parses the UCAN policy language (refusing a malformed policy, never evaluating one), and checks what a chain is — signatures and the links from its subject to its audience — reporting its time bounds rather than enforcing them, since the caller owns the clock and the revocations. Powerline delegations are refused. `delegationVerifier()` is the verifier `Stack.open({ verifyDelegation })` takes, over the `/haverstack/record/create|read|update|delete` commands, reporting the families and verbs a chain names and each link's CID, refusing a policy it can't read as a list of families, and remembering a bounded number of did:key signatures by CID so per-operation reads stay cheap. `didVerifier({ resolveKey })` is the handshake's `verifyDid`, resolving keys exactly as chain validation does.
