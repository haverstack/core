# Change journal

**The second durable tier a mutation writes, beside [version history](./versioning.md#version-history): what each change moved, who moved it, and the deltas nothing else retains.** A snapshot answers _what could be put back_; a journal entry answers _what happened_. Content needs only the first, because its prior state is in the snapshot. Associations, containment and listing need the second, because theirs is nowhere else.

This document is the model and the local API. Its wire encoding — `GET /records/:id/journal`, its paging and its refusals — is [Wire format § Journal](./wire-format.md#journal).

## Why the tier exists

[These aspects are invertible](./versioning.md#version-history) — the inverse of an `add` is a `remove` of the same element, of an `unlist` a `list`, of a move a move back — but invertibility is not recoverability: an inverse exists, and deriving _which_ inverse takes the prior state. That is what an entry carries, and why it is the whole recovery story for all three: a move's `previousParentId` lives nowhere else. A subscriber watching the [change feed](./events.md) at the moment of the write sees the delta go past; the journal is where anyone who was not listening reads it afterwards. Widening the feed into a store instead is [the wrong answer](./events.md#what-a-feed-is-not) to this question.

## The entry

```ts
type RecordJournalEntry = {
  seq: number; // dense from 1, per record — the entry's only ordering
  at: Date; // when the entry was appended
  kind: Exclude<ChangeKind, 'purged'>; // a purge destroys the log rather than appending to it
  ops: ChangeOp[];
  version: number; // the version this change produced; unchanged on associate/dissociate, reparent, unlist and list
  typeId: TypeId;
  parentId?: RecordId; // where the record sat after the change; absent = the root
  previousParentId?: RecordId | null; // present on a move; `null` = off the root
  actor?: ChangeActor;
  associations?: AssociationChange[]; // one tagged edit per association the write moved
};

type AssociationChange =
  | { op: 'add'; association: Association }
  | { op: 'repoint'; association: Association; previous: Association }
  | { op: 'remove'; association: Association };

/** What a caller sends: the journal's shape without `repoint`. */
type AssociationEdit = Exclude<AssociationChange, { op: 'repoint' }>;
```

**`associations` is the field with no counterpart on the feed, and it is shaped for this tier rather than borrowed from that one.** [A frame](./events.md#the-event-shape) carries two flat lists of what is true now, which is the right answer to "what just happened" and the wrong one to "what did it happen to": a list of prior states beside a list of current ones has no join key, and `(kind, label)` is not identity — one record holds two `cover` attachments for different files. So the journal carries the prior state **on the element that displaced it**, and every inverse is local to one edit.

- **`add`** — an association the record did not hold under this identity.
- **`repoint`** — an `add` that landed on an identity already there, overwriting its annotation in place. `previous` is the only durable record of the `attachmentRecordId` it discarded. See [Attachments § Naming the upload a reference came from](./attachments.md#naming-the-upload-a-reference-came-from). A `repoint` is recorded, never requested: a caller sends `AssociationEdit`, the same shape without it.
- **`remove`** — a removal. `association` is the element that was removed, **in full**, annotation included, which is what makes a removal as undoable as a re-point. A frame names identity only here, because a notification reports what is current; a log whose whole argument is prior state does not.

`ops` still carries `associate`/`dissociate` — `associate` when any **data** element is an `add` or a `repoint`, `dissociate` when any is a `remove` — so the coarse branch reads the same on an entry as on a frame. An authority element's move is `reshare` instead, derived from the same delta so the op and the edits beneath it cannot disagree.

**An association list holds distinct identities**, so no entry ever names one identity twice. That is enforced where every other list rule is, in the invariant layer: a list naming one identity twice describes a state no store can hold, and is refused rather than collapsed. See [Data model § Associations](./data-model.md#associations).

### The inverse

Undoing one entry's association changes is at most two calls, one per [aspect](./access-control.md#permissions-and-associations-are-separate-aspects), passing each element's inverse to `editAssociations()` / `editAccess()`:

```ts
import { isAuthorityAssociation } from '@haverstack/core';

const inverse = (change: AssociationChange): AssociationEdit =>
  change.op === 'add'
    ? { op: 'remove', association: change.association }
    : { op: 'add', association: change.op === 'repoint' ? change.previous : change.association };

const edits = (entry.associations ?? []).map(inverse);
const data = edits.filter((e) => !isAuthorityAssociation(e.association));
const authority = edits.filter((e) => isAuthorityAssociation(e.association));
if (data.length) await stack.editAssociations(recordId, data);
if (authority.length) await stack.editAccess(recordId, authority);
```

An entry's inverse is valid input as it stands: it names each identity once, and `repoint` never appears in it.

A `repoint` and a `remove` invert identically — putting an element back whether it was overwritten or taken away — and an `add` inverts to a `remove` of the same element. Nothing here asks which element of one list matched which element of another, which is the property the shape exists for. Which verb carries the inverse is the element's own [aspect](./access-control.md#permissions-and-associations-are-separate-aspects): authority and data share this list because they share a delta shape, and never share a call because they carry different authority.

Undoing a move and a listing transition is the same walk over one entry: `setParent(recordId, entry.previousParentId)` for a `reparent`, and the opposite `setUnlisted()` for an `unlist` or a `list`. Both undos are ordinary writes that append entries of their own — [nothing here rewrites the log](./versioning.md#restore-semantics), exactly as a restore never rewrites version history.

A permission element's delta rides in that same list, on the same terms as a tag's: the element in full, one tagged edit per element the write moved. Nothing else retains it — a snapshot carries no permissions — so the journal is where every **movement** of a Record's ACL is recorded, and [reading it](#reading-it) is gated accordingly: the mutate surface for the entry, reshare authority for its authority half. The set a Record was created holding is not among them: a `created` entry carries no association edits, because nothing was displaced and the set is readable off the Record itself. What the journal uniquely keeps is prior state, and a create has none.

## The entry set is the event set

**Every write that [emits](./events.md) appends exactly one entry, and no other write appends one** — so a no-op appends nothing, for the same reason it emits nothing, and an edit list that both adds and removes is one entry naming both `ops`. The journal and the feed report the same change; they differ in how long the answer is available.

It is one rule rather than two lists because the two halves are built from one object: `Stack` names a change once — its ops, its kind, its actor, what it moved — and hands the durable half to the adapter and the live half to the emitter. A verb cannot journal one thing and announce another, and the [purge exception](#a-purge-destroys-the-journal) below is a property of that object rather than a rule each call site remembers.

**`putAttachment()` over an adapter that writes bytes and metadata together is the one emission with no local entry**, exactly as [`APIAdapter` writes no snapshot](./versioning.md#snapshot-atomicity): the record was created on the far side, so the entry was appended there, in that same write. The division is the same one the whole adapter draws — a server is the only writer of its own durable tiers — and no adapter that stores records locally has a case like it.

## Ordering

**`seq` is dense from 1 per record, and is the entry's only ordering.** `at` is wall clock, and `version` stands still across every [no-bump write](./versioning.md#version-history), so neither orders the log alone. `seq` is therefore the count of a record's changes, where `version` counts only its recoverable states.

It is allocated by the adapter inside the appending write, from the log's own maximum — never computed by `Stack` from a value it read earlier. That is why the journal needs none of the collision healing [a snapshot needs](./versioning.md#snapshot-atomicity): no writer ever holds a `seq` it expects to still be free.

It is **not** the [change feed's `cursor`](./change-feed.md#frames), which is an opaque server-minted position over the whole stack, and no value may be carried from one to the other. `afterSeq` takes a `seq` and is exclusive: it reads the entries after the one named.

## Atomicity

**An entry lands in the same atomic write as the mutation it describes.** Adapters accept it as an option on every mutating method — the writes that never bump included, which take nothing else but `ifVersion` — and append it inside their own transaction, after the write, reading `version`, `typeId` and `parentId` off the row it produced. `Stack` supplies only the half the record cannot report afterwards. A crash cannot leave a change unjournaled, and a failed mutation leaves no entry.

## A purge destroys the journal

**The log _of_ the purged record.** Exactly as it destroys that record's version history. A log naming what a purged record held — its tags, its containers, who touched it — is precisely the residue [the erasure primitive](./versioning.md#deletion) exists to leave nothing of. So the journal never records a purge: the entry and the record go together, and `kind` has no `purged` value to write. Soft delete keeps it, because a tombstone is recoverable and its journal is part of what recovers it.

**Entries on _other_ records that name the purged id survive**, and are not cleaned up. A record that was moved out of the purged container, or that holds a relationship to it, or whose attachment reference was annotated with its id, carries that id in its own log — that is the other record's history, authored by its writer and gated on its own mutate surface. The purged id also stands in those records' live `parentId`s and association rows, which [Data model § Reparenting](./data-model.md#reparenting) already accepts as ordinary state at rest, so the entry discloses nothing the current state does not. Chasing it would mean a reverse index over every record's log, and rewriting entries would break the one property the tier rests on: an entry says what a write did, and nothing edits it afterwards.

A purged record's id is therefore a pointer to nothing, wherever it survives — which is also why a `remove` entry may keep an `attachmentRecordId` naming an `_attachment` record that has since been destroyed. What the erasure primitive destroys is the purged record's own content, history and log; it does not reach into what other records say.

## Reading it

- `stack.getJournal(recordId, { afterSeq?, limit? })` — the log, oldest first, since its reader tails it from the last `seq` it saw or replays it in the order it happened, and a backward cursor can only reach further into the past. See [Data model § List order](./data-model.md#list-order).

**A record that does not exist is `StackNotFoundError`, never an empty log.** A purged record is gone, so it is the same refusal.

`afterSeq` is a non-negative integer and `limit` a [positive one](./data-model.md#sorting-and-pagination), or absent; anything else is refused with `StackBadRequestError` before an adapter sees it. The window is checked rather than coerced because the two coercions available disagree: a negative `limit` read as a JavaScript slice drops the newest entry, and read as a SQL `LIMIT` removes the ceiling altogether. **Omitting `limit` reads the whole log, and no ceiling is imposed when it is omitted** — unlike a query, where a default page size is a kindness, a truncated journal is a wrong answer to the one caller who needs it, the one reconstructing an association's full history.

**Gated on the mutate surface, exactly as [history is](./versioning.md#history-access), and for the same reason.** A log of who changed what, gated on current read access, would make a record's past exactly as reachable as its present — the retroactivity that rule exists to prevent. An association label is content enough to matter: gaining read access today is not an entitlement to the trail of every tag the record has ever carried. A write-holder, the owner, or a creator passes; a plain reader gets `StackPermissionError`, the same answer `getVersions()` gives.

**The authority half is the resharer's.** Passing that gate buys a record's content history, which is not a route to its sharing graph: an entry's `reshare` op is served to everyone who passes, and the elements beneath it — the grantees a write added, re-pointed or removed — only to a requester who [may reshare the record](./access-control.md#the-write-bit-a-recoverability-trust-model). A write-holder who is neither owner nor creator therefore learns _that_ the ACL moved and not who it moved to, which is exactly what they can learn from the [feed](./events.md#the-event-shape). Asked of both identities, so a [delegated](./access-control.md#delegation-principal-and-subject) principal is no route to it either.

[The governance log](#the-governance-log) is the one read that crosses this gate, and it shows members whole entries.

The projection drops elements from an entry, never the entry: `seq` stays [dense](#ordering) for every reader, and an entry naming both halves still reports the data half in full. A reader who cannot see an authority element cannot [invert](#the-inverse) it either — but `editAccess()` would refuse them that write anyway, so the walk loses nothing it could have performed.

**Every adapter implements `getJournal()` — it is not an optional method.** An adapter with no journal to read refuses the call; it does not decline to have it. "Nothing changed" and "this stack does not remember" are not the same answer, and a caller reconstructing an association's history cannot tell them apart, so an empty log has to mean the first unconditionally. That is what makes [the wire endpoint](./wire-format.md#journal) mandatory rather than a capability a server advertises: the alternative spelling available to a server with no journal is an empty log, which is the one answer it must not give. A subscription is refused against a server advertising no feed because [a feed is a live connection](./change-feed.md#advertising-it) a client can be told up front it will not get; a log is a question with a wrong answer, so the endpoint is required of everyone instead.

**Reading it over the wire is paged; reading it locally is not.** A server may answer a page shorter than the `limit` asked for, and says so with a cursor — necessary, since omitting `limit` asks for an unbounded read. `APIAdapter.getJournal()` follows that cursor to the end, so the contract above holds identically whatever page size a server picks, and no caller has to know which adapter it is on. See [Wire format § Journal](./wire-format.md#journal).

## The governance log

**Members can read the governance changes made while they were members.** Roster changes and grants are power exercised over the people on [the stack's own roster](./identity.md#the-stacks-own-roster), and the [mutate-surface gate](#reading-it) keeps the journals recording them from those people. Opening those journals to readers would turn read access today into access to the past, and a view the admins curate would let the people making the changes choose what the people affected see. So one read crosses the gate, with contents fixed by rule:

- `stack.getGovernanceLog({ after?, limit? })` — a page of `{ recordId, entry }`, each `entry` a `RecordJournalEntry` exactly as `recordId`'s journal holds it.

**It is a view over journal entries, not a store.** It reads the journals of the Records below and writes nothing. Each entry landed [in the same atomic write](#atomicity) as its change and no `Stack` verb edits one, so an admin can neither make a governance change without its entry nor alter the entry afterwards.

**It never records reads.** Only writes append entries, so who read what, this log included, appears nowhere in it.

### What counts as a governance change

- **Every write to the designated roster**, the `_group` Record `_config.rosterId` names: its `member` and `admin` associations and any others, its content, its permissions, its parent, its listing, and its delete and undelete. That is its whole journal, from before it was designated too. A delete or undelete can only date from such a time, since [a designated roster cannot be deleted](./identity.md#the-stacks-own-roster).
- **Every write to a `_grant` whose grantee is the roster**, `{ kind: 'group', groupId: rosterId }` at either role, whether the grant is live, unlisted or soft-deleted. The grantee is read from the content the write found or left, so a grant edited to name someone else keeps the entries from while it named the roster, the edit included, and adds none after.
- **Every write to the roster's [charter](./charters.md)**, live, unlisted or soft-deleted. That is its whole journal, since a charter never moves to another Group.
- **Every change to `_config.rosterId`.** Other writes to `_config` are not governance changes.

Writes to other `_group` Records and their charters, and to grants naming anyone else, are not in it.

### Who sees which entries

**A member sees the entries from while they were a member.** A membership period runs while the reader's DID holds a `member` or `admin` association with an `entity` target on the designated roster, worked out from the roster's own journal, and the reader sees every entry that falls within one of theirs. The entry that adds them and the entry that removes them are both included. So nobody who joins sees what happened to people who had already left, and someone removed keeps the record of their own time but gets nothing after it.

- **The roster's own entries are placed by `seq`**, which orders them exactly. Entries on other Records are placed by `at`, both ends of the period included: `seq` orders nothing across Records.
- **A change of role is not a gap**, and neither is a soft delete of the roster. Deleting a Group [withdraws what it conveys](./identity.md#deleting-a-group-withdraws-it), but its associations stay, so changes made while it stood deleted are not hidden from its members.
- **Entries are whole, authority elements included.** Who was given access _is_ the governance change. This is a deliberate exception to [the rule that the authority half is the resharer's](#reading-it), and it holds only within this log: `getJournal()` on the same Record still refuses a member.
- **The owner acting alone sees every entry**, as an unscoped `Stack` does.

**It is asked of both identities.** Roster membership [never counts on the principal's side](./access-control.md#who-a-grant-reaches), so an app acting for a member, or for the owner, is refused with `StackPermissionError`, whether or not there is a roster. The owner's own software acting for a member sees what that member sees.

**With no roster designated the call is refused with `StackNotFoundError`**: there is no governance log, and an empty answer would say nothing had changed. Someone who was never on the roster gets that same refusal unless they can read the roster, and then gets `StackPermissionError`, by the [disclosure rule](./disclosure.md#which-refusal-a-record-answers-with).

**A `Stack` whose adapter has its own `getGovernanceLog()` asks that.** `APIAdapter` connects as a requester who may read neither `_config` nor these journals, so the server answers, at [`GET /governance`](./wire-format.md#governance-log), under the rules above.

### Order and paging

Entries come oldest first by `at`, ties broken by `recordId` and then `seq`. A page is `{ entries, cursor }`: `cursor` is opaque, `after` takes it to resume past the last entry of that page, and it is `null` when nothing follows. `limit` is a positive integer or absent, and omitting it reads to the end, as on [`getJournal()`](#reading-it). A bad `limit`, or a malformed `after`, is refused with `StackBadRequestError`.

**A server may answer a page shorter than `limit`; `getGovernanceLog()` does not.** `APIAdapter.getGovernanceLog()` follows the server's cursor until it has `limit` entries or reaches the end, so remote and local callers get the same answer. A cursor belongs to whichever side minted it, so over `APIAdapter` it is the server that judges `after`.

### What it does not audit

**The log audits admins acting through `Stack`, not the key holder or the host.** Anyone with [full-trust access](./access-control.md#the-write-bit-a-recoverability-trust-model) — the unscoped `Stack`, the adapter, the database file — can purge or rewrite what it reads. Purging a roster, a grant or a charter [destroys its entries](#a-purge-destroys-the-journal) with it, and the log does not say that it did.

Tamper evidence is a possible follow-up, and nothing here provides it: hash-chaining the log and having each member store the latest hash, for example, would let members detect a rewrite.

## Why this is not more duplication

A stack materializes a record's data in more places than `records`, and they divide cleanly in two. An index — a content index, a full-text index — can be dropped and regenerated; it costs disk and write amplification and nothing else, and it is never what a recovery path reads. A source of truth cannot be regenerated, so it owes the full treatment: an erasure path that reaches it, a permission gate of its own, and a retention story. `versions` and the journal are the two that cannot.

The journal is the cheaper of the two to carry, because it is **envelope-level**: `content` lives on a snapshot, and copying it here would make the journal the larger of the two stores for a recovery nobody asked for. A record's snapshot holds a full copy of its content per version, which is where a stack's history bytes actually are; an entry holds a verb, an actor and a delta.

Both grow with write volume and neither prunes itself. That is a policy question this spec does not answer for `versions`, and does not answer here either.
