# What to expect from a community host

A community host runs a stack for a group that doesn't run its own: a co-op, say, or a friend with a server. [The host can read everything in that stack](../spec/trust-model.md#the-host-can-read-everything) except the content of [sealed Records](../spec/sealed.md), so what protects the group is how the host behaves. This guide describes what a good one commits to.

**This guide is non-normative and is not a certification: it describes hosts, and prescribes nothing to groups.**

Nothing in the software enforces or verifies these commitments, except that an owner can see whether [copying the stack out](#export-on-request) works. A good host puts them in writing, where the group can read them before it moves in.

## Not reading what the stack holds

**A good host doesn't look inside the stack.** That covers metadata as well as content: who wrote what, when, and who it is shared with. It covers backups too, and everyone who has access to the machine.

Where running the service does call for looking, such as repairing a damaged store, the host asks the owner first and looks at no more than the repair needs.

## Few logs, and saying which

**A good host keeps as few logs as it can, and says which ones it keeps**, what each records, how long it is kept and who can read it. Logs are outside the stack, so the group can't see them for itself, and an export doesn't include them.

Some logging has a use. A server that follows the spec's advice [logs the requests it refuses](../spec/wire-format.md#server-implementation-checklist), with who asked and for which Record, because a wrong permission is hard to find without it. That log shows who tried to reach what, so a good host lists it with the others and deletes it on a schedule.

## Full-disk encryption

**A good host encrypts every disk that holds the stack, its attachments, its logs or its backups.** The stack itself is stored unencrypted, so a stolen or discarded disk without this is readable by whoever has it.

It protects a disk that is locked. While the server is running, the disk is unlocked and the host can read it, so encryption doesn't replace the commitment not to.

## A policy on legal demands

**A good host says, before any demand arrives, what it does when someone with legal authority asks for a group's data.** Its policy states:

- which jurisdiction the host and its machines are in;
- that it checks a demand is valid, and hands over no more than the demand requires;
- that it tells the group, before handing anything over where the law allows it;
- what it could hand over, which is everything it holds: the stack, its logs and its backups.

A host can't promise to refuse every lawful demand, and a good one doesn't claim to.

## Notice before shutting down

**A good host gives notice before it stops, and says in advance how long that notice is.** The stack is copied out [through the host](../spec/trust-model.md#leaving-a-host), so the host keeps it running, exports included, until the notice ends.

It also says what happens afterwards: when it deletes its own copy and its backups. Leaving a host erases nothing the host already holds.

## Export on request

**A good host lets a group leave with its whole stack at any time, without giving a reason.** [Portability](../spec/portability.md) defines what a whole stack is: every Record with its authorship and history, every Type and every attachment. There are two ways out, and a good host keeps both open:

- **The host makes the export.** When the owner asks, it hands over the stack in [the portable format](../spec/portability.md#the-portable-format): a SQLite database with an `attachments/` directory beside it, which opens as a working stack. The host says how long that takes.
- **The owner copies the stack out.** With their own key, the owner runs [`copyStack()`](../spec/portability.md#copying-a-stack) over `APIAdapter`, and needs nobody's help. This works only on a server that serves [`GET /blobs`](../spec/wire-format.md#blobs) and [`GET /head`](../spec/wire-format.md#head). Both are optional for a server, so a good host commits to keeping them available.

A copy refuses to finish if anything is written to the stack while it runs. On a busy stack, a good host agrees a time to pause writes, so the owner's copy can complete.
