# @haverstack/ucan

[UCAN Delegation 1.0](https://github.com/ucan-wg/delegation) for Haverstack: issue a delegation, decode one, and validate a chain of them.

A delegation is how one identity signs that another may act for it. This package implements the published UCAN specs rather than a format of its own, and verifies only: it has no transport, storage or invocation. It lives outside `@haverstack/core` so the core library stays dependency-free; nothing in core requires it.

> **Status:** Early development. APIs are unstable.

## Installation

```sh
npm install @haverstack/ucan
```

## Issuing

The issuer signs through a callback, never by handing over a private key. It is the same `{ did, sign }` shape `@haverstack/core/wire`'s `didCredentialFromKeypair()` returns.

```ts
import { issueDelegation } from '@haverstack/ucan';

const delegation = await issueDelegation({
  issuer: credential, // { did, sign }
  audience: appDid,
  subject: credential.did,
  cmd: '/haverstack/record/read',
  pol: [['==', '.baseId', 'commons/note']],
  exp: Math.floor(Date.now() / 1000) + 3600,
});

delegation.bytes; // the envelope, as it travels and is stored
delegation.cid; // how a revocation names it
```

The issuer must be a `did:key`. ECDSA signatures are normalized to low-S before encoding.

## Validating

```ts
import { decodeDelegation, validateChain } from '@haverstack/ucan';

const chain = await validateChain(await Promise.all(tokens.map(decodeDelegation)));
chain.subject; // whose authority the chain carries
chain.audience; // who may act under it
chain.notBefore; // the latest nbf, or null
chain.expiresAt; // the earliest exp, or null
```

`validateChain()` takes the chain root first and checks what the chain is:

- **Encoding:** each envelope is the canonical DAG-CBOR encoding of a `ucan/dlg@1.0.0` payload with exactly the spec's fields. Decoding refuses anything else.
- **Signatures:** Ed25519, P-256 and secp256k1, as UCAN requires. Ed25519 is verified under strict RFC 8032 rules, and ECDSA only in low-S compact form, so a token has one valid signature and one CID. Non-`did:key` issuers resolve through the `resolveKey` option.
- **Principal alignment:** the first delegation is issued by its subject, and each later one by the previous audience, ignoring DID fragments.

Whether it holds at a given moment is the caller's to decide, since the caller owns the clock and the revocations: `validateChain()` reports the chain's bounds and each delegation's CID rather than enforcing either. UCAN recommends 60 seconds of clock skew on each bound.

Policies are parsed, so a delegation decodes only when its policy is well-formed, but never evaluated: Haverstack reads a policy only as the list of families it names, and a second reading could disagree with it.

## Serving delegated sessions

A server opens its stack with `delegationVerifier()`. The stack then checks the chain a session carries on every operation, against its own clock and revocations and, for a chain [acting as the stack's owner](https://github.com/haverstack/core/blob/main/docs/spec/access-control.md#acting-as-the-owner), the stack's own roster, so a server never handles a verified delegation itself:

```ts
import { delegationVerifier, didVerifier } from '@haverstack/ucan';

const resolveKey = undefined; // or a resolver for DID methods other than did:key
const stack = await Stack.open(adapter, { verifyDelegation: delegationVerifier({ resolveKey }) });
const verifyDid = didVerifier({ resolveKey });

// At POST /auth/token, when the body carries a delegationChain:
if (!(await verifyAuthChallenge(challenge, signature, { verifyDid }))) throw unauthorized();
const { subjectId } = await stack.verifyDelegationChain!(chain, { principalId: did });
await tokens.createToken({ subjectId, principalId: did, delegationChain: chain });

// On each request:
const scoped = stack.asActor(await tokens.lookupToken(bearer));
```

Answer `DelegationRefusedError` with a 401: coded `invalid_delegation` at the two endpoints a chain is presented to, `/auth/token` and [`/identity/succeed`](https://github.com/haverstack/core/blob/main/docs/spec/wire-format.md#succession), and with no body on any other request. Passing the same `resolveKey` to both means a server authenticates as principals exactly the identities it accepts as issuers.

Haverstack's commands mirror its grant actions: `/haverstack/record/create`, `/haverstack/record/read`, `/haverstack/record/update` and `/haverstack/record/delete`, each with `{ baseId }` as the arguments a policy constrains. `/haverstack/record` covers all four and will never cover more, so delegating it can't later grant something new. A chain must name the families it allows, as a grant does: each link's policy is empty or `[['==', '.baseId', family]]`, or an `or` of those, and at least one link names them. `delegationVerifier()` refuses a policy it can't read as that list, such as a `like` pattern, and reports the families and verbs a chain names; the stack decides what they convey, by the grant rules. The delegation counts on the app's side of the stack's permission check, beside grants naming the app, and never reaches further than the subject's own grants. `delegationVerifier()` reads what a chain is; the stack checks whether it holds, so the verifier keeps no clock, no revocation list and no roster. A did:key link's signature is checked once and remembered by CID, up to a bound, so reading a chain on every operation stays cheap.

The stack's owner revokes a delegation by writing a `_revocation` Record naming one of its CIDs, which `verifyDelegationChain()` reports. See [Access control § Revoking a delegation](https://github.com/haverstack/core/blob/main/docs/spec/access-control.md#revoking-a-delegation).

## Naming a successor

A `did:key` can't rotate its key. An identity meant to last therefore commits to a successor key when it is created, and that key, kept offline, can later name the identity's new DID. Both are ordinary delegations of `SUCCEED_COMMAND` (`/haverstack/identity/succeed`):

```ts
import { issueSuccession, issueSuccessorCommitment } from '@haverstack/ucan';

// When the identity is created. Never expires; keep its bytes with the offline key.
const commitment = await issueSuccessorCommitment({
  identity, // { did, sign }
  successorDid, // an Ed25519 did:key
});

// If the identity's key is lost or compromised, signed by the offline key.
const succession = await issueSuccession({
  successor, // { did, sign }
  identityDid,
  newDid,
  exp, // optional, Unix seconds
});

const chain = await validateChain([commitment, succession]);
chain.subject; // identityDid
chain.audience; // newDid
```

A valid chain doesn't show which commitment came first: someone who steals the identity's key can sign a rival commitment to a successor of their own, and a succession from it validates equally well. A stack opened with `delegationVerifier()` can record the commitment on the identity's `_entity` card, as `successor: base64urlEncode(commitment.bytes)` (from `@haverstack/core/wire`), where it is immutable once set. See [Identity § Recording it on a card](https://github.com/haverstack/core/blob/main/docs/spec/identity.md#recording-it-on-a-card).

`delegationVerifier()` reads each chain as one of two kinds, named by `kind`:

- **`'succession'`:** every link's command is exactly `SUCCEED_COMMAND`, with an empty policy. It reports the subject, the audience as `principalId`, the time bounds and each link's CID and issuer, and no families or verbs.
- **`'record'`:** no link's command covers `SUCCEED_COMMAND`. It reports families and verbs as well, as above.

Any other chain is refused: one mixing the two commands, a succession with a policy, or a link naming a parent of both, such as `/haverstack` or `/`. A stack refuses a session carrying a succession, so it never authorizes a record verb. Whoever acts on a succession must check its time bounds and revocations, since the verifier checks neither. See [Identity § Successor commitment](https://github.com/haverstack/core/blob/main/docs/spec/identity.md#successor-commitment).

A stack that recorded the commitment acts on the chain with `succeed()`, which checks both and ends the delegations the old DID issued:

```ts
await stack.succeed([commitment.bytes, succession.bytes]);
await stack.getSuccession(identityDid); // { from: identityDid, to: newDid }
```

When the stack is behind a server, the new identity authenticates as itself and presents the chain with `APIAdapter.succeed()`, which posts it to `/identity/succeed`. See [Identity § Succession](https://github.com/haverstack/core/blob/main/docs/spec/identity.md#succession) and [Wire format § Succession](https://github.com/haverstack/core/blob/main/docs/spec/wire-format.md#succession).

## Readings of the spec

Where the UCAN specs are ambiguous or leave a choice, this package takes the following, pinned by its tests:

- **Powerline delegations (`sub: null`) are refused.** A stack grants through its own records, so a chain always names its subject.
- **A quantifier takes one statement**, as the policy schema and every example give it.
- **Only the 1.0.0 payload tag is accepted**, and a payload carrying any field the spec doesn't define is refused.

## Interoperability

The test suite exchanges delegations with [iso-ucan](https://www.npmjs.com/package/iso-ucan), an independent implementation, in both directions.
