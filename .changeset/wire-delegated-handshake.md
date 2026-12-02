---
'@haverstack/wire-types': minor
'@haverstack/adapter-api': minor
'@haverstack/conformance-fixtures': minor
'@haverstack/record-adapter-sqlite': minor
'@haverstack/record-adapter-do-sqlite': minor
---

The handshake accepts a signed delegation. Servers list `ucan/dlg@1.0.0` in discovery's new `auth.delegations` and `POST /auth/token` takes `delegationChain`, a UCAN chain from a subject to the authenticating key, issuing a token that acts for that subject; a chain that fails to validate is the new `invalid_delegation` code. `APIAdapter` sends a credential's delegation, refuses a server that doesn't list that format, and refuses a session that ignored the chain. The SQLite token store keeps a delegated token's chain and returns it from `lookupToken()` and `listTokens()`; its `tokens` table gains a `delegation_chain` column. `supportsDelegation()` reads `auth.delegations` alone, since any key-proving method can carry a chain. New conformance fixtures pin the delegated handshake with real signatures.
