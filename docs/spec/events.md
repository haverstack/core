# Change events

Apps observe record changes by subscribing, rather than by polling `query()`. A subscription reports **that** something changed; `query()` and `get()` report **what** it now is.

This section is the model and the local API. Its wire encoding — discovery, `GET /changes`, the frames and the obligations that fall on a server — is [Change feed](./change-feed.md).

**A change event announces that something changed; a version records what a rollback could put back.** The two usually coincide — every mutation that bumps `version` and snapshots prior state emits exactly one event. Where they part, it is because the feed asks the broader question. Purge emits and ends the record's stream while snapshotting nothing: there is no prior state to keep once the record is destroyed, but a subscriber still has to learn it is gone. Association and permission edits, a move and a listing transition all emit without bumping `version` or snapshotting: each is recoverable from [its journal entry](./journal.md), so none needs rollback history (see [Versioning § Version history](./versioning.md#version-history)), but a subscriber watching a tag, a roster or a container still has to hear that it moved.

Two things follow immediately:

- **The event set is closed.** These writes emit and no others: create, purge, every endpoint that bumps `version`, and every [no-bump write](./versioning.md#version-history) — parent, listing, association and permission. A server has nothing to decide for itself about which verbs are reportable.
- **A no-op mutation emits nothing.** What decides is `ops`, not `version`. Re-adding an association the record already holds, setting a deep-equal permission set, or deleting an already-deleted record produces no `ops` at all, and no `ops` means no event. A subscriber never sees a phantom change.

## What a feed is not

**A feed is a change notification, not a replication log.** It answers "something you can read changed"; it does not promise that a subscriber can reconstruct stack state from events alone. Three things make the stronger promise unavailable at this price:

- Permission changes move records into and out of a subscriber's view, and a revocation is deliberately invisible (see [Known limitations](#known-limitations)).
- Purge destroys history, so no reconcile-by-query can discover it afterwards.
- History is gated on the mutate surface rather than read access, so a stream rich enough to replay would route around [History access](./versioning.md#history-access).

So the pattern is **notify-then-reconcile**: the feed says _when_ to run a `query()`, and the query — already permission-filtered, already paginated — says _what_.

**A feed is also not a history, and widening it into one is not the way to get one.** Replaying a stored feed from the beginning would have to decide readability against an ACL that has moved on since — the retroactive exposure [history access](./versioning.md#history-access) is gated on the mutate surface to prevent — and would go on naming records a purge destroyed, which is the [one thing a purged frame is shaped to avoid](#purged-records-carry-nothing). The durable question is answered a tier down, by [the change journal](./journal.md), which is gated and erased like the history it sits beside.

## The event shape

```ts
type ChangeKind = 'created' | 'changed' | 'removed' | 'purged';

type ChangeOp =
  | 'create'
  | 'patch'
  | 'associate'
  | 'dissociate'
  | 'reshare'
  | 'migrate'
  | 'restore'
  | 'delete'
  | 'undelete'
  | 'purge'
  | 'unlist'
  | 'list'
  | 'reparent';

type RecordChange = {
  kind: ChangeKind;
  ops: ChangeOp[]; // non-empty; one entry per aspect this change moved
  recordId: RecordId;
  typeId: TypeId; // as stored at the moment of the change
  version: number; // the version this change produced; unchanged on every no-bump write
  updatedAt: Date; // as persisted by this change; unchanged on every no-bump write
  parentId?: RecordId;
  actor?: ChangeActor;
  associationsAdded?: DataAssociation[]; // present when `ops` includes `associate`
  associationsRemoved?: DataAssociation[]; // present when `ops` includes `dissociate`
  record?: StackRecord;
  cursor?: string; // resume cursor, on a resumable feed only
};
```

`kind` and `ops` map deterministically:

| `kind`    | `ops`                                                                                               |
| --------- | --------------------------------------------------------------------------------------------------- |
| `created` | `create`                                                                                            |
| `changed` | `patch`, `associate`, `dissociate`, `reshare`, `migrate`, `restore`, `undelete`, `list`, `reparent` |
| `removed` | `delete` (soft), `unlist`                                                                           |
| `purged`  | `purge`                                                                                             |

**Two discriminators at different altitudes, not per-verb events.** `kind` is the coarse branch every consumer must make, and it is closed at four values: a subscriber that handles exactly `created`/`changed`/`removed`/`purged` is _correct_, not merely adequate. `changed` is an **upsert** signal, never "you have seen this before" — a subscriber can receive `changed` for a record it has never seen, because gaining access arrives that way. `kind` names what a subscriber should do with a copy it holds — `created` and `changed` upsert it, `removed` drops it, `purged` drops it and expects nothing left behind — and `ops` names why. `removed` covers both a soft delete and an unlist, so a handler that must tell a tombstone from an unlisted record reads `ops` (or `record.deletedAt`). `ops` is the precise verb list, for audit logs and sync engines that care whether a permission change or a content edit produced this change.

**Every op is a verb, named after the call that produced it:**

| op                        | produced by                                                                       |
| ------------------------- | --------------------------------------------------------------------------------- |
| `patch`                   | `patchContent()`                                                                  |
| `reparent`                | `setParent()`                                                                     |
| `unlist`, `list`          | `setUnlisted(id, true)`, `setUnlisted(id, false)`                                 |
| `associate`, `dissociate` | `editAssociations()`/`setAssociations()`, for what it added and what it removed   |
| `reshare`                 | `editAccess()`/`setAccess()`                                                      |
| `purge`                   | `delete(id, { purge: true })`, which is also where `kind: 'purged'` gets its name |

`delete`, `undelete`, `migrate`, `restore` and `create` share their method's name, and `delete` is the soft delete. One word means one thing everywhere it appears: the option you pass, the op in `ops`, the entry in [the journal](./journal.md#the-entry) and the `kind`.

**`ops` is a list because one association write can both add and remove.** A swap of one association for another reports `['associate', 'dissociate']`, derived by comparing the record against its own prior state, never from the shape of the request. A caller that names an element without changing it is not reported as changing it. The list is unordered, carries no duplicates, and is never empty: a call that changes nothing produces no event.

Every other op is emitted **alone**, since [each write verb moves one aspect](./data-model.md#mutations): `create`, `delete`, `undelete`, `purge`, `migrate` and `restore` each name a whole-record transition and never share a frame, however much they moved. So a multi-entry `ops` is always an association write that both adds and removes, and `restore` remains one op because it settles content and its type alone — containment, listing and associations are left where they stand, so there is nothing of theirs for `restore` to bundle. See [Versioning § Restore semantics](./versioning.md#restore-semantics).

**`associationsAdded`/`associationsRemoved` are the live report of what an `editAssociations()`/`setAssociations()` call moved** — associations are never snapshotted (see [Versioning § Version history](./versioning.md#version-history)), so the durable record of the same delta is [the change journal](./journal.md), which a subscriber who missed the frame reads instead. Both report only what is true **now**, the same convention every other field on this type follows:

- `associationsAdded` is each association as it now stands, current annotation included. A re-point (a new `attachmentRecordId` on an association the record already held) surfaces here under its new value; the value it replaced is not on this frame or any other, because a frame reports what is current — the journal's [`repoint`](./journal.md#the-entry) is what keeps it.
- `associationsRemoved` is identity only — `kind` and `label`, plus `fileId` for an attachment — never the annotation a removed association carried. An attachment's `attachmentRecordId` is not repeated on removal, the same way a `purged` frame never carries the content it destroyed: the field names what happened, not a payload that is no longer current. The journal's [`remove`](./journal.md#the-entry) keeps the annotation, because putting an association back is exactly what that tier is read for.

Neither list is ever present on an op other than `associate`/`dissociate`, and a swap of one association for another (`ops: ['associate', 'dissociate']`), through either verb, carries both — the tag added in `associationsAdded`, the tag it replaced in `associationsRemoved`.

**Both lists carry associations alone.** Permission elements share the delta shape in [the journal](./journal.md#the-entry), and are kept off these two fields deliberately: `reshare` is the op that announces an ACL move, so a subscriber watching tags is never handed the stack's sharing graph as a side effect. The op is derived from that same computed delta rather than decided beside it, so the op and the journal entry cannot disagree — and a subscriber learns an ACL moved without inspecting a delta at all. What it moved _to_ is on the record, for a subscriber who may read it.

**Both lists are derived from the [journal's tagged list](./journal.md#the-entry), not computed beside it.** One write names what it moved once; the durable half takes that list as it stands and the frame is flattened out of it. So a frame can never report an edit an entry doesn't, and the two shapes are a difference in what each tier is read for rather than two comparisons that might disagree.

**`kind` follows from `ops`.** `unlist` is `removed`, because a subscriber holding the record still has to drop it and an `upsert` would leave a stale copy behind. `list`, `patch`, `reshare`, `reparent`, `associate` and `dissociate` are all `changed`, and no op that maps to `created` or `purged` can appear beside another.

**One event shape, not one event per verb.** A subscriber wiring named events (`record:create`, `record:update`, `record:delete`) would silently miss every verb it didn't name, and the bug would stay invisible until an index drifted from the records it describes.

**`record` is shared, and a handler must not mutate it.** One emission is delivered to every subscription, and they receive the same record object rather than a copy each — copying per subscriber would cost every consumer for a defect none of them have. A handler that needs to alter what it received copies first; mutating in place corrupts what the other subscribers on that stack see.

**The stub is the contract; the record body is an optional payload.** A subscriber is guaranteed identity, type, version, `parentId` and `actor` — enough to route an event without a fetch. `record` is present when the emitter has it and the subscriber asked for it (`includeRecords`), absent otherwise, and never required for correctness. A subscriber needing guaranteed-current state re-reads; `record` is that read's cache and may already be stale when it is handled.

Permission-wise the two are equivalent: **a subscriber who may not read a record receives no event about it at all**, so there is no case where the envelope is deliverable and the body is not. The body is a bandwidth decision, not an access one.

## Attribution

**The envelope describes the change; the record describes the record.** `actor` is who performed the change, and it is the only identity the envelope carries — an [Actor](./data-model.md#actor), plus the app when there is one to name:

```ts
type ChangeActor = Actor & {
  appId?: AppId; // self-reported at create, never a trust input
};
```

The record's own provenance — `createdBy` and `appId` as stored — is deliberately **not** in the envelope. Those fields mean _author_, frozen at creation, and the envelope's one Actor is always this change's. A consumer that wants the record's fields asks for `record`, where they describe what they actually describe.

**`actor` is absent when unknown**, which means a write by an unscoped `Stack` — it has no requester to name. **Absent means unknown; it never means "the author"**, and a consumer must not substitute one for the other.

**Where it comes from.** For every mutation that bumps a version, the record carries it: `updatedBy` is stamped in the same write (see [Data model § Authorship and attribution](./data-model.md#authorship-and-attribution)), so reading them back after the write matches what was persisted by construction. **Purge and the no-bump verbs are the exceptions.** Purge destroys the record and bumps no version, so nothing is stamped and there is nothing left to read — a `purged` frame's actor comes from the request that performed the delete. That verb is owner-acting-alone and refuses delegation, so the actor there is always the owner, with no principal beside it. The no-bump writes — association and permission edits, a move, a listing transition — don't stamp `updatedBy` on the record either, but unlike purge they aren't owner-only, so their actor still has to reflect whoever actually made the call. It travels the same way a purge's does: read off the request rather than off the record, which in this case simply was never touched.

`appId` rides a `created` frame only. It is self-reported at create and never recorded per mutation, so on any later version the record's `appId` is the _creating_ app — record provenance, not this change's actor.

**Attribution is record-level, not history-grade.** [Prior state is excluded](#prior-state-is-not-in-the-envelope) because history is gated on the mutate surface while a feed's gate is plain `canRead`. That argument is about prior _content_ — the revision someone deliberately edited out. Knowing that a record changed, and who changed it, reveals nothing about what was removed; and identity is already record-level, since `createdBy` sits on the record where every reader sees it. "Who wrote version 7" is the same class of fact as "who wrote version 1".

## Purged records carry nothing

**A `purged` frame carries `kind`, `ops`, `recordId`, `typeId`, `version`, `updatedAt` and `actor` — nothing else.** No `parentId`, no record provenance, and `record` is never present, whatever the subscriber asked for.

Purge is the erasure primitive: it destroys the record and its version history, and the reason to reach for it over soft delete is that no trace should remain (see [Versioning § Deletion](./versioning.md#deletion)).

The hazard is not disclosure at emission, which is already bounded — a subscriber who cannot read a record receives no event, so anyone holding a purge frame was entitled to its author anyway. **The hazard is durability.** A frame naming the author would hand every subscriber a permanent, un-erasable note — "this DID had a record here, and it was destroyed" — written into their logs at the moment the stack finished erasing its own copy. The stack cannot un-emit. An erasure primitive that seeds durable records of what was erased defeats itself.

What follows is worth keeping deliberately: **a purge event tells you to forget something you already knew, and tells someone who never knew it nothing.** `recordId` is opaque, so a subscriber holding the record can evict it and one that never held it learns nothing it could act on.

Filtering is unaffected: the emitter holds the record it destroyed, so a subscription filtered by `parentId` or `createdBy` still receives exactly the purges that match. Those fields decide delivery without appearing in what is delivered.

## Soft-deleted records reach the feed as tombstones

A purge carries nothing because erasure must leave no trace. Soft delete is the gentler neighbour, and it gets the gentler rule: under `ScopedStack`, a frame whose record carries `deletedAt` delivers it [as `get()` returns it](./versioning.md#the-tombstone-is-literal) to the same subscriber: the tombstone, or the whole Record to the owner acting alone.

The reason is the one that governs the [unlisted exclusion](#the-unlisted-transition): a feed that served what `query()` and `get()` withhold would be a strictly better read channel than either, and the withholding would be decoration. A subscriber still learns everything the event exists to tell it — this record is deleted, drop your copy — which needs no body at all.

The projection keys on the record's `deletedAt`, not on the op, so it covers the `delete` transition and any later frame about a record that is still deleted, while an `unlist` frame — whose record stays fully readable — is untouched. Unscoped `Stack` subscribers receive the whole record, and so does the owner acting alone, who holds the same standing: that layer is trusted by definition and reaches every record by other means.

## Prior state is not in the envelope

There is no `previous`. Prior state is already a first-class, addressable thing: `getVersion(id, version - 1)`. Shipping it inside an event would route around [History access](./versioning.md#history-access), which gates history on the **mutate surface** precisely so that sharing a record after editing something out does not hand every current reader the pre-edit revision. A feed's gate is plain `canRead`, so putting `previous` in the envelope would make every reader a history reader, in the one code path nobody would think to audit. A consumer needing a diff holds the mutate surface, and fetches the version.

## Handlers

**Handlers never block, delay, or fail a write.**

- **The write is durable before any handler runs.** A handler cannot veto, amend, or roll back what it is being told about.
- **A throwing handler cannot fail the write**, because there is nothing left to fail. The error goes to the subscription's `onError`; with no `onError` it is rethrown asynchronously so that it surfaces as an unhandled error rather than vanishing. It never reaches the caller of `create()`/`patchContent()`.
- **Handlers are invoked after the adapter write resolves and before the mutating method's promise settles.** So `await stack.patchContent(...)` guarantees subscribers have been _notified_, and guarantees nothing about work they deferred.

**An `async` handler is permitted; it is simply not awaited.** The handler type is `(change: RecordChange) => void`, and a `void` return means the value is ignored, not that the function must be synchronous. Passing an `async` function is the normal way to defer work: it runs to its first `await`, yields, and the emitter moves on. What it does not buy is ordering or completion.

**What "never delays a write" does and does not promise.** It is a guarantee about the emitter: no handler's returned promise is awaited, so a subscriber cannot extend a write by deferring work. It is not a guarantee against a handler's _synchronous_ body. Handlers run inline on the caller's thread, and a record adapter backed by `node:sqlite` has just run its write synchronously on that same thread ([Adapters § SQLite-backed adapters](./adapters.md#sqlite-backed-adapters)), so a handler doing heavy synchronous work extends that occupied window. Handlers should return promptly and defer anything substantial.

An indexer that must not miss a write does not get that from a blocking hook — it gets it from a resumable cursor and idempotent application. A blocking hook buys a world where every subscriber is a latency and failure dependency of every write.

A pre-commit _validation_ hook is a different feature, with permission-bypass hazards of its own, and is not part of this one.

## Where events come from

**`Stack` emits; adapters do not** — except to relay a feed that originates elsewhere. Emission lives in the invariant layer for the same reason validation, `_config` protection and ID rules do: every adapter inherits it and none can forget it. Local adapters implement nothing.

The one adapter-side hook is the inverse direction:

```ts
// StackRecordAdapter, optional
subscribeChanges?(
  opts: SubscribeOptions, // as below — Stack forwards every key
  handler: (change: RecordChange) => void,
): Promise<Unsubscribe>; // Unsubscribe = () => void, as below
```

An optional method checked for truthiness at the call site, per [Adapters § Adapter capabilities](./adapters.md#adapter-capabilities) — never a boolean in `capabilities`. Its presence says one thing: a relay can be opened. `APIAdapter` has it when the server [advertises a feed](./change-feed.md#advertising-it); local adapters never do.

**Whether a relay is needed is a separate fact, `writers`**, which every record adapter states: `'owner'` when this process is the only writer of the store's Records, `'shared'` when others write them too. It names the Records' writers alone, because a feed reports Records alone: a blob store with other writers leaves this stream whole, and is [the head's concern](./adapters.md#concurrency--storage-ownership) instead. Every local adapter says `'owner'` — [a stack's storage has exactly one owning process](./adapters.md#concurrency--storage-ownership), so there is no third party whose writes could be missed — and `APIAdapter` says `'shared'`, feed or no feed. `combineAdapters()` takes the record half's. **Resumption is meaningful only in the multi-writer topology.**

**A `'shared'` stack with no relay refuses `subscribe()`** with `StackBadRequestError`, before anything is sent. A stream of this process's own writes would pass for the whole while every change made elsewhere went unreported — [the failure that looks fine in testing](./change-feed.md#feed-implementation-checklist) — and a filter a server has not declared is refused the same way, rather than answered partly. The repair is a server that offers a feed, or polling `query()`.

**The relay takes the subscriber's own options.** A relay reports what it is told and decides nothing, so there is no option only a local emitter answers and no separate shape to keep in step. The subscriber's `onError` therefore hears two things on a relaying stack: its own handler throwing, and a connection the relay could not restore. `onReset` is the gap the latter leaves.

**One relay per subscription, carrying that subscription's filter.** The filter travels rather than being applied to what comes back, because `createdBy` and `parentId` are answerable only where the record is: the far end holds it, and this end never will. Sharing one relay across subscriptions would mean either re-deriving those filters locally without the record, or subscribing unfiltered and paying for every change on every subscription.

**A relayed frame is delivered as it arrives.** It was filtered and permission-checked by the emitter that produced it, against the record it held, and nothing here re-derives that decision — a `purged` frame in particular leaves nothing to decide with. It goes to the subscriber that opened the relay, never through the local emitter, which would hand every other subscriber a stream it did not ask for. Errors from a throwing handler route exactly as they do for a local event.

**A subscriber sees both streams, and duplicates are ordinary.** A local write emits here immediately and the far end echoes the same version back a round trip later. That is a duplicate, duplicates are legal, and the consumer's `(recordId, version, kind)` dedupe already absorbs it. Suppressing local emission whenever the adapter has a feed would make a subscriber's own writes invisible whenever the feed is down, which is when a UI most needs to reflect them.

**Every record emits, including the ones a query hides.** `_config` is [addressable only by ID](../spec.md#the-_config-record) and never returned by `query()`, but a change to it is a change like any other and reports as one — it is owner-only by permission and ungrantable, so the exclusion query() makes for addressability reasons is not a permission rule to mirror here. `_grant` and `_group` writes emit as ordinary record events too, which is load-bearing: they are what expires a cached authority decision (see [Permission scoping](#permission-scoping)).

**Records only, in v1.** An `_attachment@1` record _is_ a record, so attachment metadata rides the feed already; bare blob writes with no accompanying record emit nothing, as they are invisible to `query()` too. `defineType()` writes a type, not a record, and type events are deferred.

## Subscribing

```ts
type Unsubscribe = () => void;

type SubscribeOptions = {
  filter?: ChangeFilter;
  includeRecords?: boolean;
  since?: string; // resume cursor — the last `cursor` present on a delivered RecordChange
  onError?: (err: unknown) => void;
  onReset?: () => void;
};

// Every key means what it means on RecordFilter
type ChangeFilter = Pick<
  RecordFilter,
  'typeId' | 'baseId' | 'parentId' | 'createdBy' | 'includeUnlisted' // owner-only under ScopedStack — see Unlisted records
> & {
  kinds?: ChangeKind[];
};

interface StackClient {
  subscribe(handler: (change: RecordChange) => void, opts?: SubscribeOptions): Promise<Unsubscribe>;
}
```

- **It lives on `StackClient`**, so both `Stack` and `ScopedStack` implement it, and plugin code written against `StackClient` gets reactivity without learning the backend.
- **`subscribe()` is async and resolves when the subscription is live** — immediately for a local stack, after a server's ready signal for a remote one. This makes the no-gap startup pattern the natural one: `await subscribe()`, _then_ `query()` for initial state, and let the consumer's own version comparison absorb the overlap. A synchronous `subscribe()` would leave every remote consumer to discover that race alone.
- **It returns an unsubscribe function**, not `off(name, handler)`: handler identity is a bad key once closures are involved.
- **`ChangeFilter` is a subset of [`RecordFilter`](./data-model.md#filter), and every key means the same thing in both.** `typeId` is an exact match, `baseId` matches the whole family, and `createdBy` names the record's author — never the actor — with the same `subjectId` / `principalId` lists. The app that loads a set with `query()` and then follows it with `subscribe()` passes one value to both and sees the same records in each. A subscriber that wants to survive a type version bump says `baseId`, which is matched by family exactly as [grants are](./access-control.md#type-level-grants) — against each change's `typeId`, so it covers versions registered after the subscription opened.
- **Filtering is exact, not advisory.** A filtered subscription never receives an event outside its filter; a consumer that filters again is doing redundant work, not defensive work.
- **`onReset` is the one control signal an app must handle.** A reconnect that resumes cleanly is the adapter's business and the app never hears about it; `onReset` means a gap opened that resumption could not close, and reconciling by query is the repair — the same work as startup. It never fires on a local stack, which has one writing process and so no gap to open. Passing a `since` the far end refuses (a `resume: false` server, an expired cursor) fires it on the very first connection — that is a gap too, and the one an app most needs to hear about: the difference between "you are current" and "you are missing an unknown amount."
- **`since` resumes a subscription; it does not restart one.** It is forwarded to the adapter's `subscribeChanges()` unchanged — see [Where events come from](#where-events-come-from) — so it means something only where a relay exists. A stack with no relay has no third party whose writes could have been missed, and so no cursor it could ever have minted; passing `since` there throws `StackBadRequestError` rather than silently starting from the present, which would let the caller believe it resumed when it did not. `ScopedStack.subscribe()` refuses it for the same reason it refuses a relay outright — see [Permission scoping](#permission-scoping) — a scoped view never has a relay of its own to resume. A cursor outside the [framable charset](./change-feed.md#frames) is refused the same way and by the same layer, so a malformed one reports identically whatever adapter is underneath; the value is otherwise opaque, checked for whether it can be framed and never for what it means.

## Permission scoping

**A scoped feed is the events that scope may read, and nothing else.** The predicate is literally `canRead` applied per event — no second vocabulary, no feed-specific ACL. `ScopedStack.subscribe()` filters `Stack`'s stream, so scoping needs no adapter cooperation.

**The unlisted exclusion composes with `canRead` rather than replacing it, and is not a second ACL either.** It is the same boundary an unfiltered `query()` applies, asked again here so the feed can never deliver more than an equivalent `query()` would return — see [The unlisted transition](#the-unlisted-transition) below.

**A `'shared'` stack cannot be scoped at all** — [`asEntity()` refuses it](./access-control.md#enforcement-stackasentity) with `ScopeUnavailableError`, relay or none. `canRead` needs the record, and a relayed frame does not carry one — on a `purged` frame there is nothing left to fetch either. Neither answer available here is honest: delivering relayed frames would hand a narrower scope events it may not be entitled to, and delivering only local writes would silently drop every change made elsewhere, which is [the failure that looks fine in testing](./change-feed.md#feed-implementation-checklist). A relayed feed is already scoped by the session that opened it, so the way to scope one is to open it with the session you mean — a server does exactly that, subscribing unscoped at the storage owner it holds and fanning out per connection.

- **A record a subscriber cannot read produces no event**, not an empty or redacted one. Event existence is itself a disclosure — the same reasoning that keeps a count of the whole match off a [query result](./data-model.md#sorting-and-pagination).
- **A `purged` record is evaluated at mutation time**, on the record as it stood, because after the write there is nothing left to check.
- **The check fails closed.** A permission decision that cannot be made is not a yes: the event is dropped and the error goes to `onError`. A refused [delegation](./access-control.md#signed-delegations) refuses every later decision too, so it also ends the subscription.
- **Delivery is serialized per subscription.** The permission check is asynchronous, so without a queue two changes to one record could be decided out of order and delivered newest-first, breaking the ordering guarantee below.

**Authority is held per subscription, and expired by the stream itself.** `canRead` asks the requester's `read` [reach](./access-control.md#reach), built from its grants and rosters, and rebuilding it per event would be a `_grant` scan for every change the stack makes. A subscription therefore holds one [authority snapshot](./access-control.md#reach) for its life — the grants, the rosters, a session's delegation, the revoked CIDs, the succeeded DIDs, [the stack's own roster](./identity.md#the-stacks-own-roster) and the reach built from them — and clears the grants on a `_grant` event, the rosters on a `_group` or `_charter` event, the revoked CIDs on a `_revocation` event, the succeeded DIDs on a `_succession` event and the stack's own roster on a `_group`, `_charter` or `_config` event, each with the reach, _before_ that event is filtered, so a subscriber that cannot read the revocation still has its held snapshot expired by it.

**Events clear what Record writes move; the snapshot checks the rest itself.** `_grant`, `_group`, `_charter`, `_revocation`, `_succession` and `_config` writes are ordinary record mutations and reach the emitter like any other, so a change that altered one without emitting would strand every cached decision, and that invariant belongs to this section as much as to [Where events come from](#where-events-come-from). One input arrives with no event: the clock, which ends a delegation at its expiry and an admin's standing at the end of [their term](./charters.md#terms). Each delivery begins by dropping rosters a term has run out on and asking whether the session's delegation still holds, as each operation does, so expiry, revocation, [succession](./access-control.md#delegations-end-at-succession) and [removal from the stack's roster](./access-control.md#acting-as-the-owner) take effect at the next delivery. A delegation names its families, so defining a Type moves nothing it holds.

## The unlisted transition

An unlisted record that emits a change event to a default subscriber is not unlisted, so the feed excludes them the same way `query()` does — `includeUnlisted` opts a subscription back in, gated exactly as [`RecordFilter.includeUnlisted`](./unlisted.md#includeunlisted-is-owner-only) is. Since `unlistedAt` deliberately keeps `get()` working, an ID is sufficient to fetch; if `query()` excluded unlisted records but the feed did not, the feed would be a strictly better enumeration channel than the query it is supposed to match.

**Suppression is not total, or a default subscriber would keep a stale copy forever.** Soft delete is the model: `query()` hides a deleted record while the feed still emits `removed`, because that event is what tells a subscriber to drop its copy. The same reasoning governs every transition here:

| Transition                   | Emits to a default subscriber? | Why                                                                 |
| ---------------------------- | :----------------------------: | ------------------------------------------------------------------- |
| Created unlisted             |               No               | Nobody knew it existed; the announcement _is_ the disclosure        |
| Listed → unlisted (`unlist`) |            **Yes**             | Subscribers already know it and must drop it                        |
| Any change while unlisted    |               No               | The ongoing case the feature exists for                             |
| Unlisted → listed (`list`)   |            **Yes**             | The publish moment                                                  |
| Purge while unlisted         |               No               | Same reasoning as row 1 — nothing was ever announced to un-announce |

Only the second row needs special-casing. Every other row falls out of checking the record's **current** `unlistedAt` against the subscriber's `filter.includeUnlisted`, the same check `query()`'s default filter makes: a just-created or still-unlisted record's current state already excludes it, with no need to know which ops produced the event. The `unlist` transition is the one case where that check would give the wrong answer, because the record's post-change state is exactly what it is announcing — so the exclusion is asked of the **pre**-change state there, which is why `unlist` gets a dedicated op (mapped to `kind: 'removed'`, per [The event shape](#the-event-shape)) rather than reusing `reshare`'s pattern of one op for both directions.

**`list` needs no new semantics.** Kind `changed` is already an upsert a subscriber may never have seen before — the same case [gaining access](#known-limitations) already covers — so a record created silently, edited silently any number of times while unlisted, and finally relisted reaches a default subscriber as a single `changed` event it upserts as if seeing the record for the first time.

## The reparent transition

A `parentId` filter is answered by the record, not the envelope, so a record that moves between containers would otherwise be announced only to the container it arrived in — the departure would be silent, and a subscriber watching the origin would keep a record that is no longer there. A move is therefore matched against **both** sides of it: the record's post-change `parentId` for the destination, and the pre-change one for the origin. Same shape as the [`unlist` transition](#the-unlisted-transition), which likewise cannot be decided from the post-change record alone.

**`reparent` is the only op that moves a record**, and it is the only one matched this way. A frame carrying it is matched against both containers. Every frame without one leaves `parentId` where it was, so the two sides are the same container and the second match is a no-op — [a restore included](./versioning.md#restore-semantics), which settles content alone and therefore reaches only the container the record is already in. Undoing a move is a `reparent` of its own, and routes like the move it undoes.

**A frame carries only the destination.** `parentId` on a frame means what it means everywhere — the record's state at the moment of the change — and a subscriber tells the two cases apart by comparing it to the filter it subscribed with: equal is an arrival, unequal is a departure. Nothing more is needed, and adding a `previousParentId` to the wire would give every subscriber a second container's ID to reason about for the sake of a comparison they can already make.

**A move bumps no version**, so a `reparent` frame carries the `version` and `updatedAt` the record already had — the same stance an `associate` frame takes. A subscriber that treats a frame's `version` as a change counter will see it stand still across a move; [`seq` on the journal](./journal.md#ordering) is the number that counts every change. The same holds for `unlist` and `list`. See [Versioning § Version history](./versioning.md#version-history).

**Kind is `changed`, not `removed`.** `unlist` maps to `removed` because the record genuinely leaves the subscriber's view and must be dropped. A moved record is still there and still readable; only its container moved, and the same frame reaches the destination's subscribers, for whom "drop your copy" would be exactly wrong. A subscriber maintaining a list of one container's children therefore has to read `parentId` rather than treating every `changed` as an upsert — the one place where kind alone under-determines what to do, and the reason a filtered subscription is [guaranteed `parentId` in the stub](#the-event-shape).

A `parentId: null` filter (root records) participates on the same terms: a record moved to the root is an arrival there, and one moved off it a departure.

## The type-change transition

`typeId` and `baseId` filters are answered by the record, so a record whose type changes would otherwise be announced only to subscribers of the type it arrived at — a subscriber of the old type would keep a record that no longer matches its filter, and that its own `query()` no longer returns. A type change is therefore matched against **both** types, the pre-change one and the post-change one, on the same terms as [a move between containers](#the-reparent-transition).

**`migrate` and `restore` are the ops that can change a type.** A migration always names a new `typeId`, possibly in another family; a restore puts back the snapshot's `typeId`, which is the pre-migration one for a snapshot that predates a migration (see [Versioning § Restore semantics](./versioning.md#restore-semantics)). Either one that leaves the type where it was matches one type, as every other op does.

**A frame carries only the new type.** `typeId` on a frame is the record's type at the moment of the change, as everywhere, and a subscriber tells a departure from an arrival by comparing it to its filter — the same comparison a `reparent` frame asks for with `parentId`. Kind is `changed`: the record is still there and still readable.

## Delivery

- **At-least-once.** Duplicates are legal and expected. The dedupe key is `(recordId, version, kind)` — `kind` is in the key because a `changed` at v7 and a `purged` at v7 are different events about the same version.
- **Per record, order is guaranteed**, and it is `version` order, which a consumer can verify itself. Max-version-wins is a sound reducer.
- **Across records, no causal ordering is promised.** Core has no multi-record transaction, so there is nothing to be ordered _about_.
- **Nothing is silently skipped.** An emitter that cannot honor a resume cursor says so, rather than resuming from wherever it can.

`cursor` is an opaque resume token minted by a server, never computed with by a client — the same posture as query [pagination cursors](./data-model.md#sorting-and-pagination), and `since` takes one back. Ordering and durability are storage concerns, and local events carry no `cursor` at all. It is unrelated to [the journal's `seq`](./journal.md#ordering), a per-record integer.

## Known limitations

- **Losing access is invisible.** When a permission change revokes read access, the subscriber receives no event — they simply stop hearing about the record. There is no "removed from your view" signal, and adding one would disclose the revocation itself. A long-lived cache can therefore hold a record its holder may no longer read; consumers displaying shared data should revalidate on a schedule of their own.
- **Gaining access arrives as `changed`, not `created`.** Hence upsert semantics.
- **A restart against a local stack, or with no cursor held, is a full resync.** Local stacks have no `cursor` to have held. A restart against a stack that relays is not: persist the last `cursor` that was **present** — a relaying stack delivers its own local writes through the same handler, and those carry none, so a consumer that stores every change's `cursor` unconditionally erases its own cursor on its next write — pass it back as `since`, and let `(recordId, version, kind)` dedupe absorb whatever the resumed feed replays.
- **`migrateAll()` fans out.** One event per migrated record, with no batch frame — a sweep over thousands of records emits thousands of events. A scoped subscription serializes its permission checks, so a fan-out that outpaces them queues: pending events are held, with the record each describes, until their check runs.
- **A purge over the wire is announced twice, and deduped.** The verb answers with the record it destroyed, so a `Stack` driving a remote adapter emits its own `purged` frame exactly as it does for every other write, and the far end emits one too, which arrives through the relay a round trip later. `(recordId, version, kind)` absorbs the pair, the same way it absorbs a relayed copy of any other local write.
- **Purge is unreconcilable by query.** Nothing distinguishes "purged" from "never existed" afterwards, so a consumer that missed a `purged` event finds it only by enumerating.
- **`actor` can be absent, and a purge carries only an outline.** Absent means unknown — never the record's author, which is a different fact ([Attribution](#attribution)) — and a purged frame names neither author nor content ([Purged records carry nothing](#purged-records-carry-nothing)).
