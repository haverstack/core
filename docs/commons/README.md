# Haverstack Schema Commons

> **Status:** Draft. Staged in `haverstack/core` under `docs/commons/`; to be extracted
> into its own repository once it has users beyond this project. Per the project's
> [compatibility policy](../../CONTRIBUTING.md#backward-compatibility), a Draft type
> changes under its existing version only by
> [additive evolution](../spec/data-model.md#schema-drift-detection); anything else is a
> new version with a migration. Proposed types may change freely.

Namespaced types (`com.example.myapp/note@1`) give every app its own schema authority —
which is correct, but defaults to silos-within-the-stack. Portability of _bytes_ is
guaranteed by the stack; portability of _meaning_ is not. If a notes app and a
flashcards app each invent their own `note` type, the user's data moves between backends
freely but between apps not at all.

The Schema Commons is the social layer that closes that gap: a small set of well-known,
neutrally-governed types for the data shapes almost every personal app touches. When two
apps speak a commons type, "switch apps without export friction" is literally true — the
second app queries the first app's records and just works.

---

## The commons namespace

The namespace **`org.haverstack`** is reserved for commons types. Every type under it is
defined in this directory and governed by the process below — no app may mint types in
this namespace.

```
org.haverstack/note@1
org.haverstack/bookmark@1
org.haverstack/task@1
org.haverstack/contact@1
org.haverstack/article@1
org.haverstack/place@1
org.haverstack/page@1
org.haverstack/image@1
org.haverstack/post@1
org.haverstack/site@1
org.haverstack/poll@1
org.haverstack/vote@1
org.haverstack/message@1 (proposed — see below)
org.haverstack/event@1   (proposed)
org.haverstack/folder@1  (proposed)
```

Everything outside `org.haverstack` (and the `_`-prefixed system types, which belong to
the library) remains app territory, exactly as the spec defines: reverse-DNS namespace,
app author is the authority.

---

## Extending a commons type

**A commons record carries only the fields its type declares.** A record with an
undeclared content field is refused with a 422 at every depth, nested objects and array
elements included; it is not stored with the extra field for other apps to ignore. This
is the stack's rule for every type (see
[Undeclared content fields](../spec/data-model.md#undeclared-content-fields)): a typo
gets an error, and extending a type is always deliberate.

**The schema in each type's file here is the type.** Apps must register commons types
exactly as written. A modified copy under the same ID is schema drift and will
(correctly) trip the drift guard against other apps sharing the stack.

An app that needs more than a commons type declares has four ways to get it:

- **Propose the field upstream**, when other apps would want it too (see
  [Governance](#governance)). Additive optional fields land in place, so an accepted
  proposal reaches every app without a version bump.
- **Link a sidecar type**, when the data is specific to your app. Define your own type
  for it and link its record to the commons record with a
  `{ kind: 'relationship', label: '...', target: { kind: 'record', recordId } }`
  association. The commons record stays cleanly interoperable; the sidecar travels with
  it.
- **Define your own compatible type**, when your records are a richer version of the
  same thing. A type in your namespace that satisfies `isCompatible()` with the commons
  type declares whatever else it needs, and stays readable by apps that consume the
  commons shape.
- **Use an `open` container**, where the commons type declares one. The schema does not
  describe the inside of an `open` object or array, so any JSON can go there. Only a
  field the type itself declares `open` works this way, and no type in the initial set
  declares one.

---

## How apps use commons types

An app can take any of three postures. They suit different apps, and one app can take
different postures for different types.

1. **Write commons types natively.** If your app's core object _is_ a note, a bookmark,
   a task, or a contact, use the commons type as your storage type.
   - _Buys:_ interop with every other commons-speaking app for free, including those
     that filter by exact `typeId`.
   - _Costs:_ the schema is not yours to change. Anything it doesn't declare takes one
     of the paths [above](#extending-a-commons-type).
2. **Design for read-compatibility.** If your domain type is richer than the commons
   type but shares its heart, define your own type such that it satisfies
   `isCompatible(yourSchema, commonsSchema)` — i.e. it carries the commons type's
   required fields with matching kinds. Each type file documents its **read-compat
   core** — the minimal shape consumers should code against. A core declares its arrays'
   element fields too, since `isCompatible()` reads an array through its `items`: a
   compatible type promises every field a consumer reads, at any depth.
   - _Buys:_ control of your own schema and its versions, while other apps that consume
     via `isCompatible()` can read your records even though they've never heard of your
     type.
   - _Costs:_ apps that filter by the commons `typeId` don't see your records, and
     compatibility covers reading only: an app that writes your records has to satisfy
     your full schema. Your type has to keep the core's fields required as it evolves.
3. **Migrate in later.** An existing app with its own type can pass `Stack.open()` a
   migration into the commons type when ready and commit it with `migrateAll()` — a
   migration path may cross type families (see
   [Type migrations](../spec/data-model.md#type-migrations)). An app the owner doesn't
   run asks for the move in its manifest: the commons type in `types`, so that installing
   defines it, a `migratesInto` entry naming its family and the commons version, and
   requests for `update-any` on its own family and `create` on the commons one. Once the
   owner approves, it runs
   `migrateAll(MyNoteV1.baseId, { sweep: 'listed' })` itself (see
   [Migrating into a family the app doesn't own](../spec/apps.md#migrating-into-a-family-the-app-doesnt-own)).
   - _Buys:_ you can ship on your own schema now and take up native interop when it
     suits you.
   - _Costs:_ a migration to write, and a place to find for each field the commons type
     doesn't declare. It is a one-time cost paid by the app author, not a per-user
     export ritual. Until it runs, your records have only the reach your own type gives
     them.

Consumers should filter by exact `typeId` when they need commons semantics, and use
`isCompatible()` with the read-compat core when they want maximum reach.

---

## Design rules for commons types

Distilled from the project's design decisions of record; proposals are evaluated against
these.

1. **Minimal required core.** A field is `required` only if the type is meaningless
   without it (`note.text`, `bookmark.url`, `task.title`, `contact.name`). Everything
   else is optional. The required core doubles as the read-compat contract, so every
   required field is a tax on compatibility.
2. **Additive evolution; bumps are rare and semantic.** New optional fields land in
   place at the current version. A version bump happens only when a field becomes
   required (with real backfill), changes meaning, or the shape restructures.
   Accumulating many optionals is the named smell that a consolidating bump is due.
3. **Properties, not perspectives.** Content fields describe the thing itself. Anything
   that is one app's or one user's _view_ of the record — pinned, starred, read/unread,
   sort order, UI state — is not commons content. Use tag associations or app sidecar
   types.
4. **Sortable fields are top-level scalars.** A content filter reaches nested paths
   and matches arrays element-wise, but only top-level scalars are indexed for sorting
   and as file references, and a nested path is an unindexed walk. Anything apps will
   plausibly sort or routinely filter on (`task.done`) stays at the top level.
5. **Use the native machinery, don't duplicate it in content.** Tags are tag
   associations, not a `tags: string[]` field. Cross-references are relationship
   associations or `parentId`, not bare ID strings in content. Files are attachment
   associations. Authorship is `createdBy`; timestamps are `createdAt`/`updatedAt` —
   never mirrored into content. The boundary runs the other way too: **associations
   point and mark; they never carry data.** Anything that needs validation, migration,
   or patching lives in content, where the schema machinery can see it — which is why
   there is no text-bearing association kind, and why a contact's phone numbers are
   labeled content entries rather than associations. One carve-out, for references
   rather than data: a **constitutive reference** — the record is _about_ exactly one
   target and is invalid without it — is a schema-required `record-ref`/`file-ref`
   content field (`vote.pollId`, `image.file`), so validation can enforce it and
   read-compat can see it. Organizational references — optional, heterogeneous,
   legitimately re-parentable — stay native (`parentId`, relationship associations);
   "no bare ID strings" still holds, since `record-ref` is a typed kind, not a string.
6. **Well-known association labels are part of the type.** Where a type has a
   conventional attachment or relationship (a contact's `avatar`, a bookmark's
   `snapshot`), the label is specified in the type file with the same authority as a
   schema field.
7. **String vocabularies over booleans-in-waiting.** Where a field has a small open set
   of values (`note.format`), the type file specifies the well-known values, what
   absence means, and how an unknown value is read. Readers read the record rather
   than reject it, so the vocabulary can grow additively. **An unknown value is read
   with the least interpretation**: an unknown `note.format` shows the text as written
   (`"plain"`), an unknown `page.collection.order` asks for no particular order, an
   unknown `poll.method` computes no result, and an unknown contact label is shown as
   written.

---

## Cross-type conventions

Some semantics belong to no single type. These association labels carry commons
authority on **any** record, of any type. Relationship labels are orthogonal to the
target arm they ride on: a label says what the reference _means_, a target says which
identifier space it lives in, and every label below works with any arm that makes
sense for it.

- **`location`** —
  `{ kind: 'relationship', label: 'location', target: { kind: 'record', recordId: <place> } }`
  points at a [`place`](./place.md) record: the geotagged photo, the note written at a
  café, the check-in. Apps that understand places understand every located record for
  free, whatever its type.
- **`embed`** — `{ kind: 'attachment', label: 'embed', fileId }` marks a file referenced
  from a record's body text (`note`, `article`, `page`, `message`). How the body refers
  to the embed is app territory in v1; a commons syntax is an expected follow-up
  proposal.
- **`series`** —
  `{ kind: 'relationship', label: 'series', target: { kind: 'record', recordId } }`
  groups records that are occurrences of one recurring thing (materialized
  [`event`](./event.md) occurrences are the motivating case). Reserved now so recurrence
  proposals build on it rather than around it.
- **`author`** — attributes any record to a person the stack knows. Two forms, and the
  target arm is what distinguishes them: an `entity` target
  (`{ kind: 'entity', entityId: <DID> }`) names the identity itself, while a `record`
  target pointing at a [`contact`](./contact.md) or `_entity` record names your card
  about them. Complements, never replaces, a displayed-byline string like
  `article.author`: the string is what the work says about itself (a property, faithful
  to the work as published); the association is what _you_ know about the world.
  Multiple `author` associations express co-authorship. Prior art: ActivityStreams
  `attributedTo`.
- **`alias`** —
  `{ kind: 'relationship', label: 'alias', target: { kind: 'external', ns, id } }` on an
  `_entity` record records that this identity is also known by that identifier
  elsewhere: `{ ns: 'atproto', id: 'did:plc:…' }`,
  `{ ns: 'activitypub', id: <actor URL> }`, `{ ns: 'email', id: 'alice@example.com' }`.
  It is the resolution primitive — an inbound record whose author arrives as a foreign
  identifier is matched back to a known entity with one indexed `relatedTo` query —
  which is why it is an association and not a content field: a nested content path is an
  unindexed walk, so the same list inside `_entity.content` would scan every entity
  record. Machine identifiers only; a person's own words about someone belong on a
  `contact`.
- **`syndicated-to`** —
  `{ kind: 'relationship', label: 'syndicated-to', target: { kind: 'external', ns, id } }`
  records that a copy of this record was published elsewhere. The canonical copy stays
  in the stack; a bridge publishes and stamps the copy's address here. Asking a
  namespace without an id ("everything already on ATProto") is the inventory query a
  syndication tool runs. Where a copy has a lifecycle of its own — retraction state, a
  remote content address, which account it went out from — that is a record of the
  bridge's own type, related back to this one; the label alone carries only the link.
- **`site`** —
  `{ kind: 'relationship', label: 'site', target: { kind: 'record', recordId: <site> } }`
  on an `article`, `image`, `bookmark`, or `post` means that record is published on the
  named [`site`](./site.md). Multi-valued: two associations means the record is
  cross-posted to both sites. Structurally the same shape as `location` — a label
  pointing from any record at one commons type — and orthogonal to `page`'s own
  `parentId` containment, which fixes a page's single path rather than a record's
  publication. A collection root (`page.collection`) scoped under a `site` ancestor
  composes this into its query rather than storing site membership on the collection
  itself — see `page.md` and `site.md`.
- **`decided-by`** —
  `{ kind: 'relationship', label: 'decided-by', target: { kind: 'record', recordId: <poll> } }`
  means a [`poll`](./poll.md) is what settled this record: the event a scheduling poll
  picked, the task a group voted to take on. Provenance only: it confers
  nothing and gates no write.

Cross-type conventions are governed like fields: proposing one is proposing it for
every record in every stack, so the bar is correspondingly higher.

---

## Governance

Lightweight by design, sized for a project with one maintainer and zero budget. The
process is the point — it makes "neutrally governed" true from day one — but it must
never be heavier than the work it governs.

**Proposing a new type or field.** Open an issue on `haverstack/core` titled
`Commons: <proposal>` covering:

- **Motivation** — what interop becomes possible; which real app or demo intends to
  write it. Proposals without a concrete intended writer are parked, not rejected.
- **Schema** — full `TypeSchema` for new types; the new field for additions.
- **Semantics** — meaning of each field, defaults on absence, well-known association
  labels.
- **Prior art** — the shape this data takes elsewhere (vCard, iCalendar, Netscape
  bookmarks, todo.txt, ATProto lexicons…). We steal proven shapes; we don't invent.
- **Evaluation against the design rules above.**

Discussion happens on the issue; the accepted result is a PR to this directory. A type
file states what the type is and why, never how it got there — the reasoning behind a
decision lives in the section it shaped, and its history lives in git.

**Changing an existing type.** Additive optional fields follow the same process and land
in place. Anything that would bump a version is an `RFC:` issue, per the project's
convention — expected to be rare enough that each one is an event.

**Authority.** The project maintainer is the final arbiter. This is a bootstrapping
posture, not a constitution: when multiple independent apps ship commons types, the
people maintaining those apps are the natural successor body, and this section should be
rewritten by and for them.

---

## The initial set

Three clusters. The **personal-data cluster** covers the shapes nearly every personal
app re-invents first. The **publishing cluster** covers the personal-web shapes (its
note/article boundary is the IndieWeb's post-type-discovery rule: a note is an entry
without a name, an article is an entry with one) plus `post`, the broadcast-speech
counterpart to `article`'s published-artifact contract. The **group cluster** covers the
small-group workspace — the Basecamp shape: message board, shared calendar, decisions,
shared drive — built on collaborative group stacks (`_group` with `stackUrl`), where
`createdBy`-as-author and per-type grants do the heavy lifting. Pairs across the set
make the interop story demonstrable: notes ↔ flashcards, bookmarks ↔ read-later,
articles and pages ↔ any site generator, polls ↔ calendar (a scheduling poll's winning
slot becomes an event).

Four types carry free-form text and are distinguished by **social contract, not
shape** — notes are kept, messages are sent, articles are published, posts are
broadcast. [Choosing a text type](./text-types.md) is the decision guide, with worked
examples (comments on a blog post are messages; private marginalia are notes).

| Type                        | File                           | Status   | Read-compat core          |
| --------------------------- | ------------------------------ | -------- | ------------------------- |
| `org.haverstack/note@1`     | [`note.md`](./note.md)         | Draft    | `{ text }`                |
| `org.haverstack/bookmark@1` | [`bookmark.md`](./bookmark.md) | Draft    | `{ url }`                 |
| `org.haverstack/task@1`     | [`task.md`](./task.md)         | Draft    | `{ title, done }`         |
| `org.haverstack/contact@1`  | [`contact.md`](./contact.md)   | Draft    | `{ name }`                |
| `org.haverstack/article@1`  | [`article.md`](./article.md)   | Draft    | `{ title, text }`         |
| `org.haverstack/place@1`    | [`place.md`](./place.md)       | Draft    | `{ latitude, longitude }` |
| `org.haverstack/page@1`     | [`page.md`](./page.md)         | Draft    | `{ slug, text }`          |
| `org.haverstack/image@1`    | [`image.md`](./image.md)       | Draft    | `{ file }`                |
| `org.haverstack/post@1`     | [`post.md`](./post.md)         | Draft    | `{ text }`                |
| `org.haverstack/site@1`     | [`site.md`](./site.md)         | Draft    | `{ title, baseUrl }`      |
| `org.haverstack/poll@1`     | [`poll.md`](./poll.md)         | Draft    | `{ question, options }`   |
| `org.haverstack/vote@1`     | [`poll.md`](./poll.md)         | Draft    | `{ pollId, choices }`     |
| `org.haverstack/message@1`  | [`message.md`](./message.md)   | Proposed | `{ text }`                |
| `org.haverstack/event@1`    | [`event.md`](./event.md)       | Proposed | `{ title, startsAt }`     |
| `org.haverstack/folder@1`   | [`folder.md`](./folder.md)     | Proposed | `{ name }`                |

**Statuses.** _Draft_: settled enough to build against and to keep data in. The schema
changes under its existing version only by
[additive evolution](../spec/data-model.md#schema-drift-detection); anything else is a
new version with a migration. _Staged_: design recorded, registration blocked on a
named implementation dependency, so a required field is schema-enforced rather than
convention-only from day one. No type currently holds this status. _Proposed_: design
recorded to fix intent, docs-only and free to change. Per the governance rule it stays
parked until a concrete intended writer exists — each group-cluster type graduates when
a group-tools app or demo intends to write it, building on the grant/group primitives
(`_group`, type-level grants) documented in the identity and access-control specs.

Deliberately absent from the initial set: recurrence rules (see `event`: occurrences are
materialized in @1), `file`/`document` (a first-class `file` type is expected to follow
`image`'s pattern; until a real writer needs it, a record plus attachment covers it), and
`checkin` (subsumed by the `location` cross-type convention plus any record).

---

## Tooling

[`@haverstack/commons`](../../packages/commons) exports the canonical schemas for
every Draft-status type as constants and a `defineCommonsTypes(stack, [...])` helper,
so registering a type exactly as written is a one-liner and the transcription drift
the governance process exists to prevent is structurally impossible. Each constant is
a [type handle](../spec/data-model.md#type-handles), so reads and writes through it
are typed from the same schema. Apps should
depend on the package rather than transcribing a fenced code block from this
directory. These files are the design record: rationale, conventions, and read-compat
cores live here, and the package's constants are kept in lockstep with them. Proposed
types (not yet Draft) are docs-only and stay out of the package until they graduate.
