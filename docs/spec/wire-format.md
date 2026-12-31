# API Wire Format

The API adapter speaks REST over HTTP with JSON bodies and standard status codes. It is the adapter for the served topology — the only one with a server behind it to enforce permissions and check app identity (see [Adapters § Concurrency & storage ownership](./adapters.md#concurrency--storage-ownership)).

## Discovery

A client hits this endpoint first to understand the server's identity and capabilities. The response supplies `ownerEntityId`, which the `APIAdapter` caches as a property of the same name for the session.

```
GET /.well-known/stack
```

```json
{
  "version": "1.0",
  "ownerEntityId": "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK",
  "capabilities": {
    "filter": { "content": "path", "contentPresent": true, "contentByType": true, "search": true },
    "sort": {
      "fields": ["createdAt", "updatedAt", "version"],
      "contentField": true,
      "contentFieldByType": true
    },
    "limits": { "attachmentBytes": 52428800, "contentBytes": 1048576 }
  },
  "auth": { "methods": ["did-challenge"] },
  "changes": { "transports": ["sse"], "resume": true, "records": true }
}
```

`auth` is optional and describes how a token can be earned here — see [Authentication § Advertising it](#advertising-it). `changes` is optional and describes the [change feed](./change-feed.md); its absence means the server offers none. `installs` is optional, and `{ "requests": true }` says the server takes [install requests](#installs); `@haverstack/wire-types` exports `supportsInstallRequests()` to read it. `blobs` is optional too, and `{ "list": true }` says the server [lists its blobs](#blobs); `supportsBlobListing()` reads it. So is `head`, and `{ "read": true }` says the server [reports its head](#head); `supportsHead()` reads it.

### Version negotiation

`version` is the wire protocol's own version, `MAJOR.MINOR`, and it is required — not the server's software version, which is the server's business and appears nowhere in this spec.

**A client refuses a server whose major differs from its own**, at `open()`, before any other request. A major bump is defined as a change that would make a client of an earlier major read a response wrongly — a field whose meaning changed, a shape that no longer parses the same way. There is no way to use such a server safely, and discovering it mid-session is worse than refusing: the caller is left unsure which writes landed.

**A minor difference is never a refusal, in either direction.** A higher server minor is additive fields an older client ignores; a higher client minor is optional fields the server may omit. Neither can make a response read wrongly — that is what makes them minor.

A response with no `version`, or one that isn't `MAJOR.MINOR`, is refused the same way a major mismatch is. The field is mandatory here, so its absence is a server that isn't implementing this spec, and guessing on its behalf would defeat the check.

`@haverstack/wire-types` exports the current `WIRE_PROTOCOL_VERSION` along with `parseProtocolVersion()` and `isProtocolCompatible()`, so a server implementation applies the same rule as `adapter-api` rather than reimplementing it.

### Reading `capabilities`

Every entry in `capabilities` may be absent, and a foreign server may name a `filter.content` rung or a `sort.fields` column this client has never heard of. All of it resolves the same way — **absent, malformed or unrecognized reads as the least capable value it could stand for** — under the one rule in [Adapters § Adapter capabilities](./adapters.md#adapter-capabilities), which also says why silence can never be read as support.

`@haverstack/wire-types` exports `normalizeCapabilities()`, so a client applies that rule once at `open()` rather than defaulting keys wherever it reads one, and a server implementation can check what its own response will be read as.

### Identity is trusted on transport

`ownerEntityId` in the response above is an **unsigned JSON field**, and nothing here challenges the server to prove it holds any binding to that DID. Structurally it cannot: the server deliberately never holds the owner's key (see [Identity](./identity.md)). So a client's belief about _whose stack it is talking to_ rests on TLS and the URL it was given — not on a signature, unlike every other claim in this system. A hostile or misdirected server can present itself as anyone's stack, and a client that writes private data to it has no cryptographic recourse. [Trust model](./trust-model.md) sets this beside what else a stack does and doesn't protect against.

This is inherent to the hosted topology rather than an omission, and it is stated here because the rest of the spec is otherwise scrupulous about naming exactly this kind of asymmetry. Proving a server↔owner binding is deferred alongside [key rotation](./identity.md#deferred-key-rotation): it needs a delegation the owner signs to a key the server holds, and nothing above forecloses one.

**A client that already knows which DID it expects can say so.** One following a Group's `stackUrl`, or reconnecting to a stack it has used before, holds that expectation. `APIAdapter`'s `ownerEntityId` option states it, comparing it against discovery's `ownerEntityId` and failing `open()` with `OwnerMismatchError` on any difference — including a discovery response carrying no `ownerEntityId` at all, which is not a match. The comparison is exact string equality; no DID method is normalized, since core resolves none of them. When [the owner's identity is succeeded](./identity.md#succeeding-the-owner), discovery reports the new DID and a client still expecting the old one is refused, until whoever runs it updates the DID it expects.

Two limits, so the option is not read as more than it is. It narrows misdirection to a server that already knows which DID it should be claiming — it does not make discovery identity a proof, and no client-side check can. And it runs on a response that has already been fetched, so a static `token`, if one was configured, reached that server before the check could refuse it: `ownerEntityId` guards what a client goes on to _write_, not what it already sent to a URL it chose to contact.

That second limit is specific to a static token. A client authenticating with a [DID credential](#authentication) sends nothing secret during discovery — it holds no token yet — and the handshake runs only after this check passes, so a server that fails it never sees a signature either.

## Authentication

Bearer token in the `Authorization` header. The adapter sends the token if configured; the server returns `401` if missing or invalid, `403` if the requester verified but lacks a grant (see [Error responses](#error-responses)).

```
Authorization: Bearer <token>
```

**How a token is earned is normative, not a sketch.** A client that cannot obtain a token programmatically has to be handed one out of band, which makes "the same client works against `localhost` or a remote provider" false at step zero — connecting. So the two endpoints below are part of this wire format, on the same terms as every other endpoint here, and are pinned by the same conformance fixtures (`@haverstack/conformance-fixtures`) — whose handshake fixtures carry a real DID, nonce and signature, so a server can verify one rather than trusting its own construction of the payload.

A server MAY additionally issue tokens by any scheme of its own; the handshake is the one a client can rely on finding.

### Advertising it

The handshake is optional to implement, so a server that implements it says so in [discovery](#discovery):

```json
"auth": { "methods": ["did-challenge"] }
```

A server whose handshake also accepts a [signed delegation](#the-handshake) names the formats it accepts, by envelope tag:

```json
"auth": { "methods": ["did-challenge"], "delegations": ["ucan/dlg@1.0.0"] }
```

`delegations` sits beside `methods` rather than in it, because it is not a way to earn a token: it says which delegation chains a token request may carry, and a chain is presented by a key that proves itself, so any method that proves possession of a key could carry one. `did-challenge` is such a method, with `delegationChain` allowed on `/auth/token`. It names formats rather than saying yes, so a later delegation format arrives as another entry and a client asks for the one it holds. Nothing else on the wire names a format, because an envelope carries its own: a UCAN delegation's payload sits under its `ucan/dlg@1.0.0` tag, so a chain says what it is wherever it travels. A server that doesn't list a client's format refuses the chain as `invalid_delegation`, so the client checks at `open()` instead of finding out then.

Absent `auth` means only whatever issuance scheme was arranged out of band. A client holding a DID credential then learns at `open()` that there is nothing to perform, rather than discovering it as a 404 partway through a handshake. It is an object rather than a boolean because issuance is the surface most likely to grow another entry — a consent flow (below) arrives here.

### The handshake

```
POST /auth/challenge   { "did": "did:key:z6Mk..." }
                     → { "nonce": "k7Qm2Zx...", "expiresAt": "2024-06-15T12:05:00.000Z" }

POST /auth/token       { "did": "did:key:z6Mk...", "nonce": "k7Qm2Zx...", "signature": "CIvHvqS..." }
                     → { "token": "...", "expiresAt": "...", "principalId": "did:key:z6Mk...", "subjectId": "did:key:z6Mk..." }
```

Both are unauthenticated — they are how a token is obtained. `signature` is base64url.

**A token request may carry a delegation.** On a server listing `ucan/dlg@1.0.0` in `auth.delegations`, `/auth/token` also takes `delegationChain`: a [UCAN Delegation 1.0](./access-control.md#signed-delegations) chain from a subject to `did`, as base64url envelopes, root first. The token it issues acts for that subject:

```
POST /auth/token       { "did": "did:key:z6Mk...", "nonce": "...", "signature": "...", "delegationChain": ["glhA..."] }
                     → { "token": "...", "expiresAt": "...", "principalId": "did:key:z6Mk...", "subjectId": "did:key:z6Mt..." }
```

The signature proves the principal and the chain, signed by the subject, proves the binding; a client never names a subject itself. `parseAuthTokenBody()` reads `delegationChain` whatever the server supports, and a server MUST NOT ignore one it was sent: issuing an undelegated token for a request that asked to act for someone answers a different question. It checks the chain with `Stack.verifyDelegationChain(chain, { principalId: did })`, present on a stack opened with a verifier, which validates every link's signature, the alignment from subject to `did`, time bounds, the families it names, the stack's own revocations and, for a chain [acting as the owner](./access-control.md#acting-as-the-owner), the stack's own roster, and requires the chain to end at `did` and begin at another identity. A server whose stack has no verifier answers any chain with `invalid_delegation`. It authenticates `did` exactly as its verifier resolves issuers, passing `didVerifier({ resolveKey })` as the handshake's `verifyDid`, so any key that can be delegated to can also sign in. It then issues a token and keeps the chain with it ([below](#the-session-a-token-names)); the stack checks the chain's expiry on every request, so the token's own lifetime needn't follow it. A chain that fails any of that is `invalid_delegation`. The chain is not part of the signed payload, and needn't be: a delegation is addressed to `did`, so presenting one with a handshake for that key confers nothing the key didn't already hold.

**The nonce.** Opaque to the client, but restricted to unreserved base64url characters (`A-Za-z0-9_-`), because it lands in a newline-delimited signing payload where an unconstrained value could span fields. Its lifetime is the server's to choose and it is returned rather than assumed, so no client has to guess; **it MUST be single-use and bound to the DID it was issued for.** A nonce redeemable twice is a replayable signature, and one redeemable by a different DID proves nothing about either.

**The token's `expiresAt` is advisory.** A client MAY renew ahead of it and MUST NOT depend on it being present — it is optional, so 401-driven renewal is the floor a client needs regardless, and `APIAdapter` uses only that today. A server should therefore read an aggressive expiry as costing a wasted round-trip per lifetime rather than as something clients will schedule around.

**What gets signed is not the nonce.** It is a domain-separated payload, built identically on both sides by `buildAuthChallengePayload()` in `@haverstack/core/wire` — exported for exactly this reason, so a server and a client cannot each derive "the same string" and diverge on the first ambiguity:

```
haverstack-auth-v1\n<origin>\n<did>\n<nonce>
```

`haverstack-auth-v1` is the domain-separation tag: any future signing primitive takes its own, so no signature made for one purpose ever verifies as another.

**`<origin>` is what makes the handshake safe to perform against a server you have not verified**, and it is the reason the payload isn't just the nonce. Discovery identity is only [trusted on transport](#identity-is-trusted-on-transport), so a client can be talking to a server that is not the one it meant. Without the origin, that server can fetch a challenge from the client's _real_ stack, pass the nonce along as its own, and redeem the returned signature there — a relay that costs it nothing and hands it a token as the client. Signing the origin the client believes it is talking to makes such a signature verify nowhere else.

Two rules follow, and a server that skips either has a conformance gap rather than a lenient implementation:

- **A server MUST build the payload from its own configured public origin**, never from a request header. `Host` and `X-Forwarded-Host` are client-controlled, so deriving the origin from one lets a client choose which origin it signs for, which is the whole property being bought.
- **A server MUST verify against the payload it builds itself.** Nothing signed or claimed by the client contributes to it beyond the `did` and `nonce` fields named above.

`@haverstack/core/wire` provides both halves — `signAuthChallenge()` / `verifyAuthChallenge()` — and `didCredentialFromKeypair()` builds the `{ did, sign }` credential `APIAdapter` takes. The credential is a **signing callback, never a private key**: key custody stays with the app (see [Identity](./identity.md)), so a caller is free to back it with a hardware key or a keychain prompt.

### Auth errors

Handshake failures carry their own vocabulary, deliberately outside [`WireErrorCode`](#wire-error-body): no Stack operation has begun, so none of them is a `StackError` and none has a class to reconstruct — the same reason `InvalidDidError` stays outside that hierarchy. One of them is used past the handshake: `invalid_delegation` also answers a refused chain at [`POST /identity/succeed`](#succession), the other endpoint a `delegationChain` is presented to.

| Code                 | Status | Meaning                                                                       | Retryable |
| -------------------- | ------ | ----------------------------------------------------------------------------- | --------- |
| `invalid_did`        | 400    | `did` is not a well-formed DID, or not one this server can verify             | No        |
| `unknown_nonce`      | 401    | Never issued, or already spent                                                | Yes       |
| `expired_nonce`      | 401    | Past `expiresAt`                                                              | Yes       |
| `invalid_signature`  | 401    | Does not verify against the payload                                           | No        |
| `invalid_delegation` | 401    | `delegationChain` does not validate, or is not from another identity to `did` | No        |

```json
{ "error": { "code": "expired_nonce", "message": "Challenge has expired" } }
```

The retryable column is the reason these carry codes at all, rather than being bodyless 401s, as a refused bearer token is. A stale nonce is not a credential failure — the window between issuing and signing is small but real — so a client re-runs the handshake once and proceeds. A rejected signature will be rejected identically forever, so a client that retried it would loop. Collapsing the two means choosing one of those failure modes for every caller.

**A server MUST NOT distinguish never-issued from already-spent** in the code it returns. The two differ only in what an attacker learns.

**Only a refusal is an auth failure.** An auth error body, or any `4xx`, refuses the credential. A bare `5xx`, or a connection that never answered, says nothing about it and may clear on a retry. `APIAdapter` reports a refusal as `APIAdapterHandshakeError` — wrapped in `APIAdapterReauthError` when it ends a 401-driven renewal — and anything else as the server or connection failure it is. That keeps a renewal that fails mid-outage from reading as an unrenewable credential, which a caller stops on: the [change feed](./change-feed.md#backpressure-and-reconnection) reconnects through it instead.

### Server implementation checklist

Core runs no server, so every control below lives in the implementer's code — and the fixtures cannot check any of them. A fixture pins the shape of a request and its response; each of these is a property of state or configuration, so **a server can pass every fixture in this spec and still be unsafe.** They are collected here rather than left scattered through the prose above because that is exactly the reading order that misses one.

- **Derive the signing origin from your own configured public origin, never from a request header.** `Host` and `X-Forwarded-Host` are set by the client. A server that builds the payload from one lets the client choose which origin it signs for, which silently restores the relay this binding exists to prevent — an impostor replays a harvested signature with the matching `Host` and it verifies. The failure has no symptom: every fixture passes, since none varies the header. Behind a TLS terminator, the configured value is the **public** origin clients dial, not the internal one the proxy forwards to.
- **Spend a nonce when it is redeemed** — do not merely check that it exists and has not expired. This is pinned by `authSequenceFixtures`, the one fixture group whose point is ordering; a single request/response pair cannot express "and not a second time".
- **Record which DID each nonce was issued to, and check it on redemption.** A redemption can be internally consistent — a valid signature by the DID it names — and still be a nonce that belongs to someone else.
- **Never let a client name its own subject.** A subject reaches a session only through a delegation it signed, or one the owner asserts through an admin surface of your own; an endpoint where an app requests a token for a user is an app choosing its own authority (see [below](#the-session-a-token-names)).
- **Open the stack with `verifyDelegation` if you accept delegations, and answer `DelegationRefusedError` with 401.** It is bodyless, except at [`POST /identity/succeed`](#succession). The stack validates a session's chain on every operation, so expiry, revocation, [succession](./access-control.md#delegations-end-at-succession) and [removal from the stack's roster](./access-control.md#acting-as-the-owner) reach a live token; the 401 sends the client's renewal into `invalid_delegation` rather than leaving it a token that no longer works. Revoking one is the owner's, through the record API (see [Access control § Revoking a delegation](./access-control.md#revoking-a-delegation)), so there is no endpoint of its own to serve.
- **Generate nonces in the base64url alphabet** (`A-Za-z0-9_-`) — `base64` output containing `+`, `/` or `=` is refused by conforming clients before they sign, so the error surfaces at the client rather than the server that caused it.
- **Return 401 and 403 for different things.** Anonymous or invalid token is 401; verified-but-ungranted is 403 (see [Error responses](#error-responses)). Collapsing them discards the distinction the whole identity model rests on.
- **Log the refusal you didn't send.** A 404 covering a record the requester could not read is [deliberately indistinguishable from a missing one](./disclosure.md) — to the client. The operator is not the adversary, so record which of the two it was, along with the requester DID (as [Identity](./identity.md#authentication-challengeresponse) already asks for denied-but-verified requests), the record ID, and the check that refused. Without it the distinction is lost to everyone: a grant that is subtly wrong looks exactly like a bad ID or a write that never landed, so it sends whoever is debugging it to the write path, which is the one place the bug is not. This is the bullet that makes the anti-oracle rule cheap to live with, and skipping it is how a deployment concludes the rule is not worth keeping. Treat the log as sensitive in its own right — "who asked after what, and was refused" is the sharing graph, written down.
- **Rate-limit record reads, not just writes.** The remaining ID-guessing attack is online — every candidate costs a request — so a limit sane for a personal Stack is most of the defence. One known millisecond is 32,768 candidates: 33 seconds to exhaust at 1000 req/s, 55 minutes at 10 req/s, and a single second of uncertainty about the timestamp multiplies both by a thousand. A server that answers an unauthenticated 404 with `WWW-Authenticate` keeps the login prompt working without reopening the distinction, since it says the same thing for a missing record.
- **Strip `includeUnlisted` before it reaches an unscoped `Stack`.** Routing the request through `ScopedStack` makes the owner-only refusal automatic; a server that maps query params or a subscribe request straight onto an unscoped adapter call must refuse or strip the flag itself, exactly as it already must for `createdBy` on a create body. See [Unlisted § The one unsafe path](#unlisted).
- **Serve a [head](#head) that every writer moves**, as that section requires. No fixture can see a second writer.
- **A duplicate client-minted `id` answers 409, and that is an existence check.** Anyone holding a `create` grant on any type can learn whether an ID is taken by trying to use it (see [Record IDs](./data-model.md#record-ids)). This one cannot be closed in the response — any answer other than "created" confirms the ID — and it is accepted rather than closed, because it is what makes a create safe to retry after a network blip. Unlike a read, it is loud: every probe writes a record stamped with the requester as `createdBy` that the owner can see and count, and that the requester cannot purge. Rate-limit creates, and narrow `idTimestampSkewMs` if a deployment wants the window tighter than 24 hours.

Two more sit in code this spec doesn't reach but a server does: `createdBy` [must be ignored on input](#records), and a session's two identities must reach `ScopedStack` without being swapped — `Stack.asActor()` takes the session whole, by field name, for that reason. A server built on core reaches the first through `createOptionsFromWireRecord()`, which cannot return the field.

### The session a token names

A token resolves to **two** identities — the principal that authenticated and the subject it acts for (see [Access control § Delegation](./access-control.md#delegation-principal-and-subject)). `/auth/token` reports both, and **reports them equal unless the request carried a delegation that validated**: proving key possession proves the principal and says nothing whatever about whom that key may act for. A client can't add a field naming its subject — an app that could would be choosing its own authority, and containment would evaporate. What it can add is the subject's own signature over the binding, which is what `delegationChain` is.

**A delegated session carries its chain.** The token store keeps it, `lookupToken()` returns it as `delegationChain`, and the server passes the session to `asActor()` as it passes any other: the stack validates the chain on every operation and counts it on the principal's side of the intersection as a [signed delegation](./access-control.md#signed-delegations).

Delegated tokens are also issued elsewhere: **the owner may assert the binding out of band**, through an admin surface of the server's own. That is safe without the subject's involvement because effective authority is the intersection of both parties' grants, so a mis-issued delegation cannot escalate anyone — the binding is a question of correctness and consent, not a security boundary.

**A subject authorizing an app directly is a signed delegation,** advertised in `auth.delegations` and issuing a token of exactly this shape. A consent flow that collects the subject's signature interactively, OAuth/IndieAuth-shaped, is an app's concern above it: what reaches the server is still the chain.

(`@haverstack/core` defines the `StackTokenStore` contract — `createToken(session)` / `lookupToken` / `listTokens` / `revokeToken` — and `record-adapter-sqlite` ships `NativeTokenStore`, a hashed-token reference implementation in its own file, separate from the records database, for servers that want DB-backed bearer tokens without rolling their own storage. This is optional tooling, not part of the wire protocol. `lookupToken()` returns an [Actor](./data-model.md#actor) with both identities always populated, and the `delegationChain` a delegated token was issued on, so no caller has to know which field stands in for the other when there is no delegation. `createToken()` takes the same shape `lookupToken()` returns, and `Stack.asActor()` takes it as is — see [Access control § Enforcement](./access-control.md#enforcement-stackasentity). Its values are DIDs, same as everywhere else — see [Identity](./identity.md).)

## Success responses

**A `200` carries a body.** Every endpoint that answers `200` is documented above or below with the shape it returns, and a success response always carries that shape — a Record, a Version, a Type, a query envelope, or an array of any of them. **No endpoint in the protocol answers `204`**: every one of them has something a client cannot get elsewhere, the purge included — it bumps no version and still answers with the record it destroyed, which is the only report of what that purge referenced.

Empty is not an encoding of anything — nor is a literal `null`. Absence is `404` — the status a nullable read (`GET /records/:id`, `GET /records/:id/versions/:version`, `GET /types/:id`, `GET /roster`) answers when the resource does not exist or the requester cannot read it — and an empty array is `[]`. A `200` with no body is a server that has not implemented the endpoint's half of this contract, and `APIAdapter` reports it as an `APIAdapterError` naming the endpoint rather than guessing which of the two it meant. Guessing is what the rest of this spec refuses elsewhere: reading an empty `200` on `GET /records/:id` as "no such record" would let a broken server answer an existence check confidently and wrongly.

**A body that is not JSON is the same failure.** A non-empty body that will not parse means something other than this server answered with a success status — a proxy's error page, a captive portal's redirect. `APIAdapter` reports that as an `APIAdapterError` too, carrying the status and an excerpt of what arrived, so it stays inside the error hierarchy a caller catches rather than surfacing as a bare `SyntaxError` naming a parse offset.

**So is a page whose `cursor` cannot be followed.** On every list `APIAdapter` reads to the end — versions, the journal, blobs and the governance log — `null` is the end, and any other `cursor` names a place further along. One that is missing, or that does not move the read on, is an `APIAdapterError` naming the endpoint: ending the read there would pass a prefix off as the whole list.

## Error responses

| Status  | Meaning                  | When                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **400** | Bad request              | `StackBadRequestError` (code `bad_request`) where the library can identify the malformed input itself — an undecodable pagination cursor, a malformed TypeId, search text the engine cannot parse, or a `typeId` no definition exists for (naming an undefined _type_ never addressed a record, so `not_found` would report a record missing that was never asked for); otherwise a lower-level parse failure (missing required field, invalid JSON) with no core-taxonomy equivalent                                                                                                                                  |
| **401** | Unauthorized             | Missing or invalid bearer token — no verified DID behind the request at all ("who are you?"); or a delegation chain that does not hold (see [The taxonomy root](#the-taxonomy-root))                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **403** | Forbidden                | `StackPermissionError` — the requester's DID verified but they lack access ("your claim is genuine; no"). Reserved for a requester who can **read** the record: telling anyone else that it exists would confirm a guessed or derived ID, so they get 404 instead. See [Refusals and disclosure](./disclosure.md)                                                                                                                                                                                                                                                                                                      |
| **404** | Not found                | `StackNotFoundError` — record or version does not exist, **or** exists and the requester cannot read it. The two are deliberately indistinguishable (previous row)                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **409** | Conflict                 | `StackConflictError` — operation blocked by a constraint violation (e.g. deleting a still-referenced attachment, a duplicate client-supplied `id`, deleting `_config` or [the stack's own roster](./identity.md#the-stacks-own-roster), changing an [immutable field](./data-model.md#immutable-fields)); or `StackSchemaDriftError` (code `schema_drift`) — `POST /types` redefining an existing `id` with a non-additive schema change                                                                                                                                                                               |
| **412** | Precondition failed      | `StackVersionConflictError` (code `version_conflict`) — an `If-Match` precondition doesn't match the record's current version. A distinct error type and status from `StackConflictError`/409 — the two have different recovery stories                                                                                                                                                                                                                                                                                                                                                                                |
| **413** | Request entity too large | `StackPayloadTooLargeError` (code `payload_too_large`) — an attachment upload, a record body, or a PATCH body exceeds the server's size limit (see [Request size limits](#request-size-limits)). Unambiguous status (no other code shares 413), so status-only reconstruction recovers this class even without a parseable body. `putAttachment()` also pre-checks the declared `limits.attachmentBytes` ceiling client-side and throws the same class before sending, so this status is a backstop, not the only enforcement point                                                                                    |
| **422** | Unprocessable entity     | `StackValidationError` — request is syntactically valid but content fails schema validation (e.g. a required field has the wrong type)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **503** | Service unavailable      | `StackTimeoutError` (code `timeout`) — the server abandoned an operation for taking too long, in practice a full-text search (see [Bounding query cost](#bounding-query-cost)). Nothing was applied, and the request is worth retrying — which is why this is not `bad_request`: that code tells a client its request was malformed and retrying won't help. Status-only reconstruction deliberately does **not** map 503 to this class: a bodyless 503 is usually a load balancer or a restarting process, and reporting that as a timeout would tell an app its query was too expensive when the server never ran it |
| **500** | Internal server error    | Reserved for `StackMigrationError` (code `migration`). Core throws it client-side — opening a stack with migrations it cannot walk, reading with `presentAt: 'latest'`, `migrateAll()`, `collection()` for a handle whose migration is missing and a collection's read of a record no migration reaches — and never from a server, so no response carries this code; it has a status because every code does. **Not** used as a generic catch-all: an unrelated server crash is a plain 500 with no wire error body, and clients must not infer `StackMigrationError` from status 500 alone (see below)                |

The distinction between **400** and **422** matters for write endpoints (`POST /records`, `PATCH /records/:id/content`, `POST /records/:id/migrate`, `POST /types`): a 400 covers a request that couldn't be parsed at all, or that is well-formed but addresses something that doesn't exist (an undefined `typeId`, a malformed TypeId, search text the engine cannot parse); a 422 means the server understood the request and what it addressed, but the content didn't satisfy the type schema. The distinguishing question is whether there was a schema to fail against: `StackValidationError.details` names the fields that broke, and an unknown type has no such detail to report — `Stack.create()` resolves the type and throws before the validation block runs for exactly this reason.

### Unrecognized input

**A query param or JSON body key an endpoint does not define is refused with 400 (`bad_request`), never ignored.** Ignoring it answers a different request than the one sent, and the difference is always in the direction the caller didn't ask for: a misspelled filter widens a query, a misspelled `purge` soft-deletes, a misspelled field on a token request mints a token for someone else. A 400 tells the caller at once; a 200 for the wrong request never does. The rule holds at every depth of a body: a filter's `createdBy`, a sort, a relationship target, an association or permission element (see [Data model § Associations](./data-model.md#associations)). The same goes for values: a boolean param takes only `true` or `false`, and a param that names one value appears at most once, since reading a repeat as its first value ignores the rest.

Three things sit outside it:

- **Keys an endpoint defines as ignored are not unrecognized.** A create body is a whole record, so it may carry every key a wire record has, and the server-assigned ones are dropped as [Records](#records) requires rather than refused.
- **Headers.** A request carries headers the application never sees — proxies and browsers add them — so an unrecognized one is ignored.
- **Responses.** A client reading a server's response ignores what it doesn't recognize, the way it ignores an [unrecognized frame](./change-feed.md). Strictness is the server's side of the contract, where the input is the client's intent.

A server built on core reaches this through the wire parsers in `@haverstack/core/wire`, one per endpoint that takes input, each of which refuses what its endpoint does not define:

| Endpoint                                              | Parser                          |
| ----------------------------------------------------- | ------------------------------- |
| `GET /records`                                        | `parseQueryParams()`            |
| `POST /records/query`                                 | `parseQueryBody()`              |
| `POST /records`                                       | `createOptionsFromWireRecord()` |
| `GET /records/:id`                                    | `parseGetRecordParams()`        |
| `PATCH /records/:id/content`, `PATCH /entity/content` | `parseContentPatchBody()`       |
| `PUT /records/:id/parent`                             | `parseParentBody()`             |
| `PUT /records/:id/unlisted`                           | `parseUnlistedBody()`           |
| `PUT /records/:id/associations`                       | `parseAssociationsBody()`       |
| `PUT /records/:id/permissions`                        | `parsePermissionsBody()`        |
| `DELETE /records/:id`                                 | `parseDeleteParams()`           |
| `POST /records/:id/migrate`                           | `parseMigrationBody()`          |
| `POST /records/:id/associations` and `/permissions`   | `parseAssociationEditsBody()`   |
| `GET /records/:id/journal`                            | `parseJournalParams()`          |
| `GET /governance`                                     | `parseGovernanceLogParams()`    |
| `GET /records/:id/versions`                           | `parseVersionsParams()`         |
| `GET /records/:id/associations`                       | `parseAssociationParams()`      |
| `GET /changes`                                        | `parseChangeParams()`           |
| `GET /attachments/:fileId`                            | `parseDownloadParams()`         |
| `POST /types`                                         | `parseTypeBody()`               |
| `POST /installs`                                      | `parseInstallBody()`            |
| `POST /auth/challenge`                                | `parseAuthChallengeBody()`      |
| `POST /auth/token`                                    | `parseAuthTokenBody()`          |
| `POST /identity/succeed`                              | `parseSucceedBody()`            |

The body parsers split errors the way [Records](#records) does for a create: a body that is not an object, carries a key its endpoint does not define, or lacks a field the endpoint requires is not that request at all, so it is **400**; a known field whose value is the wrong type is **422**, carrying the field's path. Endpoints a server defines beyond this spec owe the same refusal, parsed by the server itself.

### The taxonomy root

Every class in the table above extends the abstract `StackError`, so `err instanceof StackError` answers the one question a server's error middleware asks first: is this a Stack-domain failure with a wire representation, or an ordinary bug that should surface as a bare 500? Membership is exactly that guarantee — **a `StackError` carries a coded wire body**: it always has a `code`, and every code has a status whose response carries it. Every other error stays outside the hierarchy. Most have no wire mapping at all (`IdGenerationError`, `InvalidDidError`, `InvalidAuthChallengeError`, `SealedContentError`, `UseAfterCloseError`, `InvalidAdapterError`, `OwnerMismatchError`, `ScopeUnavailableError`, `MisfitError`). A 401 that refuses the session is bodyless on every endpoint: a missing or invalid token, which a server decides before core is asked anything, and `DelegationRefusedError`, which core throws once a session's chain no longer holds. A 401 that refuses what the request body presents carries an [auth code](#auth-errors): the [handshake's own](#the-handshake), and `invalid_delegation` for the `DelegationRefusedError` core throws at [`POST /identity/succeed`](#succession). No 401 carries a `StackErrorCode`, so none of these is a `StackError`.

**The `Stack` prefix is reserved for members.** A class named `Stack…Error` extends `StackError`, and no error outside the hierarchy carries the prefix, so the name alone says whether a server can serialize it.

The root adds no other structure. `StackVersionConflictError` remains a sibling of `StackConflictError` rather than a subtype (see the 409/412 rows above), and no other pair is related either, so catching a leaf class never catches a different failure by accident.

**A member keeps its state in plain fields, never `#private` ones.** A failed migration names its Record on a copy of the error that stopped it, keeping its class so a caller still branches on its `code` (see [Type migrations](./data-model.md#type-migrations)). The copy is made without the constructor, since constructors differ, so whatever a member carries has to survive being copied field by field.

### Wire error body

Every non-2xx response whose failure maps to the core error taxonomy carries a JSON body of the shape:

```json
{
  "error": {
    "code": "permission" | "not_found" | "conflict" | "version_conflict" | "validation" | "migration" | "bad_request" | "schema_drift" | "payload_too_large" | "timeout",
    "message": "human-readable description",
    "details": [ { "path": "title", "message": "expected string, got number" } ],
    "versionConflict": { "recordId": "rec-abc123", "expectedVersion": 5, "actualVersion": 7 },
    "schemaDrift": { "typeId": "com.example.myapp/note@1", "violations": [ { "path": "title", "message": "field removed" } ] }
  }
}
```

Each error code that carries extra structured data gets its own uniquely-named, uniquely-typed field, present only for that code — `details` for `code: "validation"` (`StackValidationError.errors`), `versionConflict` for `code: "version_conflict"` (the data an `ifVersion` retry loop needs: which record, what it expected, what actually won the race), `schemaDrift` for `code: "schema_drift"` (which Type, and which specific fields made the change non-additive). This keeps each field's shape fixed rather than making any one field polymorphic across codes.

`message` is for humans and not part of the contract: clients branch on `code`, and a server is free to word it as it likes. `code` is the authoritative discriminator — HTTP status is a transport hint (proxies and intermediaries rewrite statuses more often than bodies). Each core error class exposes the mapping both as a static (`StackPermissionError.code === 'permission'`) and on every instance (`err.code`), so serializing a caught error is a status lookup on the instance rather than a hand-maintained chain of class tests, and `APIAdapter` reconstructs the same class from the response. The vocabulary itself is `StackErrorCode` in `@haverstack/core` — it lives with the classes that carry it, and `@haverstack/wire-types` re-exports it as `WireErrorCode`.

Note that an instance `code` discriminates but doesn't narrow: TypeScript won't refine a `StackError` to a subclass from a literal `code` check, so reaching the payload fields (`errors`, `versionConflict` state, `violations`) still means an `instanceof` on the three classes that define them. Those three are leaves with no subtype relation, so unlike a full class ladder the checks are order-independent.

When a response has no parseable wire error body (a foreign server implementation, or a proxy that strips bodies but preserves status), `APIAdapter` still recovers the precise error from status alone for the unambiguous statuses (400/403/404/412/413/422) — **not** for 500, since that status is a generic "unhandled server exception" signal and would misclassify ordinary server bugs as `StackMigrationError`. `schema_drift` is the one deliberate exception to one-code-per-status: it shares **409** with `conflict` (both are "operation conflicts with a constraint" in HTTP terms), so status-only reconstruction of a bodyless 409 degrades to the generic `StackConflictError` — the precise class is only recoverable with a parseable body. When neither the body nor the status yields a typed error, `APIAdapter` throws its own generic `APIAdapterError`.

This mapping is pinned by the shared conformance fixtures (`@haverstack/conformance-fixtures`) so `APIAdapter` and any server implementation can't drift on it independently.

## Records

```
GET    /records              — query by native fields (see query params below)
POST   /records/query        — query including content field filters (JSON body)
POST   /records              — create
GET    /records/:id          — get one
PATCH  /records/:id/content  — merge a content patch; bumps version
PUT    /records/:id/parent   — move into a container, or to the root
PUT    /records/:id/unlisted — withhold from enumeration, or relist
DELETE /records/:id          — soft delete
DELETE /records/:id?purge=true — purge
POST   /records/:id/undelete — undelete (reverse a soft delete; idempotent)
POST   /records/:id/migrate  — commit a migration (change typeId + content together)
```

**A path parameter is one percent-encoded segment.** `:id`, `:version` and `:fileId` are sent through `encodeURIComponent`, so a value holding `/`, `?` or `#` addresses the endpoint the client named and no other. `.` and `..` cannot be encoded safely — URL parsing collapses them even as `%2e` — so `APIAdapter` refuses them with `StackBadRequestError` before sending anything.

**Every mutation answers with a record** — `POST /records`, `PATCH .../content`, `PUT .../parent`, `PUT .../unlisted`, the `POST` and `PUT` on `.../associations` and `.../permissions`, `DELETE` (soft), `POST .../undelete`, `POST .../migrate` and `POST .../restore/:version` all return `200` with the Record they produced. This holds for the writes that never bump `version` too — the record they answer with simply carries whatever `version`/`updatedAt` it already had (see [Versioning § Version history](./versioning.md#version-history)).

**A purge answers `200` with the record it destroyed**, as it last stood — the one response that is not the record a write produced, because this write produces none. A `404` for a record that was not there. It is what makes the purge's own report derivable client-side: the attachment associations and `file-ref` fields in that body are [the files the purge stranded](./attachments.md#a-purge-strands-the-bytes-it-referenced), and the purge has just destroyed every other row naming them, so a client answered `204` could not name the bytes it may now need to erase. This is not in tension with [a `purged` frame carrying nothing](./events.md#purged-records-carry-nothing): a frame fans out to every subscriber and outlives the request, while this body goes only to the requester who authorized the purge — purge is owner-only — over the same channel that would have served `GET /records/:id` a moment earlier.

**That body MUST come from an atomic read-and-destroy, never a read followed by a separate destroy.** A server that fetches the record to build the response and only then calls a delete that destroys it opens a window between the two calls: a concurrent write with no `If-Match` to fence it — another session adding an association, say — can land in that window, get destroyed by the purge, and never appear in the response the requester relies on to know what it stranded. `Stack.delete()` (`ScopedStack.delete()` under authorization) is the primitive that closes it: it reads and destroys the record as one operation and returns what it destroyed, so the record is guaranteed current as of the moment of destruction, whatever landed beforehand. A server built on `ScopedStack` MUST answer this endpoint with the `record` `delete()` returns rather than reading the record first; one mapping onto `Stack` directly has the same obligation. See [Attachments § A purge strands the bytes it referenced](./attachments.md#a-purge-strands-the-bytes-it-referenced).

This is what lets a client report a mutation's outcome without a second read, and it is load-bearing for [change events](./events.md): the emitter reads the version, timestamp and acting identity of a change off what was persisted rather than inferring them (or, for the writes that never bump, off the request's own acting identity, since nothing was persisted to read it back from — see [Events § Attribution](./events.md#attribution)), so a frame cannot disagree with storage. A server answering an empty body to any of the above leaves a client unable to say what it just wrote.

**A soft-deleted Record is served as a tombstone** — the projection [Versioning § The tombstone is literal](./versioning.md#the-tombstone-is-literal) defines, applied to `GET /records/:id?includeDeleted=true`, to every Record in a `?includeDeleted=true` listing, to the body a soft `DELETE` answers with, and to change-feed frames. A requester who fails the read check gets the usual `404`. The owner acting alone is the one requester served the Record whole instead, `deletedAt` set, as [the tombstone's own rule](./versioning.md#the-tombstone-is-literal) states.

**`GET /records/:id` hides a tombstone unless called with `?includeDeleted=true`**, as `GET /records` does: without the parameter a soft-deleted Record answers `404`, the status that already means "missing or unreadable". With it, a requester who passed the read check gets `200` and the tombstone, which confirms nothing a live read would have withheld. A non-boolean value is `400`. `APIAdapter.getRecord()` always sends it, because `Stack` decides whether to hide a tombstone and has to be able to find one.

**Mutating a soft-deleted Record is `409`.** `PATCH .../content`, the `PUT`s on `.../parent` and `.../unlisted`, the association and permission endpoints' `POST` and `PUT`, and `POST .../restore/:version` answer `409 conflict` — undelete it first. `POST .../undelete` and `POST .../migrate` are the exemptions. A server MUST apply this **after** its authorization check, so a requester who cannot read the Record still receives `404`: a `409` reachable by a stranger would confirm that a guessed ID names something, which is exactly what the [404-over-403 rule](./disclosure.md) exists to prevent.

**`GET /records` query params:**

```
?typeId=
?baseId=             (repeatable; the whole type family)
?parentId=           (use "null" for root records)
?appId=
?createdBySubject=   (repeatable; the record's author)
?createdByPrincipal= (repeatable; the principal behind the create)
?createdBefore=
?createdAfter=
?updatedBefore=
?updatedAfter=
?tag=                (repeatable: ?tag=starred&tag=important)
?attachmentLabel=    (with ?attachmentFileId, matches one attachment association; either valid alone)
?attachmentFileId=
?referencesFileId=   (an attachment association or a top-level file-ref field)
?relatedTo=          (a Record id — the `record` target)
?relatedToStack=     (only alongside ?relatedTo; that Record's stack URL)
?relatedToEntity=    (a DID — the `entity` target)
?relatedToNs=        (a namespace — the `external` target)
?relatedToId=        (only alongside ?relatedToNs; omit to match the whole namespace)
?relatedToLabel=     (narrows any of the above to one label; valid alone)
?search=
?sort=createdAt|updatedAt|version
?sortContent=        (a top-level content field; never alongside ?sort=)
?direction=asc|desc
?limit=
?cursor=
?includeDeleted=
?includeUnlisted=    (owner-only — see Unlisted)
```

**The relationship filter's target kind is implied by which parameters appear**, and the three sets are mutually exclusive: a request mixing `relatedTo`, `relatedToEntity` or `relatedToNs` is rejected with `400`, since there is no correct way to guess which the caller meant. At least one of these parameters is always present when the filter is used — [`relatedTo` names a label, a target, or both](./data-model.md#filter), never neither — so the filter cannot encode to an empty query string and silently widen the query. Omitting `relatedToStack` means the target has no `stackUrl`; the server MUST NOT treat it as a wildcard matching targets that carry one. `relatedToStack` MUST be omitted rather than sent empty — this stack is named one way — and a server MUST reject an empty one with `400` rather than reading it as either a local target or a wildcard. The same holds for `relatedToId`: omit it to match a whole namespace.

**The attachment filter travels as `attachmentLabel` and `attachmentFileId`**, and both together name a single association, as [`filter.attachment`](./data-model.md#filter) does. `attachmentFileId` matches associations only; a server MUST NOT also count a `file-ref` content field, which is what `referencesFileId` asks. An empty value is sent and matched as the empty string, never read as absent.

**`filter.contentPresent` travels in the `POST /records/query` body only**, like `filter.content` itself — there is no `GET /records` spelling, since a server exposing that endpoint alone declares `filter.content: "none"` and offers neither. A server declaring `filter.contentPresent: false` MUST refuse the filter with `400` rather than answer without it.

**`filter.contentByType` and `sort.contentFieldByType` travel in the `POST /records/query` body only**, for the reason `filter.contentPresent` does. A server declaring `false` for either MUST refuse it with `400`. An empty map, an arm carrying anything but `content` and `contentPresent`, a `contentByType` beside a top-level `content` or `contentPresent`, and a sort key that is neither `{ "field": string }` nor `{ "value": string | number | null }` are `400` as well. See [Data model § Content by type](./data-model.md#content-by-type).

**A sort names a native column or a content field, and the parameter it arrives in says which** — the same shape the relationship filter uses above, and the only way to keep a content field named `version` distinct from the native column on a raw query string. A request carrying both `sort` and `sortContent` MUST be rejected with `400` rather than resolved in one direction, and so MUST a `direction` carrying neither, rather than dropped; in a `POST /records/query` body the same two spellings are `sort.field` and `sort.contentField`, and `sort.contentFieldByType` is a third that no request may combine with either. A server declaring `sort.contentField: false` refuses `sortContent` with `400`. What the ordering itself must be — absent values last, numbers before text, and the [folded text key](./data-model.md#text-ordering) a server MUST reproduce — is in [Data model § Sorting by a content field](./data-model.md#sorting-by-a-content-field).

**`?sort=` or `?sortContent=` without `?direction=` is ascending, a request with no sort is `createdAt`, newest first, and one without `?limit=` reads a page of 50, capped at 1000.** In a `POST /records/query` body, an absent `sort.direction` or `limit` means the same. A server built on `Stack.query()` inherits all of these; see [Data model § Sorting and pagination](./data-model.md#sorting-and-pagination). `APIAdapter` always sends the sort, its direction and the limit, since `Stack` resolves them before any adapter sees the query, so these defaults serve foreign clients.

`GET /records` covers all native field queries and is usable from a browser or simple HTTP client without a JSON body. `POST /records/query` is a superset — it accepts the full `StackQuery` object as a JSON body and additionally supports `content` field filtering. A server that declares `filter.content: "none"` in discovery does not support the POST query endpoint.

`@haverstack/core/wire` exports a conforming implementation of both — `parseQueryParams()` for the params above and `parseQueryBody()` for the JSON body — the same way [Authentication](#authentication) points at the handshake helpers. The table stays normative for a server written in another language; a server built on core inherits the grammar rather than transcribing it.

**`presentAt` has no wire encoding at all, and a server MUST reject a request carrying it with `400` rather than ignoring it.** It applies registered migrations, which are [app code rather than server code](#migration-commit), so no server can honor it; a server that dropped it would return records as stored to a caller who asked for them migrated — the silent degradation [capability-gated filters](./data-model.md#capability-gated-filters) are already refused for, a result presented as the requested query but staler than what was asked. Every `filter` key, `baseId` included, is a [condition on the stored Record](./data-model.md#filter) and travels.

A client MUST refuse it before choosing an encoding, rather than relying on that `400`. Only the JSON body carries it far enough to be rejected; the params table above has nowhere to put it, so a client that left the check to the server would answer the same query with an error or unmigrated records depending on which endpoint the server's `filter.content` reach selected. `@haverstack/core/wire` exports `assertQueryTravels()` for this, the build-side half of the parsers' refusal, for a client that builds requests outside `Stack`. `APIAdapter` never receives it: `Stack` applies `presentAt` itself before any adapter sees the query. It reads an explicitly `undefined` `presentAt` as absent, where the parsers judge by key presence — a `StackQuery` is spread and destructured rather than written key by key.

**The `filter.content` rung gates a filter shape, not an endpoint.** A server supporting `POST /records/query` may still decline multi-segment content keys, so declaring `"field"` says the endpoint exists and single-segment keys work, and nothing about paths — only `"path"` says that. A server that declares `"field"` and receives a multi-segment key answers **400** (`bad_request`) rather than matching what it can. A discovery response omitting the field, or naming a rung the client does not recognize, [reads as `"none"`](./adapters.md#adapter-capabilities), and such a filter is refused locally, without sending a request, exactly as the other gated filters are.

**Filters gated by a capability fail loudly, not silently.** A `content` filter has no representation in `GET /records`' query params, and `search` behaves however the server does with an unsupported param — so `Stack` checks every query against the capabilities `APIAdapter` read from discovery and refuses one the server hasn't declared with the `StackBadRequestError` naming the capability that any adapter's would get, before `APIAdapter` sends anything. The alternative — degrading to an unfiltered or partially filtered result presented as the requested query — is worse than an error for anything that trusts the filter (dedup checks, existence checks, selection-sensitive logic).

### Content

`PATCH /records/:id/content` merges a content patch into the record's content, one level deep, and bumps `version`. See [Data model § Mutations](./data-model.md#mutations) for the semantics.

```
PATCH /records/abc123/content
If-Match: "5"
Content-Type: application/json

{ "title": "Q3 plan", "draft": null }
```

**The body is the bare patch**: every key is a content key, an omitted field keeps its value, and `null` removes one. It is sent as `application/json`, never `application/merge-patch+json` — the merge is one level deep, and RFC 7396 recurses. A body that is not an object is **400**; a key the record's type does not declare is **422**, the [same split](#the-taxonomy-root) every other write endpoint makes, since there is no envelope key left to be unrecognized. A key named like a native field — `parentId`, `typeId` — is a content field of that name, never the native one — see [Data model § Undeclared content fields](./data-model.md#undeclared-content-fields). JSON has no third state between a field kept and a field removed, which is why a library caller supplying `undefined` for a content field gets `StackValidationError` (422) rather than either behavior — see [Data model § Undefined values in a patch](./data-model.md#undefined-values-in-a-patch). A patch the content already satisfies answers **200** with the record unchanged, having written nothing — the [no-op rule](./data-model.md#mutations), not an error.

### Optimistic concurrency

**Every write endpoint reads `If-Match`, and always checks it**: `PATCH .../content`, the `PUT`s on `.../parent`, `.../unlisted`, `.../associations` and `.../permissions`, the `POST`s on `.../associations` and `.../permissions`, `DELETE`, `POST .../undelete`, `POST .../restore/:version` and `POST .../migrate`. When present, the server applies the write only if the record's current version equals the header's value; otherwise it returns **412** with a `version_conflict` wire error and changes nothing. That holds on the endpoints that never bump `version` too: a precondition is a claim about the record as last read, not about what the write moves, which is what lets [a publish](./data-model.md#publishing-is-several-writes) widen access only over the content it reviewed. Omit the header to keep unconditional last-writer-wins behavior. See [Versioning & deletion](./versioning.md#optimistic-concurrency-ifversion) for the corresponding `ifVersion` API.

**A malformed `If-Match` is `400`, never a fallthrough to unconditional**, on every endpoint above. The value is a version number, optionally quoted; anything else — a non-numeric entity tag, a weak comparator (`W/"5"`), `*` — is rejected. Reading one as an absent header would turn the fence into exactly the last-writer-wins mutation the caller sent it to prevent, and it would do so silently, which is worse than the `412` a correct-but-stale header earns. `parseIfMatch()` in `@haverstack/core/wire` applies this.

**Each endpoint passes exactly one authorization gate** — see [Access control § Per-verb gates](./access-control.md#per-verb-gates). A server built on `ScopedStack` inherits them; one mapping bodies onto `Stack` directly has to reproduce them per endpoint.

### Creating a record

`POST /records` accepts a full record body, including an optional client-supplied `id` — see [Record IDs](./data-model.md#record-ids) for the validation and duplicate-conflict rules the server applies.

**`createdBy`, `updatedBy` and `version` are assigned by the server from the authenticated session, and MUST be ignored if a request body carries them.** The two [Actors](./data-model.md#actor) answer "who did this", so a server that echoes back what it was handed makes them self-reported — and `principalId` exists precisely to be the half that isn't (see [Identity § Attribution and what can be trusted](./identity.md#attribution-and-what-can-be-trusted)): a client naming its own could dress any write up as a verified app action, defeating the `_app` cross-check that reads it. `ScopedStack` overrides all of them regardless of what a caller passes, so a server built on it inherits this; one that maps a request body onto `Stack` directly has to drop them itself. `appId` is the deliberate exception — self-reported by design, and never a permission input.

**`createdAt`/`updatedAt` are server-assigned too, with one exception — and that exception is _not_ inherited.** An **owner-authenticated** request (the stack owner acting alone, undelegated — the same tier that already gates purge, `commitMigration()`, and `includeUnlisted`) may include them, to backdate an imported record's clock fields instead of stamping the import moment; see [Data model § Backdating on import](./data-model.md#backdating-on-import). For every other requester **the server MUST drop both fields from the body before it creates the record.** Dropping is judged by value, not by key: `ScopedStack.create()` reads an absent field and an `undefined` one alike, so deleting the keys and setting them to `undefined` are both drops.

The difference from the fields above matters. Those are _overridden_ by `ScopedStack` whatever a caller passes; these are **refused** — `ScopedStack.create()` throws `StackPermissionError` rather than ignoring them. And a client always sends both (a record body is a whole record; `adapter-api` serializes it with `JSON.stringify`, Dates included), so a server that forwards a non-owner body unfiltered turns every ordinary grantee create into a refusal. Dropping is therefore the server's job, done by reading the body against the view that will create it. Forwarding anyway fails safe — `ScopedStack` refuses rather than accepting a forged date — but it fails. A server that maps a request body onto `Stack` directly has neither the refusal nor the override, so it has to reproduce the owner check _and_ the drop.

`@haverstack/core/wire` exports a conforming implementation of the whole body — `createOptionsFromWireRecord(body, scoped)`, returning the arguments `ScopedStack.create()` takes, with `createdBy` absent from the return type rather than merely unread. It takes the `ScopedStack` the server will create through, so whether to drop is decided by the same view that would refuse, and a server built on core makes no ownership determination of its own (see [Access control § Serving requests](./access-control.md#serving-requests)). The rules above stay normative for a server written in another language.

**Which error a malformed body earns follows one question: does the failure name a field of the record being written?** No `typeId` or no `content` is not a create request at all, so it is **400** like any other unparseable request. A field the record cannot take — an unparseable `createdAt`, a non-string `id`, a `permissions` that is not an array — is **422**, which carries the field path that distinction exists to report; this is the split `Stack.create()` already applies when an `id` disagrees with `createdAt`. A present field is never dropped instead: a dropped `id` mints a different record than the one the client asked for, and a dropped `unlistedAt` publishes one the client meant to withhold. `null` is refused on the same grounds rather than read as absent — this protocol spends that spelling on "remove this field" in a content patch.

For `typeId: "_attachment@1"`, a non-owner requester gets `403` regardless of grants — see [Attachments](./attachments.md#creating-_attachment1-records-directly) for the refusal, its carve-out, and `POST /attachments` as the non-owner-safe combined path.

### Migration commit

`POST /records/:id/migrate` is the only way a record's `typeId` changes after creation. Body: `{ "toTypeId": "...", "content": {...} }` — the full post-migration content, computed client-side by the type's owning app (migrations are app code, not server code) and validated by the server against `toTypeId`'s schema before writing. This is what an app uses to commit a pending migration alongside new content (a content patch carries no `typeId`), and what `stack.migrateAll()` uses for each record in a batch pass. `Stack.commitMigration()`/`ScopedStack.commitMigration()` is the client-side entry point that backs this endpoint for a single record — see [Type migrations](./data-model.md#type-migrations). A server built on `ScopedStack` serves this endpoint to the **stack owner**, and to an installed app migrating records of the families its install claims to a version the owner approved (see [App installs § Migrating an installed app's types](./apps.md#migrating-an-installed-apps-types)), and answers `403` otherwise: migration is owner-driven, and no grant alone confers it (see [Access control](./access-control.md#type-level-grants)). Like every other endpoint that bumps a record's version, it accepts `If-Match` — a migration commit replaces content wholesale, so it is precisely the write a caller most needs to be able to fence. `stack.migrateAll()` sends none, since a batch pass doesn't know each record's version going in; a single `commitMigration()` passes whatever `ifVersion` its caller supplied.

### Response envelope

Both query endpoints return:

```json
{
  "records": [...],
  "cursor": "opaque-string-or-null"
}
```

**The envelope carries no count of the whole match**, and a server MUST NOT send one. Every request a server serves has passed a permission boundary, so there is no response on which the number would be safe — see [Data model § Sorting and pagination](./data-model.md#sorting-and-pagination).

**An empty `records` array with a non-null `cursor` is a valid response, and does not mean the result set is exhausted.** `cursor: null` is the only end-of-results signal; a client that stops paging on an empty page silently truncates its own results. See [Data model § Sorting and pagination](./data-model.md#sorting-and-pagination) for why the case is reachable rather than theoretical.

### Bounding query cost

**A server SHOULD bound how long a query may run, and MAY answer one that exceeds the bound with `503` (code `timeout`).** The obligation is the server's alone: nothing in the query grammar makes a search cheap, and nothing in core can interrupt one.

The record adapters sanitize a `search` string's _complexity_ — wildcards stripped, `NEAR` neutralized, parenthesis nesting capped — but not its _cost_. A syntactically modest query over a large index can still be expensive, and a SQLite-backed adapter runs synchronously in-process — `node:sqlite` blocks the calling thread. There is no timeout to set from inside the call, because there is no other thread left to fire it. On a personal Stack this bounds nothing worse than the requester's own session; on a server, one expensive search stalls every other request sharing that thread.

The mitigation therefore lives where the engine is driven, not in the sanitizers: run record-adapter queries off the request thread (a worker per connection, or a worker pool), so a slow query can be interrupted — `sqlite3_interrupt`, or terminating the worker — and apply the per-request deadline at that boundary. A server that does none of this is conforming but will serve exactly as well as its slowest query.

A [`filter.contentByType`](./data-model.md#content-by-type) of _n_ arms costs what _n_ content queries would, and is bounded the same way: by this deadline, not by a count of arms.

`timeout` is a distinct code because a client acts on it differently from every other failure in the table: nothing was applied, and the same request may well succeed if narrowed or retried. Reusing `bad_request` would say the opposite. See [Data model § Capability-gated filters](./data-model.md#capability-gated-filters).

### Request size limits

**A server MUST set a request-body size limit and answer an oversized body with `413` (code `payload_too_large`).** `limits.attachmentBytes` bounds attachment bytes only; a record body or a content patch has no ceiling anywhere in core, and nothing upstream of an adapter's `JSON.parse` imposes one — so an unbounded body is parsed, stored, and full-text indexed on the server's time and memory. This is ordinary request-size-limit territory, stated here because the rest of the spec bounds its resources explicitly (validation depth, cursor-walk caps, GC grace) and a server implementer reading it could reasonably conclude this one was covered too.

The limit applies to the whole request body, so the check belongs upstream of parsing — a body rejected only after `JSON.parse` has already cost what the limit exists to prevent.

**A server SHOULD declare the limit as `limits.contentBytes` in [discovery](#discovery)**, the content-side counterpart to `limits.attachmentBytes`. `Stack.create()` and `Stack.patchContent()` pre-check against it — the create body and the patch respectively, since the patch is what travels — and throw `StackPayloadTooLargeError` before sending. A patch is measured as sent rather than as merged, which is what keeps a one-field edit to a large record from being charged for the whole record. As with attachments, the client-side check is a courtesy that saves a round trip and yields a typed error; the server's own limit remains authoritative, and a server that declares `null` (or omits the field) is simply saying clients can't pre-check, not that nothing is enforced.

### Content key rules

Three content-key rules are `Stack` invariants that a server built on core inherits through ordinary record validation, and that a server mapping request bodies onto storage directly has to apply itself. A content field the record's type does not declare is refused at every depth, unless it sits inside an `object` or `array` the schema declares `open: true`; `__proto__`, `constructor` and `prototype` are refused as top-level content keys; a content field name containing `.`, `[`, `]`, `$`, `"`, `*`, or `#` is refused at every depth. All three answer **422** (code `validation`) on `POST /records` and in a `PATCH /records/:id/content` body, and the first and third on `POST /records/:id/migrate` as well — a field name that collides with content-path syntax would make a filter key ambiguous, so it is refused where it is written rather than where it is read. See [Data model § Undeclared content fields](./data-model.md#undeclared-content-fields), [§ Reserved content keys](./data-model.md#reserved-content-keys) and [§ Content field names](./data-model.md#content-field-names).

## Permissions

```
GET  /records/:id/permissions         — get current permissions
POST /records/:id/permissions         — apply a list of permission changes
PUT  /records/:id/permissions         — replace the permission set; [] is private
```

`GET` uses the envelope `{ "permissions": [...] }` as its response body. The `POST` takes `{ "changes": [...] }`, a list of `AssociationEdit` — `{ "op": "add" | "remove", "association": <permission element> }` — and applies it as one write, so granting `read` and `write` together never passes through a state holding only the `write`. It answers `200` with the updated Record. It mirrors the association endpoint in shape and carries the reshare gate rather than the write bit, so a write-holder who is neither owner nor creator gets `403`. `repoint` is something the journal records, never something a caller sends, so it is `400` here as on the association endpoint.

**`PUT` takes `{ "permissions": [...] }` and replaces the whole set** — `[]` makes the record private — under the same reshare gate. The `POST` edits it, which is what survives two admins sharing one record at once.

**A data element (`tag`, `attachment`, `relationship`) sent to a permissions endpoint, or a permission element sent to an association endpoint, is `400` (code `bad_request`).** Permissions and associations are separate aspects; the refusal says the caller named the wrong surface rather than sent a malformed value. See [Access control § Permissions and associations are separate aspects](./access-control.md#permissions-and-associations-are-separate-aspects).

A body producing a set where some grantee holds `write` with no `read` beside it is refused with `422` (code `validation`), on both endpoints and on `POST /records`: the write bit reaches content and history through the mutate surface, so it withholds nothing without read. The invariant is cross-element and read off the set the write would produce, so revoking a `read` while its `write` stands earns the same `422`. See [Access control § Write implies read](./access-control.md#write-implies-read).

## Unlisted

**Withholding is written through `PUT /records/:id/unlisted`**, with the body `{ "unlisted": true | false }`, under the reshare gate. The record it answers with carries `unlistedAt` when the value was `true` and omits it when `false`. Orthogonal to the permission set: this one decides whether the record is enumerable, never who may read it. See [Unlisted records](./unlisted.md).

**`GET /records` and `POST /records/query` accept `includeUnlisted`** (a query parameter on the former, a `filter` key on the latter), excluded by default like `includeDeleted`. **A server built on `ScopedStack` MUST refuse it with `403` for any requester but the owner acting alone** — enumeration standing rests on nothing but ownership, so no grant or delegation carries it (see [Unlisted records § `includeUnlisted` is owner-only](./unlisted.md#includeunlisted-is-owner-only)). `GET /changes` accepts the same parameter, refused on the same terms, for the change feed's own default exclusion — see [Change feed](./change-feed.md).

**The one unsafe path is a server mapping a request body straight onto an unscoped `Stack`.** Unscoped `Stack` honors `includeUnlisted` unconditionally, the same as `includeDeleted` — it is fully trusted by definition — so a server that forwards a request's filter verbatim onto one must strip `includeUnlisted` itself before dispatching, exactly as it already must for `createdBy` on a create body (see [Records](#records)). Routing the request through `ScopedStack` instead makes this the library's problem rather than the server's, which is the shape every example in this document assumes.

## Parent

**A move is written through `PUT /records/:id/parent`**, with the body `{ "parentId": "def456" | null }` — a container, or `null` for the root; the record it answers with carries `parentId` in the first case and omits it in the second. A `parentId` key in a content patch is a content field of that name, never this one — refused with **422** unless the record's type declares one.

Orthogonal to the permission set in exactly the way listing is: it decides which listings enumerate the record, never who may read it. A server built on `ScopedStack` serves it to any requester holding write on the record **and** read on the destination, and answers `403` otherwise.

A move that would make the record its own ancestor answers **409** (code `conflict`), as does one naming a container that does not exist. A malformed `parentId` — one that is not a well-formed record id, the empty string included — answers **400** (code `bad_request`). A chain too deep to walk is **not** refused: the check stops and the move proceeds. `POST /records/:id/restore/:version` names no container at all, so neither check reaches it. See [Data model § Reparenting](./data-model.md#reparenting).

## Versions

**The server snapshots prior state automatically on every mutating endpoint that bumps `version`** — there is no client-initiated endpoint to write a version directly. The list is exhaustive on purpose: `PATCH /records/:id/content`, `DELETE` (soft), `POST .../undelete`, `POST .../migrate`, and `POST .../restore/:version` itself (restore always creates a new version). The parent, unlisted, association and permission endpoints are the deliberate exception: each is a [no-bump write](./versioning.md#version-history), so none snapshots either. `APIAdapter` has no [`importRecord()`](./portability.md#writing-history) — the server is the only snapshot writer for this adapter — so a server that implements anything less than every endpoint above silently loses rollback history for that endpoint's mutations.

```
GET  /records/:id/versions            — list all versions (newest first)
GET  /records/:id/versions?beforeVersion=4&limit=50
                                      — at most 50 versions older than 4, exclusive
GET  /records/:id/versions/:version   — get a specific version
POST /records/:id/restore/:version    — restore a version (creates new version, no rewrite)
```

Both `GET` endpoints require the requester to hold the same mutate-surface authorization as a write to the record (write access, or owner/creator, or a Group's admin) — **not** plain read access; a read-only requester gets `403`. Every requester who passes that gate gets the same body. See [Versioning & deletion](./versioning.md#history-access) for the rationale.

**The list answers an envelope, `{ "versions": [...], "cursor": ... }`, newest first ([Data model § List order](./data-model.md#list-order)).** `limit` bounds the page and `beforeVersion` is exclusive. `cursor` is the only end-of-history signal: a server MAY answer a page shorter than the `limit` asked for, so a short page must not be read as an exhausted history. It carries the `version` to send back as `beforeVersion`, and is `null` once nothing follows. `APIAdapter.getVersions()` follows it to the end when no `limit` is given, so the library contract that omitting `limit` reads every version survives whatever page size a server picks. Neither param has a default, and `@haverstack/core/wire` exports `parseVersionsParams()` to decode them.

**A snapshot body carries no `associations`, `permissions`, `parentId` or `unlistedAt`** — no version has ever captured any of the four (see [Versioning § Version history](./versioning.md#version-history)). `WireVersion` has no such field, so a server that emits one is writing a key every client drops.

The second durable tier a mutation writes is [the change journal](./journal.md), served by [the endpoint below](#journal) — the record of what each change moved, which is where an association's prior state is recovered from, since no snapshot holds one.

`POST .../restore/:version` accepts the same optional `If-Match` precondition described under [Optimistic concurrency](#optimistic-concurrency). It settles `content` and `typeId` alone, so it never moves the record and never lists or unlists it: neither the **403** nor the **409** a `PUT .../parent` can earn has a site here. A snapshot naming a `file-ref` the requester cannot currently reach still answers **403**, which is the only reference a restore can re-convey. See [Versioning § Restore semantics](./versioning.md#restore-semantics).

**The [change feed](./change-feed.md) reports on a wider list than snapshotting does**: every endpoint above, plus create, purge and every [no-bump write](./versioning.md#version-history) — none of which snapshots. A server that skips an endpoint there loses reactivity for that verb exactly as silently as a version-bumping endpoint's omission loses rollback history here.

## Journal

The wire encoding of [the change journal](./journal.md) — the second durable tier a mutation writes, and the only place an association's prior state survives. The entry shape, the ordering rule, the permission gate and the erasure rule are that document's; what follows is what this endpoint adds.

```
GET /records/:id/journal             — the log, oldest first
GET /records/:id/journal?afterSeq=4  — entries after seq 4, exclusive
GET /records/:id/journal?limit=50    — at most 50 entries
```

```json
{
  "entries": [
    {
      "seq": 2,
      "at": "2026-08-13T12:00:00.000Z",
      "kind": "changed",
      "ops": ["associate"],
      "version": 1,
      "typeId": "com.example/note@1",
      "actor": { "subjectId": "did:key:z6Mk..." },
      "associations": [
        {
          "op": "repoint",
          "association": {
            "kind": "attachment",
            "label": "avatar",
            "fileId": "abc123",
            "attachmentRecordId": "1hk153x00002"
          },
          "previous": {
            "kind": "attachment",
            "label": "avatar",
            "fileId": "abc123",
            "attachmentRecordId": "1hk153x00001"
          }
        }
      ]
    }
  ],
  "cursor": null
}
```

**This endpoint is not optional**, and a server answering `404` for a record it holds leaves `APIAdapter` unable to honor a method `StackClient` requires. Because an empty log means _nothing changed_ unconditionally ([Journal § Reading it](./journal.md#reading-it)), a record the server does not have is the one `404` this endpoint gives — and it is required, since an empty log for a nonexistent or purged record would be the one answer a server must not give.

**`associations` is the field a client can get nowhere else.** Each element is a tagged edit — `add`, `repoint` or `remove` — and a `repoint` carries `previous` beside the thing that displaced it, so an inverse is read off one element rather than joined across two lists. It carries what an `add` overwrote in place and what a `remove` took away, annotation included, and has no counterpart on [the change feed](./change-feed.md#frames), which reports only what is current across two flat lists, nor on a snapshot, since an association change bumps no `version`. A server that flattens it to the feed's shape serves a log that cannot answer the question the tier exists for.

**`seq` here is the entry's, not the feed's** — a dense integer from 1 per record, never [the feed's opaque whole-stack `cursor`](./change-feed.md#frames), and no value crosses between them. See [Journal § Ordering](./journal.md#ordering).

**`cursor` is the only end-of-log signal**, exactly as it is on [a query](#response-envelope). A server MAY answer a page shorter than the `limit` asked for — this is the one read with no ceiling when `limit` is omitted, so it needs that freedom — which is why a short page must not be read as an exhausted log. `cursor` carries the `seq` to send back as `afterSeq`, and is `null` once nothing follows. `APIAdapter.getJournal()` follows it to the end, so the library contract that omitting `limit` reads the whole log survives whatever page size a server picks.

**`previousParentId` is the one field on any response where `null` is a value rather than an input spelling.** Absent means the entry is not a reparent; present and `null` means the record moved out of the root. Every other nullable field collapses both to absent — a record body spells the root that way — and doing so here would lose which of the two happened. Nothing else keeps a move's origin at all: [no snapshot captures containment](./versioning.md#version-history), so this entry is where an undo reads it from. `parentId`, which says where the record landed, follows the ordinary rule and is absent for the root.

**Gated on the mutate surface, exactly as [the version endpoints are](#versions).** A requester holding write, or the owner, or the creator, passes; a plain reader gets `403`.

**Authority elements are omitted for a requester who may not reshare the record.** An entry's `ops` still carries `reshare`, so the response names that the ACL moved; the `associations` elements carrying a `permission` or `anyone` are dropped, and the field with them when nothing else is in it. Entries are never dropped, so `seq` stays dense and a mixed entry still reports its content half. See [Journal § Reading it](./journal.md#reading-it) — this is the one projection a history response makes, and a server that skips it hands the stack's sharing graph to every write-holder.

**A purge destroys the journal**, so this endpoint answers `404` for a purged record like every other read of it. The [`404`-over-`403` rule](./disclosure.md) applies here as everywhere: a requester who cannot read the record gets `404`, never the `403` above.

`@haverstack/core/wire` exports `parseJournalParams()`, so a server decodes `afterSeq` and `limit` with the same grammar `APIAdapter` builds them with. Neither has a default: omitting `limit` reads the whole log by contract, so supplying a page size on the server's behalf would truncate exactly the caller that omitted it — a server bounds a page with `cursor` instead, which says so.

## Associations

Associations are always in the context of a Record:

```
GET    /records/:id/associations               — all associations
GET    /records/:id/associations?kind=tag
GET    /records/:id/associations?kind=attachment
GET    /records/:id/associations?kind=relationship
GET    /records/:id/associations?label=avatar  — filter by label across all kinds
POST   /records/:id/associations               — apply a list of association changes
PUT    /records/:id/associations               — replace the association set
```

The `POST` takes `{ "changes": [...] }`, a list of `AssociationEdit`: `{ "op": "add" | "remove", "association": <element> }`. The list is applied as one write, so swapping one association for another is a single request with no intermediate state and one [journal entry](./journal.md#the-entry). `repoint` is something the journal records, never something a caller sends, so it is `400` like any other unknown `op`; an `add` naming an attachment the record already holds re-points it in place. There is no `/delete` sub-path: removes ride in the same body, which also spares the `DELETE`-with-a-body spelling, whose request bodies have no defined semantics (RFC 9110 §9.3.5) behind arbitrary proxies and gateways.

Both endpoints read `If-Match` as every write does — see [Optimistic concurrency](#optimistic-concurrency) — and answer `200` with the updated Record, per the rule under [Records](#records). That record carries whatever `version`/`updatedAt` it already had, and produces no new entry in `GET .../versions`.

**The `POST` edits the set; `PUT` with `{ "associations": [...] }` replaces it.** Adding one tag through `POST .../associations` leaves every other association alone and succeeds even if another writer added one in the meantime, which is why the edit spelling exists beside the replacement. Use `PUT` to state a record's whole association set, and `POST` to add or remove some. Both carry the write gate — on a `_group`, the admin gate. See [Data model § Mutations](./data-model.md#mutations).

`GET .../associations` response shape is consistent regardless of kind:

```json
{
  "associations": [
    { "kind": "tag", "label": "starred" },
    { "kind": "attachment", "label": "avatar", "fileId": "abc123" },
    {
      "kind": "attachment",
      "label": "embed",
      "fileId": "abc123",
      "attachmentRecordId": "1hk153x00001"
    },
    {
      "kind": "relationship",
      "label": "reply-to",
      "target": { "kind": "record", "recordId": "xyz789" }
    },
    {
      "kind": "relationship",
      "label": "author",
      "target": { "kind": "entity", "entityId": "did:key:z6Mk..." }
    },
    {
      "kind": "relationship",
      "label": "syndicated-to",
      "target": {
        "kind": "external",
        "ns": "atproto",
        "id": "at://did:plc:abc/app.bsky.feed.post/3k4"
      }
    }
  ]
}
```

## Types

```
GET  /types        — list all types known to this stack
GET  /types/:id    — get one type definition (id is URL-encoded)
POST /types        — register a type, or evolve an existing one in place
```

**`POST /types` is served to the stack owner acting alone** and answers `403` otherwise, delegation included — the rule [`POST /records/:id/migrate`](#migration-commit) applies to everyone but an installed app. An app that needs its types defined ships them in its [manifest](./apps.md) for the owner to install. A Type is stack-wide: every app reading the family validates against it, and no grant confers defining one (see [Access control § Type-level grants](./access-control.md#type-level-grants)). A server built on `ScopedStack` gets the `403` from `ScopedStack.defineType()` (see [Access control § Serving requests](./access-control.md#serving-requests)). `GET /types` and `GET /types/:id` are open to every requester, anonymous included, since a client needs a schema to validate and render the records it can reach — an `anyone` Record among them. `ScopedStack.getType()` and `listTypes()` ask nothing, so a server built on it checks nothing here either.

**The body is a whole Type**, as `GET /types/:id` returns one. `id`, `name` and `schema` are read, as is `migratesFrom` when present; `baseId`, `version`, `schemaHash` and `createdAt` are accepted and ignored, since `defineType()` derives or stamps each of them. Any other key is refused (see [Unrecognized input](#unrecognized-input)).

`POST /types` on an `id` that already has a stored Type runs the same [schema drift check](./data-model.md#schema-drift-detection) as `Stack.defineType()` — the server-side storage layer never blindly overwrites a Type definition; legality is decided once, in the same invariant layer both the local and wire paths share.

**A `migratesFrom` that is not an earlier version of the same family answers 400**, as `Stack.defineType()` refuses it with `StackBadRequestError`: lineage stays inside a family, and a migration into another family needs none. See [Data model § Type migrations](./data-model.md#type-migrations).

**A malformed schema answers 422** (code `validation`) rather than failing inside the server: a body here is parsed JSON, so a definition that is not an object, one naming no `kind` or an unrecognized one, a non-boolean `required`/`open`, and a container declaring neither its interior nor `open` — or both — are each reported against the field they sit on. See [Data model § Types](./data-model.md#types).

**A schema is held to the same field-name rules records are**, answering **422** (code `validation`): a declared name containing `.`, `[`, `]`, `$`, `"`, `*`, or `#` is refused at every depth, and `__proto__`, `constructor` or `prototype` is refused as a top-level declared name. A schema arriving here is parsed from JSON, which is the one route by which a `__proto__` key becomes an ordinary declared field rather than reaching the prototype setter. Both rules refuse a declaration no record could ever satisfy — see [Data model § Content field names](./data-model.md#content-field-names) and [§ Reserved content keys](./data-model.md#reserved-content-keys).

## Attachments

```
POST   /attachments           — store raw file bytes and create the _attachment@1 record, returns the record
GET    /attachments/:fileId   — download a file
DELETE /attachments/:fileId   — delete a file
```

Attachments are uploaded first, then referenced in an Association when creating or updating a Record. This keeps all other Record endpoints JSON-only — `POST /attachments` is the one endpoint that also accepts a binary body.

File IDs are SHA-256 hashes of the content. Uploading identical bytes twice returns the same `fileId` without writing a second copy.

### Upload

Send the raw binary as the request body, with `Content-Type` set to the MIME type and, optionally, `Content-Disposition` carrying a filename. The server stores the bytes and creates the `_attachment@1` record in the same request — implemented as `scopedStack.putAttachment(bytes, { mimeType, filename, appId })`. `Content-Type` defaults to `application/octet-stream` if omitted.

An optional `?appId=` query param carries the writing app's reverse-DNS identifier onto the created record, since a binary body has nowhere to put the field that `POST /records` takes inline. Self-reported like every other `appId`.

```
POST /attachments?appId=com.example.myapp
Authorization: Bearer <token>
Content-Type: image/png
Content-Disposition: attachment; filename="photo.png"; filename*=UTF-8''photo.png

<binary data>
```

Response: the created `_attachment@1` record (`200`), not just `{ fileId }` — same shape as `POST /records`.

This is not an efficiency shortcut — it's the security boundary itself. The record's `fileId` must be established from bytes the server actually received in _this_ request, with no seam where a caller-supplied string could stand in for them. That's why generic `POST /records` for `_attachment@1` is not available to non-owners at all (see [Attachments](./attachments.md#creating-_attachment1-records-directly)): a separate two-step "upload bytes, then claim a fileId in a record" is indistinguishable, server-side, from an attacker who never uploaded anything and only guessed the fileId.

`POST /attachments` requires the same authorization as creating an `_attachment@1` record: `401` for anonymous/missing tokens, `403` if the requester lacks a `create` grant on `_attachment@1`.

Returns `413 Request Entity Too Large` (code `payload_too_large`, reconstructed client-side as `StackPayloadTooLargeError`) if the payload exceeds the server's configured limit. The same limit is exposed ahead of time as `limits.attachmentBytes` in [discovery](#discovery); `putAttachment()` pre-checks it client-side and throws `StackPayloadTooLargeError` before sending, so apps normally see the failure without burning the upload — this endpoint's 413 is the authoritative backstop.

**SDK usage.** `Stack.putAttachment()`, when backed by `APIAdapter`, calls this endpoint directly — one request, carrying the real `mimeType`/`filename` — via the optional [`putAttachmentWithMetadata()`](./adapters.md#interface-split) capability. Local storage adapters don't implement that capability — bytes and records are different backends there, with no shared transaction — so `Stack.putAttachment()` falls back to its own `create()` call.

Either way the caller gets the created `_attachment@1` record back, the same thing this endpoint returns — the atomic path passes the server's response through, and the fallback path returns what its own `create()` produced. See [Attachments](./attachments.md#the-_attachment-record-type).

One consequence: there is no bytes-only upload anywhere on the wire — this endpoint always creates a record. Accordingly, **bytes-only upload has no public SDK surface either**: `putAttachment(data, { mimeType, filename? })` is the upload operation, everywhere, for everyone. `StackBlobAdapter.putBlob()` remains the required adapter-level primitive local storage needs (it's what `Stack.putAttachment()`'s fallback writes bytes through), but on `APIAdapter` it is **unsupported and throws** rather than mapping to this endpoint — implementing it anyway would silently create a record with a default `mimeType`, a bytes-only upload that isn't. `Stack.putAttachment()` never reaches it there (the atomic capability takes precedence), so the throw guards direct adapter-level callers only.

### Download

Two optional query parameters control the response metadata and, when both are supplied, allow the server to skip the `_attachment` metadata lookup entirely:

| Parameter      | Effect                                                                                                                               |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `?contentType` | Candidate `Content-Type` for the response.                                                                                           |
| `?filename`    | Sets the filename in `Content-Disposition`. Also a candidate source for `Content-Type` (below), used when `?contentType` is omitted. |

```
GET /attachments/<fileId>?contentType=image/png&filename=photo.png
```

**Candidate `Content-Type` resolution**, in order — the first source that yields a value wins:

1. `?contentType`, if given.
2. Extension inference from `?filename`, if given and the extension is recognized.
3. The **first-recorded** `mimeType` on an `_attachment` record for the file — the record with the earliest `createdAt`, ties broken by the lower record `id`. That total order is what makes the served type deterministic regardless of how many records exist for the `fileId` or which requester is asking; a conflicting `mimeType` is rejected when a write detects it, but under concurrency two conflicting first-writes can both land, and this rule still names one winner (see [Attachments](./attachments.md#the-_attachment-record-type)). The records it orders are the ones [`getAttachmentRecords()`](./attachments.md#finding-a-fileids-metadata-records) returns — family-wide, soft-deleted and unlisted included, and unscoped, since the access decision this metadata describes has already been made by the time it is read.
4. `application/octet-stream`, if none of the above apply.

**Dangerous-type forcing applies to the result of that resolution, not to whichever source produced it** — a server that forces only the `?contentType` case and leaves the other sources unguarded has a spec-conformance gap, not a defensible partial implementation. Compute the candidate first, _then_ apply the policy below to whatever came out:

- **Safe list** — passes through unforced: `image/*` (**except** `image/svg+xml`), `video/*`, `audio/*`, `application/pdf`, `text/plain`, `application/octet-stream`. Checked against the MIME type's base (parameters like `; charset=...` stripped, comparison case-insensitive), so neither casing nor a parameter can smuggle an unsafe type past the check.
- **The candidate must be a single well-formed MIME type** — `type/subtype` plus optional `; name=value` parameters, and nothing else — or it is unsafe whatever its base looks like. A `Content-Type` header carrying more than one type is split on commas and resolved to its **last** parsable type, so a candidate like `image/png,text/html` reads as `image/png` to a check that stops at the first `;` and as `text/html` to the browser it is served to. The safe-list is applied to the whole value precisely so the two cannot disagree; the same rule keeps a control character out of a header a server writes verbatim.
- **Everything else** is forced to `Content-Type: application/octet-stream` with `Content-Disposition: attachment` — forcing the content type alone is not sufficient, since disposition determines whether a browser treats the response as inline-renderable at all.
- **`X-Content-Type-Options: nosniff` is sent on every attachment download response**, forced or not — without it, browsers may sniff an `application/octet-stream` body back into the dangerous type the forcing just removed.

`@haverstack/core/wire` exports the canonical implementation of this resolution and policy — `resolveAttachmentDownloadContentType()`, `isSafeAttachmentContentType()`, `inferContentTypeFromFilename()`, and the `NOSNIFF_HEADER_NAME`/`NOSNIFF_HEADER_VALUE` constants — so server implementations share one safe-list rather than each re-deriving it.

The filename in `Content-Disposition` is taken from `?filename` if given, else the requester's own `_attachment@1` record (if one exists), falling back to the first record's filename otherwise — `resolveReferencedAttachment()`, exported from `@haverstack/core/wire`, applies those last two steps.

**The filename is encoded by core, not by each side.** It is text a requester or an uploader chose, written into a header, so one function encodes it in both directions: `contentDispositionFilename()` in `@haverstack/core/wire` gives a quoted ASCII `filename` with every control, non-ASCII, `"` and `\` character replaced by `_`, beside the exact name as an RFC 8187 `filename*`. `APIAdapter` sends it on an upload, `parseContentDispositionFilename()` reads it back preferring `filename*`, and `attachmentContentDisposition()` puts it on a download behind the disposition: `attachment` when the type was forced and `inline` otherwise. Every download carries one, the bare disposition when there is no filename. A filename never changes the disposition, so it cannot turn a forced download back into an inline one.

**A download names a `fileId`, not a reference to one**, so an association's [`attachmentRecordId`](./attachments.md#naming-the-upload-a-reference-came-from) has no place in this resolution: the request carries no record, and a query parameter naming one would be an existence oracle for record ids the requester cannot read. A client holding the association resolves the name it wants from the same helper and sends it as `?filename`, which is what that parameter is for.

### Delete

Owner only. Returns `409 Conflict` if any record in the stack still references the file (via an `attachment` association or a `file-ref` content field). The bytes and every `_attachment` metadata record for the file — family-wide — are removed atomically on success.

### Access

Attachment permissions are governed by the Record(s) that reference them, not the attachment itself. If any Record referencing a `fileId` is accessible to the requester, the attachment is accessible. A non-owner requester can also access a file if they own an `_attachment@1` record for it, enabling access in the window between upload and record association.

## Blobs

```
GET /blobs                              — every blob, fileId ascending
GET /blobs?afterFileId=<fileId>&limit=50 — at most 50 blobs after that fileId, exclusive
```

```json
{
  "blobs": [{ "fileId": "039058c6…", "size": 3, "modifiedAt": "2024-01-01T00:00:00.000Z" }],
  "cursor": null
}
```

What [`listBlobs()`](./adapters.md#interface-split) answers locally, so a hosted stack [can be copied out](./portability.md#copying-a-stack) and [collected](./attachments.md#garbage-collection) like any other. Every blob the store holds, named by a Record or not, in [`fileId` order](./data-model.md#list-order). `modifiedAt` is when this store wrote the bytes.

**Served to the owner acting alone**, and `403` (code `permission`) otherwise, delegation included — the gate `includeUnlisted`, purge and [`POST /types`](#types) use. A listing names files no Record the requester reaches names, so no grant confers it. A server built on `ScopedStack` answers from `ScopedStack.listBlobs()` and gets the `403` from it (see [Access control § Serving requests](./access-control.md#serving-requests)).

**`cursor` is the only end-of-list signal**, as on [the journal](#journal): a page may be shorter than the `limit` asked for. It carries the `fileId` to send back as `afterFileId`, and is `null` once nothing follows. `APIAdapter.listBlobs()` follows it to the end when no `limit` is given. `@haverstack/core/wire` exports `parseBlobsParams()` to decode both params; neither has a default, and an `afterFileId` that is not a [`fileId`](./attachments.md) is `400`.

**Optional, and advertised in [discovery](#discovery)** as `"blobs": { "list": true }`. `APIAdapter` has `listBlobs()` only when it is, since that method's presence is [the capability](./adapters.md#adapter-capabilities).

## Head

```
GET /head  → { "head": "9b1c0f6e-3d2a-4c55-9a7e-2f1d8c3b4a10.42" }
```

What [`head()`](./portability.md#copying-a-stack) answers locally: where the store's writes stand, so a client that reads it before and after reading the store learns whether anything was written between. A server answers from its own adapter's `head()`, which moves on every write — a Record, a Type or a blob, by any requester — and once it has moved never returns to an earlier value, a restart included. **It must cover every process that writes the store.** An adapter's head counts only its own writes, which is the whole store under [the one-owner rule](./adapters.md#concurrency--storage-ownership); a deployment that lets another process write it, such as stateless workers putting uploads straight into a bucket, routes those writes through the owner or folds them into the head itself. A head that misses a writer lets a copy through that matches no moment of the stack. A head minted per request or read from the clock makes every copy from the server fail.

**Served to the owner acting alone**, and `403` (code `permission`) otherwise, as [`GET /blobs`](#blobs) is: a head moves on writes to Records the requester cannot read, so it would report them. A server built on `ScopedStack` answers from `ScopedStack.head()` and gets the `403` from it.

**Optional, and advertised in [discovery](#discovery)** as `"head": { "read": true }`. `APIAdapter` has `head()` only when it is.

## Installs

```
POST /installs  — present an app's manifest for the owner to approve
```

How an app holding its own key asks to be installed (see [App installs § Over the wire](./apps.md#over-the-wire)). Only the asking is specified here; the owner approves through whatever the server offers, with `Stack.planInstall()` and `installApp()`, naming the key. The session proves which key is asking, not [who published the app](./apps.md#who-publishes-an-app), so the approval page shows the key for the owner to [recognize](./apps.md#recognizing-the-key).

**The body is `{ "manifest": { … } }`**, an `AppManifest`: `appId`, `name`, optional `version`, `types` (each read as a [`POST /types`](#types) body is), `requests` (each `{ baseId, actions }`) and optional `migratesInto` (each `{ from, to }`). `parseInstallBody()` from `@haverstack/core/wire` reads it, refusing an unknown key at any level with **400** like any other [unrecognized input](#unrecognized-input). **The key being installed is never in the body**: it is the session's principal.

**The request must come from the key acting as itself.** A delegated session names someone else as the subject, and an install is for the key that authenticated, so it answers **403** (code `permission`). `ScopedStack.answerInstall(manifest)` makes this refusal and returns the answer below, so a server built on it only queues a `pending` one.

The server plans the manifest for the session's key and answers with the result:

| Status | Body                                      | When                                                                                                                                                                                                                                                                                                                                                      |
| ------ | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `202`  | `{ "status": "pending" }`                 | Applying the manifest would change something. The server queues it for the owner and writes nothing to the stack.                                                                                                                                                                                                                                         |
| `200`  | `{ "status": "installed", "install": … }` | The plan is empty — `isPlanEmpty()` from `@haverstack/core` decides — and `install` is the `_install` record, which the key can read.                                                                                                                                                                                                                     |
| `422`  | `validation`                              | The manifest is one [`planInstall()` refuses](./apps.md#plan-then-apply): a type outside the app's [own namespace](./apps.md#who-owns-a-family) and the commons or listed twice, a request breaking the grant rules, a family requested twice, or a [`migratesInto` entry](./apps.md#migrating-into-a-family-the-app-doesnt-own) no app could be allowed. |
| `409`  | `conflict`                                | The key's `_app` card names a different `appId`.                                                                                                                                                                                                                                                                                                          |

Re-sending the same manifest is how an app checks: it answers `202` until the owner approves and `200` after. A manifest that changes anything an approved one said — a new version, a changed request, a new `migratesInto` entry — is `202` again, so an upgrade takes the same path as a first install. `APIAdapter` has `requestInstall()` only when discovery advertises `installs`, so a client learns it from discovery rather than as a `404`.

## Entity

```
GET   /entity          — get the stack owner's entity record
PATCH /entity/content  — merge a content patch into it
```

A convenience alias for the owner entity rather than requiring clients to look it up by ID.

**The `PATCH` body is the bare content patch**, exactly as on [`PATCH /records/:id/content`](#content) — omitted keeps, `null` removes, and a key the `_entity` type does not declare is **422** — so the wire spells a content edit one way wherever it is addressed.

## Roster

```
GET /roster  — get the stack's own roster, the _group Record _config names
```

What [`getStackRoster()`](./identity.md#finding-the-roster) answers locally. Members cannot read `_config`, and no query returns it, so this is how a client learns which `_group` is the [stack's own](./identity.md#the-stacks-own-roster).

**`200` carries the Record**, the body `GET /records/:id?includeDeleted=true` answers with for that `_group`, under the same read check and the same [tombstone rule](./versioning.md#the-tombstone-is-literal).

**`404` (code `not_found`) means there is no roster this requester can read.** A stack that designates none and a requester who cannot read the one designated get the same answer, and a server MUST NOT tell them apart in its status, code or message: the difference would confirm that a roster exists, and a message naming its ID would hand over the ID as well. `APIAdapter.getStackRoster()` reads it as `null`.

A server built on `ScopedStack` answers from `ScopedStack.getStackRoster()`, which makes both decisions, and sends `404` for its `null`.

## Governance log

The wire encoding of [the governance log](./journal.md#the-governance-log): the changes made to who governs the stack, for the people on [its roster](./identity.md#the-stacks-own-roster). What counts as one, who sees which entries and their order are that section's; what follows is what this endpoint adds.

```
GET /governance               — the log, oldest first
GET /governance?after=WzE3…   — entries after an earlier page's cursor
GET /governance?limit=50      — at most 50 entries
```

```json
{
  "entries": [
    {
      "recordId": "1hk153x00001",
      "entry": {
        "seq": 2,
        "at": "2026-08-13T12:00:00.000Z",
        "kind": "changed",
        "ops": ["associate"],
        "version": 1,
        "typeId": "_group@1",
        "actor": { "subjectId": "did:key:z6Mk..." },
        "associations": [
          {
            "op": "add",
            "association": {
              "kind": "relationship",
              "label": "member",
              "target": { "kind": "entity", "entityId": "did:key:z6Mk..." }
            }
          }
        ]
      }
    }
  ],
  "cursor": null
}
```

Each `entry` is spelled as [the journal endpoint](#journal) spells one, and `recordId` names the Record whose journal holds it. **Entries are whole**: the authority elements the journal endpoint omits for a requester who may not reshare are served here.

**`cursor` is the only end-of-log signal**, as on [the journal](#journal). A server MAY answer a page shorter than the `limit` asked for, or than the whole log when `limit` is absent, and never one longer than `limit`. `cursor` is what to send back as `after`, and is `null` once nothing follows; a page that carries one holds at least one entry. It is opaque: the entries come from several journals, so no `seq` could place one, and only the server that minted it reads it. `APIAdapter.getGovernanceLog()` follows it until it has `limit` entries or reaches the end.

| Status  | Code          | When                                                                                                                                                |
| ------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **400** | `bad_request` | A `limit` that is not a positive integer, or an `after` the server cannot decode. Decided before the two below, so it says nothing about the roster |
| **403** | `permission`  | An app acting for someone else, whether or not there is a roster; or a requester who was never on the roster and can read it                        |
| **404** | `not_found`   | No roster is designated; or the requester was never on it and cannot read it                                                                        |

**The two `404`s are one answer.** A server MUST NOT tell them apart in its status, code or message, as on [`GET /roster`](#roster). With no roster designated the answer is never an empty log, which would say nothing had changed.

**This endpoint is not optional**, for the reason [the journal's](#journal) is not: `StackClient` requires the method behind it.

A server built on `ScopedStack` answers from `ScopedStack.getGovernanceLog()`, which makes each of these decisions. `parseGovernanceLogParams()` in `@haverstack/core/wire` decodes both params. Neither has a default: a server that caps its pages passes its own cap as the `limit` when none was asked for, and the `cursor` says that more follows.

## Succession

```
POST /identity/succeed   { "delegationChain": ["glhA...", "glhA..."] }
                       → { "from": "did:key:z6Mk...", "to": "did:key:z6Mk..." }
```

How the identity that follows another tells a served stack so. What a succession is, and everything it is held to, is [Identity § Succession](./identity.md#succession); what follows is what this endpoint adds.

**The new identity presents it, as itself.** A chain's holder is its audience, so the new identity earns a token by [the handshake](#the-handshake) for its own DID, with no `delegationChain` there: the succession is no delegation a session could act on. It then sends the chain here under that bearer token. The session's subject MUST be the chain's audience, and no other standing is asked, the owner's included.

**`delegationChain` is `[commitment, succession, ...]`**, encoded as [`/auth/token`'s](#the-handshake) is: base64url envelopes, root first. It is the body's only key, and `parseSucceedBody()` reads it.

**`200` carries the succession the stack holds**: `from`, the chain's subject, and `to`, its audience. Presenting the same succession again is not a conflict. It answers the same `200`, so a client that lost the response sends the request again. A server MUST NOT refuse the repeat because a link has since expired or been revoked: [those were asked when it was recorded](./identity.md#succession). The server has [moved the old identity's authority](./identity.md#what-moves-and-what-stays) to the new one by the time it answers, and a repeated request finishes any move an earlier one left undone. When `from` was the stack's owner, discovery's `ownerEntityId` is `to` from then on. The `APIAdapter` that presented the chain takes the new owner from this answer, and any other already open learns it when it is next opened.

| Status  | Code                 | When                                                                                                                                                                                                                                         |
| ------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **400** | `bad_request`        | The body is not an object, lacks `delegationChain`, or carries another key                                                                                                                                                                   |
| **401** | none, and no body    | No bearer token, or an invalid one                                                                                                                                                                                                           |
| **401** | `invalid_delegation` | The chain is refused: it does not validate, is not a succession naming a new identity, is outside its time bounds, has a revoked link, or is not to the session's subject. A stack opened without a verifier refuses all                     |
| **409** | `conflict`           | The chain contradicts what the stack holds: no commitment recorded for `from`, a commitment other than the one recorded, `from` already succeeded by another identity, or any other conflict [`succeed()`](./identity.md#succession) refuses |
| **422** | `validation`         | `delegationChain` is not a non-empty array of base64url strings                                                                                                                                                                              |

**The two `401`s call for different things.** The bodyless one refuses the session, which a new handshake may fix. The coded one refuses the chain, which a new handshake can't, so a client MUST NOT renew and retry on it. `APIAdapter.succeed()` rejects with `DelegationRefusedError` for it and with `StackConflictError` for the `409`.

A server built on `ScopedStack` decodes the envelopes and calls `asActor(session).succeed(chain)`, which decides everything the body's shape and the token don't. The server answers `DelegationRefusedError` with `invalid_delegation`, and an entry that will not decode the same way. A session that is itself [delegated](#the-session-a-token-names) and whose own chain no longer holds is refused with that class too, so it gets the same answer.

**This endpoint is not optional**, and discovery does not advertise it. `Stack.succeed()` on a stack opened over an `APIAdapter` does not call it: `_succession` Records are the server's to write, so a client calls the adapter's `succeed()`.

## Change feed

`GET /changes` streams record changes over SSE. Its frames, resumption rules and the obligations that fall on a server are [Change feed](./change-feed.md); the model it encodes is [Change events](./events.md).
