# Proposal: a stack's owner authorizes its host

This is a design proposal answering #504. It changes no spec or code: the spec text is written once, when the design is built.

## Recommendation

**Go, with a smaller design than the prototype.** The owner signs one short-lived statement, "this origin hosts my stack". The server publishes it in discovery, and a client checks it once, when it is about to follow the owner to a new URL.

| Question          | Answer                                                                                                                       |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Withdrawal        | A required `exp`, with no renewal and no revocation. The check happens at a move, so an expired delegation locks nobody out  |
| Worth beyond TLS  | Yes, but only at a move. TLS shows which origin answered, never that the owner chose it. It says nothing about conduct       |
| Several hosts     | Yes. Each origin has its own delegation, and none excludes another                                                           |
| Opt-in or implied | Opt-in, and then required. Checking only when the server publishes one protects nobody, since an impostor would leave it out |

Two parts of the prototype go: the server's key and `POST /host/proof`. [They add almost nothing](#why-the-server-needs-no-key) to what TLS and an `exp` already give.

It should be built with the first app that follows a Group's `stackUrl`, since [nothing in this repository does yet](#go-or-no-go). It also depends on one small addition: a Group's Record has to say [which owner to expect](#what-the-client-compares-against).

## What exists today

- **Discovery's `ownerEntityId` is unsigned.** `APIAdapter`'s `ownerEntityId` option compares it with the DID the client expects, which catches a misdirected URL but not a server that lies ([Wire format § Identity is trusted on transport](../spec/wire-format.md#identity-is-trusted-on-transport)). An owner's DID is public, so lying is easy.
- **The handshake proves the client to the server, not the reverse.** Its payload binds the origin, so a signature given to an impostor is useless elsewhere ([Wire format § The handshake](../spec/wire-format.md#the-handshake)). What an impostor gains is what the client goes on to write, and the chance to show it false Records.
- **Signed delegations exist**, as UCAN Delegation 1.0 chains. The verifier reads what a chain is, and core decides whether it holds: its time bounds, revocations, successions and the stack's roster ([Access control § Signed delegations](../spec/access-control.md#signed-delegations)).
- **A stack can move, and its address can't.** References to the old `stackUrl` are updated by hand ([Portability](../spec/portability.md)).

## 1. Withdrawal

**Recommendation: the delegation must have an `exp`, nobody renews it, and it can't be revoked.**

**Revocation has nowhere to live.** A `_revocation` works because the stack that holds it is also what honors the chain ([Access control § Revoking a delegation](../spec/access-control.md#revoking-a-delegation)). A client checking a host holds none of the owner's Records, and the only party it could ask is the host in question. A withdrawn host would simply not mention it. A list kept elsewhere would need a provider that everyone trusts, which [Identity](../spec/identity.md) rules out.

**Renewal conflicts with how keys are kept.** If clients check on every connection, a short `exp` needs the owner's signature every few weeks for as long as the stack is hosted. But the identity key is [written down and kept offline](../spec/recovery.md#keys-a-device-holds), and so may a Group's be ([Access control § Acting as the owner](../spec/access-control.md#acting-as-the-owner)). There are two ways around that, and both are bad:

- **Keep the owner's key online to renew.** That exposes the most valuable key to protect against a rarer problem.
- **Delegate renewal to an admin's key.** A client can't see the stack's roster, so an admin who was removed could go on authorizing hosts.

A forgotten renewal would also lock members out of a perfectly good stack, which is far likelier than an impostor.

**Checking only at a move resolves this.** The two kinds of delegation then have separate lifecycles, and neither needs the other's rules:

|               | Record delegation                                         | Host delegation                      |
| ------------- | --------------------------------------------------------- | ------------------------------------ |
| Answers       | May this key act for this person?                         | Did the owner choose this address?   |
| Checked by    | The stack                                                 | A client                             |
| Checked when  | On every operation                                        | Once, before it adopts a new URL     |
| Ended by      | `exp`, `_revocation`, succession, removal from the roster | `exp`                                |
| After it ends | The session is refused                                    | Clients already moved are unaffected |

The owner's key is usually at hand then anyway: copying a stack out through its host takes [the owner acting alone](../spec/portability.md#copying-a-stack), which a delegated device key is not. Signing one more statement costs little.

Three rules follow:

- **`exp` is required.** A delegation without one could never be withdrawn, so it is refused.
- **The chain is exactly one link, signed by the owner.** Naming a host is the owner's act, and a longer chain would let a removed admin do it.
- **The owner picks an `exp` that covers the move.** The guidance should suggest 30 days. If someone follows later than that, the owner signs again.

**What stays open.** Until the `exp`, a client that hasn't moved yet can still be sent to a host the owner has since dropped. And a client that never hears of a move goes on using the old host, as it does today. Only checking on every connection would catch that second case, at the cost above.

A [succession](../spec/identity.md#succeeding-the-owner) needs no extra rule. A client that expects the new DID refuses a delegation signed by the old one, and the new owner signs again if a move is under way.

## 2. What it is worth beyond TLS

**Recommendation: worth a small surface, for moves only.**

**It does nothing about conduct, which is most of what matters in a host.** Every commitment in [What to expect from a community host](../guides/community-host.md) is about behavior: not reading the stack, few logs, encrypted disks, a policy on legal demands. A host the owner authorized can break all of them. The spec has to say so, or people will read "authorized" as "trustworthy".

**The same guide shows that moves are a normal event.** Two of its commitments exist so that a group can leave: [notice before shutting down](../guides/community-host.md#notice-before-shutting-down) and [export on request](../guides/community-host.md#export-on-request). A group may well leave because the host broke the others, and that is when the gap opens:

1. The group moves from host A to host B. A still holds a full copy, since leaving [erases nothing](../spec/trust-model.md#leaving-a-host).
2. The group's own stack may be where it talks. A can write a Record there, attributed to the owner, saying "we've moved to C". Whoever holds the storage is [outside every invariant](../spec/trust-model.md#direct-adapter-access-is-full-trust), authorship included.
3. C serves A's copy, so the history looks right. TLS is valid, and C reports the owner's DID, so `ownerEntityId` passes.
4. Members go on writing to a host the group meant to leave.

Nothing in the protocol lets a member's client tell B from C. A statement signed by the owner does, and it still works when the old host is hostile or gone.

**The need is narrow.** It takes a hostile host or a targeted lie, and a group whose members talk elsewhere can simply ask each other. That justifies one discovery field and one client option. It doesn't justify a new endpoint, a server key, or a renewal schedule.

### Why the server needs no key

The prototype delegated to a key the server holds, then had the server sign a nonce to prove it. **TLS already proves the server controls the origin**, so a delegation that names the origin completes the argument: the owner chose this origin, and this origin answered.

| Threat                                        | Delegation naming the origin | Adding a server key and nonce                                                             |
| --------------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------- |
| Impostor at another origin                    | Caught                       | Caught                                                                                    |
| Interceptor with a wrongly issued certificate | Not caught                   | Not caught: it relays the nonce to the real server, whose signature names the same origin |
| Someone who takes over the domain later       | Caught after `exp`           | Caught at once                                                                            |

The key helps only in the last row, and only for a client that first moves to that domain after it changed hands but before the `exp`. In exchange, every server would have one more secret to keep, back up and share between machines.

## 3. Moves and failover

**Recommendation: any number of hosts may be authorized at once.** Each delegation names one origin and says nothing about others. Making them exclusive would need a client to know which is newest, and that has the same problem as revocation: only the host being checked could say.

- **During a move**, the new host has a delegation. The old one doesn't need one, because clients already using it don't check.
- **Failover behind one origin** needs nothing. Any machine answering there can publish the same delegation, since it contains no secret.
- **Failover to another origin** is a move. The owner signs for it when it happens. Signing ahead works only until the `exp`.

**Authorized doesn't mean current.** Nothing in core keeps two copies of a stack in step, so two hosts that both take writes will diverge. The proof can't say which is up to date, and the spec should say that it doesn't. The owner stops writes on the old host before copying, as a [copy already requires](../spec/portability.md#copying-a-stack).

## 4. Opt-in or implied

**Recommendation: opt-in, and required once asked for.**

- **Checking whenever `host` is published protects nobody.** An impostor would leave the field out. The only servers it could refuse are honest ones with an expired delegation.
- **Requiring it whenever `ownerEntityId` is given is too much.** `host` is optional, so most servers won't publish one, and that option would stop working with them.
- **`APIAdapter` can't check by itself.** Core and `adapter-api` contain no UCAN code. A stack is [handed its verifier](../spec/access-control.md#signed-delegations), and a client would be too.

So a client that passes the option refuses a server with no valid delegation, and a client that doesn't pass it ignores `host`.

**An app should ask when the URL for an owner it already knows is about to change.** It keeps the old URL until the new one passes. It needn't ask when reconnecting to a URL it has already adopted. On a first connection, the DID and the URL usually come from the same person, so the check only shows that the two agree.

## What the client compares against

**The check needs an expected DID, and nothing stores one for a Group.** `_group@1` holds `name`, `handle` and `stackUrl` ([Identity § Group](../spec/identity.md#group)). Wire format says a client following a `stackUrl` holds an expected owner, but the Record gives it none. Taking the DID from the new server's own discovery would defeat the check.

**`_group@1` should gain an optional `ownerEntityId`**: the DID that owns the stack at `stackUrl`. It is an additive change, so it keeps the type's version ([Data model § Schema drift detection](../spec/data-model.md#schema-drift-detection)). It is also useful alone, since it lets an app pass today's `ownerEntityId` option when it follows a Group.

The app reads both fields from the member's own copy of the Record. If that copy lives on a host the member doesn't trust, that host could change them too.

## The surface

### The delegation

One UCAN delegation, signed by the owner:

| Field        | Value                                                   |
| ------------ | ------------------------------------------------------- |
| `iss`, `sub` | The owner's DID                                         |
| `aud`        | The origin, as a `did:web`: `did:web:stack.example.com` |
| `cmd`        | `/haverstack/host`                                      |
| `pol`        | Empty                                                   |
| `exp`        | Required                                                |

**The audience is the origin.** UCAN requires `aud` to be a DID, and `did:web` is the one that names a domain. Nothing resolves it: the client builds the same string from the URL it dialed and compares the two. A port is written `did:web:stack.example.com%3A8443`. This replaces the prototype's `{ origin }` policy.

- **The URL must be `https`.** Without TLS, nothing shows who is answering at the origin.
- **An IP address can't be named**, because `did:web` doesn't allow one.
- **A path is ignored.** Stacks at different paths of one origin share a host, and TLS and the handshake stop at the origin too.

**It is a third kind of chain.** [Access control § One kind of chain](../spec/access-control.md#one-kind-of-chain) already separates record delegations from successions by command. The same rule covers this one: a chain covering `/haverstack/host` must be a single link naming exactly that command with an empty policy, and any other is refused. `/haverstack/record` stays closed, so no delegation people already hold comes to authorize a host. A session, `verifyDelegationChain()` and `succeed()` all refuse this kind.

### Discovery field

```json
"host": { "delegation": "glhA..." }
```

`host` is optional. `delegation` is one base64url envelope, encoded as a [`delegationChain` link](../spec/wire-format.md#the-handshake) is. The envelope's own tag names its format. A missing or malformed `host` reads as no delegation. The field is additive, so the protocol's major version doesn't change.

### Endpoint

**None is added.** `GET /.well-known/stack` carries the delegation, and `POST /host/proof` is not built. How the owner hands the envelope to the server is the server's own admin surface, as for other things the owner [asserts out of band](../spec/wire-format.md#the-session-a-token-names).

### `APIAdapter` option

```ts
const stack = await APIAdapter.open({
  url: newUrl,
  ownerEntityId, // from the Group's Record, never from the new server
  credential,
  verifyHost: delegationVerifier(), // from @haverstack/ucan
});
```

`verifyHost?: DelegationVerifier`. Passing it makes the check required:

1. Before any request, `open()` throws `APIAdapterError` if `ownerEntityId` is missing or the URL is not `https`, `allowInsecure` and loopback included.
2. It fetches discovery **without the static `token`**, if one was given. Today a token is sent with that request, before any check can run.
3. It checks the protocol version, then `ownerEntityId`, as now.
4. It checks the delegation: the verifier reports `kind: 'host'`, the subject is `ownerEntityId`, the audience is the dialed origin, there is an `exp`, and the time bounds hold with the sixty seconds of skew other chains get.
5. Only then does it run the handshake or use the token.

### Error codes

**No wire error code is added**, because no endpoint is. The client throws `APIAdapterHostError`, which extends `APIAdapterError`, with a `code`:

| `code`         | Meaning                                                                        | What an app does                                      |
| -------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------- |
| `missing_host` | Discovery has no readable `host.delegation`                                    | Keeps the old URL. The host may not support this      |
| `expired_host` | It is valid for this owner and origin, but past its `exp`                      | Keeps the old URL. Asks the owner to sign again       |
| `invalid_host` | Anything else: bad signature, another owner or origin, no `exp`, not yet valid | Keeps the old URL. Warns that this may be an impostor |

An app must not turn any of these into a "continue anyway" button for a move. An impostor would just publish nothing and wait for the click.

## Code tasks

1. **`_group@1.ownerEntityId`.** The optional field in core, with [Identity § Group](../spec/identity.md#group). Independent of the rest.
2. **The chain kind.** `VerifiedHostDelegation` (`kind: 'host'`) and `hostDidFromUrl()`, beside `authOriginFromUrl()`, in core. `HOST_COMMAND`, the verifier's rule and `issueHostDelegation({ owner, url, exp })` in `@haverstack/ucan`, with `exp` required. Tests pin that a session, `verifyDelegationChain()`, `succeed()` and a card's `successor` each refuse it. Updates Access control § One kind of chain.
3. **The wire field.** `DiscoveryHost` and `hostDelegation(discovery)` in `@haverstack/wire-types`. Discovery fixtures with real signatures: one valid, and one each for a wrong owner, a wrong origin, an expired delegation and a missing `exp`. Updates Wire format § Discovery. Depends on 2.
4. **The client check.** `verifyHost` and `APIAdapterHostError` in `@haverstack/adapter-api`. Tests pin that no token or signature is sent before the check passes. Depends on 2 and 3.
5. **The remaining docs.** Depends on 4:
   - Wire format § Identity is trusted on transport, and its server checklist: publish only a delegation for your own configured origin, and stop when it expires.
   - Trust model § Whose stack a client reached: what it proves, and that it is not about conduct.
   - Portability: the order of a move, which is copy, sign, publish, check with `verifyHost`, then tell members.
   - Identity § Deferred: key rotation, which lists this as deferred.
   - The community-host guide: a good host publishes the delegation a group arriving gives it.

## Go or no-go

**Go**, on the surface above: the `host` discovery field, no endpoint, the `verifyHost` option, and `APIAdapterHostError` with its three codes. It closes a real gap at the moment a group is most exposed, and the owner signs once per move.

**Task 1 can start now. Tasks 2 to 5 should wait for the first app that follows a `stackUrl`.** Nothing in this repository does, so building sooner would fix a wire shape that nothing has tried.

Until then, and for good if the answer were no-go, Wire format § Identity is trusted on transport should state the gap plainly:

> A server doesn't prove that the owner chose it. A client given a new URL for a stack can check only that the server claims the expected owner. So members confirm a move with the owner somewhere other than the stack itself: the old host can write anything in that stack, an announcement of a move included.

On a no-go, that section and Identity § Deferred: key rotation would also stop calling the proof deferred.
