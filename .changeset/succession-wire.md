---
'@haverstack/core': minor
'@haverstack/adapter-api': minor
'@haverstack/wire-types': minor
'@haverstack/conformance-fixtures': minor
---

A succession can be presented to a served stack. The new `POST /identity/succeed` takes `{ delegationChain }`, encoded as `/auth/token` encodes one, from a session whose subject is the chain's audience, and answers `{ from, to }`. A refused chain is `401` with code `invalid_delegation`, and one that contradicts what the stack holds is `409`. Presenting a recorded succession again answers `200`, even once its link has expired or been revoked. A server must add the endpoint, and one built on core answers it from `asActor(session).succeed(chain)`.

`APIAdapter.succeed(chain)` calls it, rejecting with `DelegationRefusedError` or `StackConflictError`. `@haverstack/core/wire` exports `parseSucceedBody()` and `WireSucceedRequest`, `@haverstack/wire-types` exports `WireSucceedRequest` and `WireSucceedResponse`, and `@haverstack/conformance-fixtures` exports `succeedFixtures` and the real envelopes they carry.
