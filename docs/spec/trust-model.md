# Trust model

What a stack's data is protected from, and what it isn't. This page is a summary: each rule is stated in the section it links to.

## The host can read everything

**Whoever runs the process that opens a stack's storage can read every Record in it.** `Stack` and the adapters don't encrypt: not the store at rest, and not anything inside a Record. That covers metadata as much as content: a Record's type, timestamps, associations, permissions and authorship are all stored in the clear, as are attachments and [history](./versioning.md#version-history).

**Only holding the host yourself protects them.** Encrypting the disk keeps out someone who takes it while it is locked, not the host that unlocks it. A client that [seals a Record's content](./sealed.md) before writing it hides that content from the host, and none of the metadata around it.

On someone else's host, the rest depends on how that host behaves. [What to expect from a community host](../guides/community-host.md) describes what a good one commits to.

## Direct adapter access is full trust

**Code that holds the adapter, or the files behind it, is outside every invariant `Stack` keeps.** It can read, change or destroy anything, permissions and authorship included. Two sections carry the rule: [Access control § The `write` bit](./access-control.md#the-write-bit-a-recoverability-trust-model), for why permissions mean something only to a requester on the far side of a server, and [Adapters § Concurrency & storage ownership](./adapters.md#concurrency--storage-ownership), for why apps share a stack through a server and never through its file.

[`copyStack()`](./portability.md#copying-a-stack) is full trust too: it writes authorship and history as recorded.

## Whose stack a client reached

**A client's belief about whose stack it is talking to rests on TLS and the URL it was given.** The owner's DID in a discovery response is unsigned, so a server can claim to host anyone's stack.

`APIAdapter`'s `ownerEntityId` option states the owner a client expects:

- **What it adds:** `open()` fails when the server reports any other owner, which catches a misdirected URL or a mismatched owner before the client writes anything. A static token has already been sent by then; a [DID credential](./wire-format.md#authentication) has sent nothing secret.
- **What it doesn't:** it proves nothing about the server. One that reports the expected DID passes, whoever runs it.

See [Wire format § Identity is trusted on transport](./wire-format.md#identity-is-trusted-on-transport).

## Keys

**Key custody is not core's job.** Core and the adapters never store a private key. Where one lives and how it is backed up is the app's to decide: see [Identity](./identity.md), and [Key custody](../../README.md#key-custody) in the README for the recommended ways to do it.

**Whoever holds an identity's key is that identity** to every server, with all its authority.

**A lost key can't be recovered from the stack or its host.** A `did:key` identity _is_ its key, so without a copy of the key nobody can authenticate as that identity again ([Identity § Deferred: key rotation](./identity.md#deferred-key-rotation)). What remains:

- **The data is still readable where it is stored.** Opening a local stack asks for no key.
- **A new identity can follow the old one, once**, if the old one [committed to a successor](./identity.md#successor-commitment) and the stack recorded that commitment. [Succession](./identity.md#succession) moves its authority, a stack's ownership included.
- **Otherwise the new key is a new identity**, and people who know its holder give it access again. Nobody can do that for a served stack's owner: [only a succession changes who owns a stack](./identity.md#succeeding-the-owner), so without one the new identity can't be its owner through the server.

## What access control defends against

[Access control](./access-control.md) is enforced by the host, on requests that reach it through a server. It holds against:

- **Contained apps.** An app with [a key of its own](./identity.md#two-ways-an-app-reaches-a-stack) reaches only the types it was granted, and when it acts for a person, only what both may reach ([Delegation](./access-control.md#delegation-principal-and-subject)). An app that signs in as its user isn't contained: it can do what that user can.
- **Visitors.** Someone given nothing by name reaches only what is open to everyone or to anyone who has authenticated, and [a refusal is limited in what it reveals](./disclosure.md).
- **Members reaching too far.** A member has the access they were given and no more, and what they change through a `write` permission [the owner can undo](./access-control.md#the-write-bit-a-recoverability-trust-model). [Identity § Group](./identity.md#group) says who governs a group and what removal takes away, and [The stack's own roster](./identity.md#the-stacks-own-roster) says the same of a stack a group shares. A group can hold its admins to more, with a [charter](./charters.md), which [doesn't bind the owner acting alone](./charters.md#what-a-charter-does-not-bind). Removal can't take back what a member has already read.

It doesn't defend against:

- **The host**, which is what enforces it. The most a stack can withhold from its host is the content of the Records its members [seal](./sealed.md).
- **An app that isn't what it says it is.** An app's name and `appId` are its own claims, and the owner's approval is the only check on them ([App installs § Who publishes an app](./apps.md#who-publishes-an-app)). Whatever its name, it reaches only the types it was granted.
- **Anyone holding the file.** A copy or a backup of a store is the whole stack, with nothing checking who opens it.
- **A seized device.** A store on it is readable as any file there is, and a credential on it acts as its holder. How that ends depends on which one it is:
  - **A token or a device key** can be cut off: the token is revoked, or [the delegation to the key is](./access-control.md#revoking-a-delegation).
  - **An identity key** can't be revoked: whoever has it goes on being that identity. A recorded [succession](./identity.md#succession) ends its authority in a stack, but takes a successor committed to beforehand. Without one, a stack's owner can still withdraw what a member's identity was given, and nothing ends the authority of the owner's own. A [device key](../../README.md#device-keys) is what lets the identity key stay off the device.

## Leaving a host

**A stack can leave its host whole**, with its authorship and history, and keep the same owner: see [Portability](./portability.md). The copy is read through the host, so it has to be made while the host still answers, and it erases nothing the host already holds.

## Deployment shapes

Where a stack runs decides who has to be trusted with it:

| Shape               | Who can read the data                      | What loss looks like             |
| ------------------- | ------------------------------------------ | -------------------------------- |
| Local only          | The owner                                  | The device dies                  |
| Home server + relay | The owner. The relay sees traffic metadata | The house or the storage is lost |
| Hosted              | The owner and the host                     | The host disappears              |

**A relay sees only traffic metadata while TLS ends at the home server**: who connects, when, and how much they send. One that terminates TLS itself reads every request and response, and is trusted as a host is.

**In every shape, a [copy](./portability.md#copying-a-stack) kept somewhere else is what survives the loss**, and whoever holds that copy can read it.
