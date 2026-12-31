# Access Control

Access control in a Stack has two complementary layers: **record-level permissions** (per-record sharing) and **type-level grants** (per-type delegation). `ScopedStack` enforces both; plain `Stack` is unscoped and performs no checks — correct for single-entity embedded use, where there's no requester distinct from the app itself.

Two questions next to this one have their own documents: whether a Record is _enumerable_, which is separate from who may read it, is [Unlisted records](./unlisted.md); and what a requester learns when either layer refuses them is [Refusals and disclosure](./disclosure.md).

## Refused at the write, and again at evaluation

`grantType()` and the access verbs are not the only ways authority-bearing state reaches storage. An unscoped `Stack`, a [copied stack](./portability.md#copying-a-stack), a server mapping a request body, an adapter write and a foreign server's response all produce permission elements and `_grant` Records that no helper vetted and no compiler saw.

So every rule below that decides reach is enforced twice: **refused at the write**, and **read as conferring nothing at evaluation**. A rule held only at the writing helper would hold only for what went through it, and what it was meant to refuse would instead store, answer 200, and deny forever — a share that looks like it worked and never did. Where a rule below says it is enforced "again at evaluation", this is what it means; the argument is not restated at each one.

Three consequences are general rather than per-rule:

- **Reach is never spelled by absence.** No dropped field widens anything — an absent grantee, an unknown `kind`, an empty `entityId` or `groupId` confers nothing rather than falling back to something wider.
- **An element or Record the evaluator does not recognize conveys nothing**, in either layer, whatever the rule at the write would have said about it.
- **A grant's target is checked on every `_grant` write, not only in `grantType()`.** `create()`, `patchContent()`, `commitMigration()` and `POST /records` all hold `baseId` to a bare family that is not a protected system type, next to the grantee check; a stored grant whose `baseId` carries an `@version` suffix confers nothing.

## Record-level permissions

All Records are **private by default** — readable only by the stack owner. The `permissions` field is absent or empty on private records; there is no explicit `private` permission value. Permissions represent _grants_ of access, not restrictions. Enforcement lives in `ScopedStack` (below), so every adapter inherits it; storage adapters read and write the field without consulting it, and it decides nothing on an unscoped `Stack`.

**A permission is an association.** It has element identity, so granting and revoking are a plain add and remove, and the same delta the association tier already computes describes it exactly. That is what lets a permission change be journalled like any other edge rather than snapshotted as a whole list — see [Journal § The entry](./journal.md#the-entry).

```ts
type GroupRole = 'member' | 'admin';

// The arms both layers share — a type-level grant's grantee widens this.
type Grantee =
  | { kind: 'entity'; entityId: string } // a DID
  | { kind: 'group'; groupId: string; role: GroupRole };

// Absence of permissions (empty or undefined) = private, owner only.
type PermissionAssociation = {
  kind: 'permission';
  label: 'read' | 'write';
  grantee: Grantee;
};

type AnyoneAssociation = {
  kind: 'anyone';
  label: 'read';
};
```

- **Bits are labels.** A grantee reaching a Record for reading and writing carries two elements, not one element with two booleans, so the element's identity carries its whole meaning and there is no "revoke by writing `false`" spelling.
- **`anyone` is its own kind.** It names no grantee and carries no bit beyond `read`, so it cannot be spelled as a `permission` whose grantee went missing. Reach to the world is affirmatively written; no dropped field produces it. `read` is correspondingly the whole of what the element can say: one labelled anything else is refused at the write, and **read as naming no reach** at evaluation — it conveys no read of its own, and does not stand in for the `read` a `write` element [needs beside it](#write-implies-read). Same posture the `permission` arm takes toward a grantee it does not recognize, [and for the same reason](#refused-at-the-write-and-again-at-evaluation).
- **`role` is required.** There is no "any member" default: `role: 'member'` is the wider set and `role: 'admin'` the narrower, matching the roster labels where admin implies member (see [Group](./identity.md#group)).
- **A permission's grantee is its own shape**, not a [`RelationshipTarget`](./data-model.md#relationship-targets), which has no role and no group arm. It is the same `Grantee` a [type-level grant](#type-level-grants) names, so one value reaches either layer.

Group permissions reference a `_group` Record by ID. The group may be a simple permission group or a collaborative group with its own stack — the permission model is the same either way.

**Permission resolution:**

- no elements — owner only
- `anyone` — any requester can read
- a `permission` whose grantee is an `entity` — compare its `entityId` to the requester's DID directly
- a `permission` whose grantee is a `group` — fetch the referenced `_group` Record; where it is live and in the family, walk its `relationship` associations to determine the requester's role, and the element is satisfied if `role: 'admin'` is set and the requester is an admin, or if `role: 'member'` is set and the requester is a member or admin

**Only a live `_group` Record carries a roster.** A `groupId` naming a Record outside the `_group` family, or one naming a soft-deleted Group, resolves to no role and the element confers nothing — the same rule [type-level grants](#type-level-grants) apply to a `group` grantee. Rosters are read from ordinary `relationship` associations, which any Record may carry: without the family check, an app modelling its own `member` or `admin` links (a project and the people on it, say) would turn every Record a permission was pointed at into an ACL, and a Record migrated out of `_group` would keep resolving after it stopped being a group. The tombstone check is the same rule at the other end of a Group's life: deleting a Group is how a Group is withdrawn, so one that stands deleted reaches nobody until it is undeleted — see [Identity § Deleting a Group withdraws it](./identity.md#deleting-a-group-withdraws-it). The `groupId` is still not format-checked, unlike a caller-named [`parentId`](./data-model.md#reparenting): it is read on the permission path rather than asserted on a write, and one that resolves to nothing simply denies.

Resolving a `_group` Record that lives in a different stack from the Record being accessed needs read access to that stack, which `ScopedStack` does not have — see [Known limitation](#known-limitation).

### Permissions and associations are separate aspects

A permission element has the shape of an association — identity, a delta, a journal entry — but it is stored apart from the data associations and written through verbs of its own, because it carries different authority.

- **A Record presents two fields.** `associations` holds tags, attachments and relationships; `permissions` holds `permission` and `anyone` elements. Each is stored by itself, so a predicate over one can never match an element of the other — a Record shared _with_ an entity is never found as a Record _related to_ it.
- **Two pairs of verbs.** `editAssociations()`/`setAssociations()` write the data set; `editAccess()`/`setAccess()` write the permission set, mirroring the type-level `grantType()`/`revokeType()`. A `permission` or `anyone` element given to an association verb — or a `tag`, `attachment` or `relationship` given to an access verb — is a `StackBadRequestError`, not a validation error: the caller named the wrong surface rather than a malformed value. The refusal lives in `Stack`, so [every writer is held to it](#refused-at-the-write-and-again-at-evaluation).
- **The association verbs are gated on the write bit; the access verbs on the reshare gate below.** An authority element reaching an association verb would let a write-holder grant themselves access, which is why the kinds are refused there rather than routed.
- **`editAccess()` is the spelling that survives two admins sharing one Record at once.** `setAccess()` replaces the whole set, so the later of two concurrent replacements drops what the earlier granted; two edits both land. Same concurrency shape as [`setAssociations()`](./data-model.md#mutations), for the same reason.

**The reshare gate is the verb's, not the delta's.** `editAccess()`, `setAccess()` and [`setUnlisted()`](./unlisted.md) ask reshare authority whether or not the call turns out to move anything: the gate is chosen before a record is in hand to compute a delta against, and reading one ungated to decide would answer whether a Record exists to a requester who may not read it. `setAccess(id, [])`, which names nothing, is refused to a write-holder like any other spelling.

Three things are therefore impossible for a write-holder, who cannot reshare: clearing the ACL, granting themselves a `permission` element, and revoking someone else's.

### The `write` bit: a recoverability trust model

Record-level `write` stays a single coarse bit — no per-verb fencing (`update` vs `associate` vs `delete`) at the record level. That's a deliberate scale decision: per-record sharing among a small, cohesive group doesn't call for maintained per-verb ACLs. What makes one bit safe is this:

> **Anything a write-holder does, the owner can undo.** Recoverability is the backstop, not per-verb precision.

| Verb, via a `write` element            | Reversible?                 | How                                                                                                                                                                                                                                             |
| -------------------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `patchContent`                         | Yes                         | Versioned — `restoreVersion()` undoes it                                                                                                                                                                                                        |
| `editAssociations` / `setAssociations` | Yes                         | Directly invertible — the journal entry carries every element moved in full, and the opposite edit reconstructs the prior state exactly, with no version history involved — see [Versioning § Version history](./versioning.md#version-history) |
| `setParent`                            | Yes                         | Directly invertible — the journal entry names where the Record came from, and the opposite call puts it back, with no version history involved — see [Versioning § Version history](./versioning.md#version-history)                            |
| `restoreVersion`                       | Yes                         | Update-shaped; itself creates a new, restorable version                                                                                                                                                                                         |
| `delete` (soft)                        | Yes                         | `undelete()` reverses it — the owner can always undelete, regardless of who deleted                                                                                                                                                             |
| Purge                                  | Never reachable via `write` | Owner-only, unconditionally — see below                                                                                                                                                                                                         |

Operations that sit outside the `write` bit entirely, regardless of grants:

- **Purge** is owner-only (see [Deletion](./versioning.md#deletion)) — it destroys the Record and its version history, so there's nothing left to undo. An irreversible verb has no place in a bit whose entire safety argument is recoverability.
- **Resharing — `editAccess()`, `setAccess()` and `setUnlisted()`** — is owner-or-creator-only, and like every mutation of an existing Record it [needs read](#write-implies-read) — asked at create time too, of the Record being made. A write-holder who is neither cannot change who else can access the Record — otherwise a `write` element would let its holder escalate to granting others access, defeating the point of scoping access in the first place. Same pattern as purge: a privilege-bearing operation stays outside the coarse bit. (`restoreVersion()` reinforces this from the other direction — it restores `content` and `typeId` and nothing else, so a content rollback can't silently change who has access, or a Record's roster, tags or listing state, either.)
- **`_group` Records** opt out of the write bit (and type-level grants) entirely, for every mutating verb including `editAccess()` and `setAccess()`. A Group's own `permissions`/grants govern who can _read_ it, not who can _manage_ it. See [Group](./identity.md#group) for the admin-or-owner rule that replaces it.

This is about the **served topology**: for `adapter-local`, direct adapter access is full trust and the permission model doesn't apply — `Stack` is unscoped by design. Record-level permissions exist for the requester on the far side of a server, who has no direct database access. For them, the `write` bit is the only fence, so what it permits has to hold up as a real policy surface — which is exactly why everything it reaches has to be undoable by the owner. [Trust model](./trust-model.md#what-access-control-defends-against) lists who the permission model holds against and who it doesn't.

### Write implies read

> **Mutation is never blind.** No grantee holds `write` on a Record it cannot read — a `read` for the same grantee beside it, or an `anyone` that already reaches everyone — and a Grant conveys a mutate action only alongside a read action of matching scope.

Recoverability is what makes one coarse bit safe, and undo means seeing prior content — so the mutate surface hands back the Record it wrote and opens the Record's whole [history](./versioning.md#history-access), which is retroactive and deliberately not time-sliced. A requester holding `write` with no `read` would therefore be refused by `get()` and `query()` while reading current _and_ every historical content through `patchContent()`, `getVersions()` and `restoreVersion()`. The ACL would say strictly less than it does. Both layers refuse the combination instead:

| Written                                                     | Refused because                                                      |
| ----------------------------------------------------------- | -------------------------------------------------------------------- |
| A `write` element with no `read` reaching the same grantee  | The write bit is inert without one, `entity` and `group` alike       |
| Revoking a `read`, or an `anyone`, while its `write` stands | The same rule, reached from the side where a removal blinds a writer |
| Grant `['update-any']`, `['delete-any']`                    | A `-any` verb needs `read-any` — read over the reach it can mutate   |
| Grant `['read-own', 'update-any']`                          | Scope mismatch: reading one's own is not reading what it may mutate  |
| Grant `['update-own']`, `['delete-own']`                    | A `-own` verb needs `read-own` or `read-any`                         |

Because the bits are separate elements, this is a **cross-element invariant**, not a check on one element: no element alone can tell whether a `write` means anything. It is asked of the permission set the write would _produce_, the same way the `_group` [at-least-one-admin check](./identity.md#group) reads its post-state — which is what makes `editAccess()` removing a `read` refusable while the matching `write` still stands.

**An `anyone` element satisfies it for every grantee.** A world-readable Record leaves no writer blind, so a second `read` naming the writer would withhold nothing and refusing the set would be friction, not safety.

The post-state reading is what keeps that honest from the other direction, and the rule it enforces is the same one: **no write lands in a set whose grantee cannot read it**, whichever verb produced the set. So withdrawing the `anyone` while a `write` it was covering stands is refused — through `editAccess()`, or by a `setAccess()` that keeps the write — while the spellings that drop the write in the same breath are ordinary writes: `setAccess(id, [])` makes the Record private in one call, and a set naming the writer's own `read` in place of the `anyone` swaps one for the other in one call. Nothing here asks the owner to unwind in a particular order; only the set a call would produce is asked about.

**`write` never implies `read`.** A caller grants both by naming both: one `editAccess()` adding `read` and `write` is one atomic write, and `write` alone is refused. The stored set holds exactly what was named — filling in `read` for the caller would leave a `read` behind when the `write` is revoked, would make removing that `read` refuse for an element the owner never wrote, and would have `setAccess()` store more than it was given. `editAccess()` also makes a downgrade (remove `write`, keep `read`) one atomic write.

`editAccess()`, `setAccess()`, `permissions` at create time, and `grantType()` reject these with `StackValidationError`, and [evaluation refuses them again](#refused-at-the-write-and-again-at-evaluation): a `write` element with no `read` beside it, or a Grant carrying mutation without read, confers nothing however it came to exist.

The invariant rests on history being gated on the mutate surface: it is [`getVersions()`/`getVersion()`](./versioning.md#history-access) sitting there, rather than on plain read, that makes "a write-holder can already see this Record" the fact the rule trades on.

**The read action must sit in the same `_grant` Record**, not merely somewhere in the grantee's set. A grant is revoked whole, at the granularity `grantType()` writes: a rule satisfied across two Records would let revoking the read one leave a mutate-without-read grant standing — arriving at exactly the configuration this rule refuses, without anyone having written it. Each grant is coherent on its own, so no revocation can produce an incoherent pair.

What this buys is an invariant the mutate gate already assumed: **anything that passes it can be read by the same requester.** `getVersions()`/`getVersion()` gate on the mutate surface precisely so that history isn't as public as the present, and this closes the reverse — the past never reaches a requester denied the present. The one deliberate exception is `_group`, which opts out of the write bit entirely: Group management is owner-or-admin (see [Group](./identity.md#group)), and an admin may mutate a Group — and read its history — without a read grant on `_group`. Roster standing, not a withheld read bit, is what carries it.

**Resharing reads the same way.** It mutates the Record's authority aspect, so the owner-or-creator rule is asked only of a requester who can read the Record. Authorship alone confers no read: a creator reaches their own Record through its permissions or a grant, `read-own` included, and once that lapses — a roster that conveyed it drops them, a grant is revoked — so does their standing to reshare. Otherwise a creator shut out of a Record could grant their way back in. An element naming them individually, written while they could read, is theirs and outlasts the roster. The owner always reads, and `_group` management is roster standing, as above.

**At create time the same rule is asked of the Record the create would make**: its creator, and a `_group`'s creator stamped as its first admin, but none of the authority the call is writing — neither the `permissions` nor a roster — since [no call can combine gates](#per-verb-gates). It gates `permissions` and `unlisted` alike, and refuses with `StackPermissionError`.

**Blind write is offered, and it is `create`.** Contribute-without-reading — a tip box, a contact form, comments held for moderation, an app filing telemetry — is a `create` grant with no read action, and that combination is deliberately left alone: writing a Record you cannot read back discloses nothing. The contributor can neither re-read their own submission nor enumerate the type; `query()` returns nothing to them and the owner sees everything in the box. `putAttachment()` follows the same gate, so a drop box can take files. Three edges are worth knowing before building one:

- **Anonymous requesters are always refused**, default grant or not, so a contributor needs a DID — cheap to mint client-side, and it becomes the Record's author. An open box (a default `create` grant) is an unauthenticated-adjacent surface in every way that matters for abuse; rate limiting is the server's business, not the permission model's.
- **Parenting into a container needs read on the container** — `parentId` is a reference, gated like any other, at creation and on a later move alike (see [Reference-creation gating](#reference-creation-gating)). Share the container Record with a `read` element and no `write` (it holds no submissions; each is its own private Record), or use no parent and correlate through a content field or tag.
- **The contributor keeps no sent copy.** That's the federated shape — a sender who wants one writes it to their own stack — not something the box can hand back.

What is _not_ offered is blind mutation of an existing Record. A content patch is defined over content the requester would not be able to see, `ifVersion` needs a version number that comes from a read, and the write bit's recoverability argument requires prior content by construction. A write-only surface is a total write; nothing in this model is one.

## Type-level grants

A Grant authorises one or more Entities to perform specific actions on Records of a given Type, without touching individual records — a `read-any` grant on `comment@1` makes all comments of that type readable by the grantee without setting `permissions` on each one. Grants are modeled as Records of the built-in system type `_grant`, making them queryable, versioned, and subject to the same lifecycle as any other Record.

```ts
type GrantContent = {
  baseId: BaseId; // The type family this grant covers — never a versioned TypeId
  actions: GrantAction[]; // Which actions are permitted
  grantee: GrantGrantee; // Who it reaches — required
};

type GrantGrantee =
  | Grantee // One DID, or a `_group` Record's roster at a role; a group never satisfies a delegated principal
  | { kind: 'authenticated' }; // Any authenticated entity

type GrantQuery = // What listTypeGrants() accepts
  | Exclude<GrantGrantee, { kind: 'group' }>
  | { kind: 'group'; groupId: string; role: GroupRole | 'any' };

type GrantAction =
  | 'create' // Create new records of this type
  | 'read-own' // Read records where record.createdBy.subjectId === requester
  | 'read-any' // Read all records of this type
  | 'update-own' // Update records where record.createdBy.subjectId === requester
  | 'update-any' // Update all records of this type
  | 'delete-own' // Delete records where record.createdBy.subjectId === requester
  | 'delete-any'; // Delete all records of this type
```

The grantee lives in `content.grantee`, not in `createdBy`. `createdBy` means "author" on every Record in the system, and a `_grant` Record is written by the stack owner through `grantType()` on an unscoped `Stack` — never by the entity or group it names. So "everything this entity authored" queries (`filter: { createdBy: { subjectId } }`) don't pick up grants that merely name that entity.

`Stack.grantType(baseId, { actions, grantee })` is the owner-facing helper for creating a grant record; `Stack.listTypeGrants(query?)` and `Stack.revokeType(baseId, { actions, grantee })` are the read/undo counterparts. Every type-level verb carries `Type` in its name and the record-level verbs carry `Access`, so a call site says which layer it touches. `baseId` is a bare family (`com.example/comment`). A versioned TypeId (`com.example/comment@1`) is refused with `StackValidationError` naming the family to pass instead, as is anything malformed: a grant reaches the whole family (see [What a grant covers](#what-a-grant-covers)), and accepting a version would leave a grant that reads as pinned to one version while covering them all. The shape mirrors the record-level verbs: `editAccess(id, edits)` names the subject first and carries the grantee inside each element, and so does `grantType()` — the type is the subject. A `grantee` is a `GrantGrantee` — the same union a stored grant carries, so the argument _is_ the grantee it writes. A `query` is a `GrantQuery`: the same union, widened by one listing-only value described below.

```ts
// Grant a specific entity permission to create comments and manage their own
await stack.grantType('com.example/comment', {
  actions: ['create', 'read-own', 'update-own', 'delete-own'],
  grantee: { kind: 'entity', entityId: 'bob-entity-id' },
});

// Grant a _group Record's roster — `member` reaches members and admins alike
await stack.grantType('com.example/comment', {
  actions: ['create', 'read-any'],
  grantee: { kind: 'group', groupId: 'editors-group-id', role: 'member' },
});

// Default grant — applies to any authenticated entity, and to no anonymous requester
await stack.grantType('com.example/comment', {
  actions: ['create', 'read-own'],
  grantee: { kind: 'authenticated' },
});

await stack.listTypeGrants(); // every grant record, any grantee
await stack.listTypeGrants({ kind: 'authenticated' }); // only default grants
await stack.listTypeGrants({ kind: 'entity', entityId: 'bob-entity-id' }); // grants naming Bob, grants naming a group he belongs to at a role he holds, plus every default grant — what currently applies to him
await stack.listTypeGrants({ kind: 'group', groupId: 'editors-group-id', role: 'member' }); // grants naming that exact group and role
await stack.listTypeGrants({ kind: 'group', groupId: 'editors-group-id', role: 'any' }); // every grant naming that group, whichever role

// The inverse of grantType(): soft-deletes the _grant record(s) matched by
// baseId, action set and grantee — the same granularity grantType()
// writes at. The grantee is matched whole, role included.
// Returns the grants it withdrew, as they stood. An empty array means
// nothing matched — a grant already withdrawn, or never written.
const withdrawn = await stack.revokeType('com.example/comment', {
  actions: ['create'],
  grantee: { kind: 'entity', entityId: 'bob-entity-id' },
});
await stack.revokeType('com.example/comment', {
  actions: ['create'],
  grantee: { kind: 'group', groupId: 'editors-group-id', role: 'member' },
});
```

### What a grant covers

- **No wildcard `baseId`**: there is no `*` or catch-all. Every grant is opt-in per type. Adding a new type never implicitly inherits existing grants — it starts default-deny.
- **Some system types can't be granted at all**: `grantType()` refuses `_grant`, `_config`, `_app`, `_install`, `_revocation`, `_succession` and `_charter`. Each would hand the grantee the machinery the model rests on — minting their own grants, rewriting stack ownership, registering an app card claiming a DID that isn't theirs (see [App](./identity.md#app)), approving an app's install (see [App installs](./apps.md#the-_install-record)), lifting a revocation (see [Revoking a delegation](#revoking-a-delegation)), saying which identity follows another (see [Succession](./identity.md#succession)), or rewriting the rules a Group's admins are held to (see [Charters](./charters.md#who-writes-one)). Other reserved types (`_attachment`, `_entity`, `_group`) stay grantable. The refusal is enforced [again at evaluation](#refused-at-the-write-and-again-at-evaluation): a `_grant` Record naming one of these families confers nothing, however it came to exist.
- **A `_grant` Record is only writable by the owner acting alone.** Refusing grants _on_ `_grant` closes one route to authority; record-level `write` on a grant Record is another, reaching the same escalation by editing what an existing grant confers — its `actions`, `baseId`, or `grantee` — rather than by minting a fresh one. So `ScopedStack` refuses every write verb — `patchContent()`, `setParent()`, `setUnlisted()`, `editAssociations()`, `setAssociations()`, `editAccess()`, `setAccess()`, `delete()`, `undelete()` and `restoreVersion()` — on any `_grant` Record with `StackPermissionError`, whatever the Record's own `permissions` say, and delegation does not carry it (see [Delegation](#delegation-principal-and-subject)). Nothing legitimate is lost: `grantType()` and `revokeType()` live on `Stack`, never on `StackClient`, so a scoped caller has no business writing one. An `_install` Record is fenced on the same terms, since it decides which grants exist ([App installs § The `_install` record](./apps.md#the-_install-record)), and so is a `_revocation`, since it decides which delegations do, a [`_charter`](./charters.md#who-writes-one), since it decides what a Group's admins may do, and `_config`, since it names [the stack's own roster](./identity.md#the-stacks-own-roster).
- **`commitMigration()` is owner-acting-alone, and no grant substitutes for it.** Moving a Record between type families is not something record-level `write` or an `update` grant confers, in any combination: `ScopedStack.commitMigration()` refuses every requester but the owner acting alone, delegation included. The one exception is an installed app migrating records of the families its install claims, to a version the owner approved — see [App installs § Migrating an installed app's types](./apps.md#migrating-an-installed-apps-types). This mirrors the bulk path — `migrateAll()` lives on `Stack` and is absent from `StackClient` for the same reason `grantType()`/`revokeType()` are — so the per-record verb carries the restriction the family-wide one already had, instead of introducing a grant model beside it. Like every write, it passes the [write gate](#per-verb-gates) first, so a Record the requester cannot read answers as a missing one.

  The restriction is what makes the verb safe to expose. `commitMigration()` replaces `content` and `typeId` wholesale, so it is create-shaped at the destination and update-shaped over the Record as it stands: a grant-based version would have to re-derive every gate `create()` applies _and_ every gate the write verbs apply, and would reopen each one it missed. The sharpest is the non-owner `_attachment@1` refusal (see [Attachments](./attachments.md#creating-_attachment1-records-directly)) — a requester holding a create grant on `_attachment@1` and write access to any Record they authored could otherwise migrate that Record into the family naming any `fileId`, then read the bytes through the uploader clause. Ordinary write access to a Record is not consent to move it between families.

  **A restore that crosses families passes the same gate.** A snapshot taken before a migration [restores its `typeId`](./versioning.md#restore-semantics), so restoring one from another family moves the Record between families as `commitMigration()` does, and `restoreVersion()` asks the same gate after the write gate. Without it, `write` in the family a Record was migrated into would move it back into one the holder reaches nowhere, or revive a Record the owner migrated out of `_grant` or `_install` as authority. A restore within its family is an ordinary write, whichever version it restores: grants and permissions are both decided per family, and the snapshot's type is one the Record already held.

**The fence is on writes only.** `get()`, `query()`, `getVersions()` and `getVersion()` on a `_grant` Record stay on their ordinary gates. Reading how a Record you can already reach came to be is not the escalation the fence exists to stop, and taking history away would leave a write-holder unable to audit the grant they hold — [history](./versioning.md#history-access) is the recovery surface, so losing it costs more than it protects. A snapshot carries no `permissions` at all (see [Versioning § Version history](./versioning.md#version-history)), so a grant's history discloses no more of the sharing graph than its current state does. `restoreVersion()` is a write and stays refused, even though reading the snapshot it would restore does not. `_app` keeps record-level `write` for its display fields, fenced only on the bindings a trust decision reads (see [DID bindings](./identity.md#did-bindings)).

- **Defining a Type is owner-acting-alone too.** `ScopedStack.defineType()` refuses every requester but the owner acting alone, delegation included, and [`POST /types`](./wire-format.md#types) answers through it. A Type is read by every app that touches its family, so defining one is at least as stack-wide as committing a migration, and no grant names it. See [Serving requests](#serving-requests).

- **Grants target the type family, not the exact version**: a grant naming `com.example/comment` covers `com.example/comment@1` and `@2` alike — matching is by the stored `baseId`, and a grant whose `baseId` carries an `@n` suffix names no family and confers nothing. This keeps a version bump from silently orphaning existing grants (grants are checked in memory _before_ any migration applies). `revokeType()` matches at the same granularity.
- **Actions are independent, with one dependency**: `'create'` does not imply `'read-own'`, and so on — each action must be listed explicitly. `['create', 'read-own', 'update-own', 'delete-own']` is the common bundle for contributor access. The dependency is that a mutate action needs a read action of matching scope in the same grant, or it conveys nothing; `'create'` alone stays valid and is the [blind-write](#write-implies-read) shape. **`actions` is a set, written without repeats**: every write of one — `grantType()`, a `_grant` Record, and an install's requests in a manifest or an `_install` Record — refuses an action it does not know or names twice with `StackValidationError`, as a type list or an enum's `values` refuses a repeat. A stored list is still read as a set, so one that reached storage with a repeat matches as if written once.
- **`-own` scope**: `-own` actions apply only to Records whose author — `record.createdBy.subjectId`, or [the identity that has succeeded it](#authorship-follows-a-succession) — is the requester. Records with no `createdBy` (written by an unscoped `Stack`) do not satisfy any `-own` check.
- **`baseId` and `actions` are read as data at evaluation, exactly as the grantee is.** A `_grant` Record reaching storage [any other way](#refused-at-the-write-and-again-at-evaluation) carries whatever shape it arrived with, so evaluation asks for both rather than taking them from the type: a `baseId` that is not a non-empty string, or that carries an `@version` suffix, names no family, an `actions` that is not a list names no verbs, and an entry the action vocabulary does not hold is dropped from the list rather than read. The Record then confers nothing, instead of conferring what a looser reading of the field would produce. `actions` is the sharpest of the three, because the loose reading is not a hypothetical: membership in a string is substring matching, so one naming several verbs would answer for each of them, and a mutate verb would find its [required read companion](#write-implies-read) spelled in the same string. `revokeType()` reads the stored list rather than the recognized one, so a grant carrying an action the vocabulary drops is not withdrawn by a target that omits it — a malformed grant confers nothing and is withdrawn by deleting the Record, which `listTypeGrants()` still returns.

### Who a grant reaches

- **Default grants** (`grantee: { kind: 'authenticated' }`): apply to any authenticated entity. Useful for "any logged-in user can comment" scenarios. Anonymous requesters (no `entityId`) are always denied, even under a default grant. They also **do not count on the principal's side** of a delegated request (see [Delegation](#delegation-principal-and-subject)): "any authenticated entity" means the people who turn up, not software the owner installed, so a contained app reaches only the types it is named in.
- **The grantee may be an app**: an `entity` grantee's `entityId` is a DID, and an app that holds its own key has one — so granting an installed app the types it needs is the existing model applied, not new machinery (see [App](./identity.md#app)). When such an app acts for a person, the `-own`/`-any` distinction on _its_ grant collapses to the bare verb; see [Delegation](#delegation-principal-and-subject).
- **A group grantee names a role, and `member` is the wider one.** `role: 'member'` is satisfied by any entity on the roster, admins included; `role: 'admin'` only by an admin — the same reading a record-level permission's `group` grantee has, because [an `admin` association implies `member`](./identity.md#group). The role is required, so the wider tier is chosen rather than arrived at, and the two layers say "the editors" the same way. The named Record must be a live one in the `_group` family, on [the same terms and for the same reasons](#record-level-permissions) a record-level `group` grantee is.
- **Group-targeted grants do not count on the principal's side** of a delegated request, for the same reason default grants don't (see [Delegation](#delegation-principal-and-subject)) — one step removed. A `_group` roster is editable by any of its admins, not only by the stack owner, so a grant reaching a principal through a roster would let someone other than the owner name an app to a type the owner never named it to. The rule is about **how the authority arrived, not who holds it**, which is what makes it enforceable: a roster entry is an opaque DID and an `_app` Record's `did` is optional, so nothing can reliably tell an app's DID from a person's. An owner who means to grant an app names it directly, one grant at a time — the same shape as any other capability system that has to name software. Group grants still apply to the **subject** under delegation; only the principal half refuses them.
- **Every tier is spelled, and a target must name one.** `grantType()`, `revokeType()` and `listTypeGrants()` reject a target naming no `kind`, an empty `entityId`, an empty `groupId`, or a group target without a role, with `StackBadRequestError`. The `_grant` schema requires `grantee`, so a Record arriving [any other way](#refused-at-the-write-and-again-at-evaluation) is refused at validation rather than stored. A schema cannot say which fields each arm carries, since a closed `object` field holds one `properties` set, so **the arm's own fields are required on every write instead**: `create()`, `patchContent()`, `restoreVersion()` and `commitMigration()` refuse a `_grant` whose grantee names an unknown `kind`, or whose `entity` arm carries no `entityId`, or whose `group` arm carries no `groupId` or no `member`/`admin` role, with `StackValidationError`. And evaluation reads the tier off `kind` again: a grantee that is absent, names an unknown `kind`, or carries an empty `entityId` or `groupId` confers nothing.
- **The two "everyone" tiers reach different audiences, and share no word.** A Grant's `{ kind: 'authenticated' }` reaches any entity that turned up with a DID; a Record permission's [`{ kind: 'anyone' }`](#record-level-permissions) reaches every requester, anonymous included. An anonymous requester is denied under every grant, so the wider tier exists only on the record layer, where world-readability is the thing being asked for. Naming them apart is what keeps "a default grant makes this public" from being a reasonable reading.
- **A requester's rosters are read once per operation.** Which rosters hold the subject is one query — the live `_group` Records relating to it, unlisted ones included — read when the operation first builds a [reach](#reach) and shared by every grant and every Record the operation decides. The `_grant` Records are read the same way, so an operation reads each set at most once however much it decides. Deliberately **not** kept for the life of a `ScopedStack`: `asEntity()`/`asActor()` return an object a caller may hold for as long as it likes, and a cache outliving the operation would let removal from a group go unnoticed by that instance. Revocation is the direction an authorization cache must never fail in.

**Granting a group grants everyone its admins ever add.** A `_group` roster is managed by the stack owner _and_ by any entity holding an `admin` association on it, and an admin may appoint further admins. So a group-targeted grant is a standing delegation, not a fixed list: whoever holds `admin` on that group decides, from then on, who the grant reaches. This is what delegating group management means, and it is bounded in two ways — the owner outranks the roster, so ownership can never be locked out of a group and pruning is always available; and roster-derived authority stops at the principal boundary (above), so it can never reach an app acting for someone. An owner who wants a roster only they can change appoints no other admins: a group begins with exactly one admin, its creator, and plain members hold no roster authority at all. Where one group would need two levels of trust, use two groups.

**Groups are intended for people, and nothing enforces that.** A roster entry is an opaque DID; the system has no notion of "person" to check against, and an `_app` Record's `did` field is optional, so an app operating without one is indistinguishable from a person. Treat "members are people" as a convention of your own data, never as a guarantee the library upholds — the guarantee that _does_ hold is the principal-side rule above, which is written to be independent of telling the two apart.

### Listing and revoking

A revocation is a soft delete like any other mutation — the owner can `undelete()` it the same as an accidental delete anywhere else.

**Deletion is the only lifecycle state that withdraws a grant.** A `_grant` Record is read with [unlisted Records included](./unlisted.md), so withholding one from enumeration changes nothing about what it confers: listing state decides which queries enumerate a Record, never what it means, and a grant silently disarmed by `setUnlisted()` would be a revocation spelled by a flag that is defined not to revoke. The same read serves `listTypeGrants()` and `revokeType()`, so an unlisted grant stays visible to the owner who wants to withdraw it — a grant that still confers and cannot be found is the one state worth refusing outright.

- **`listTypeGrants()` answers identity, except for the `entity` arm.** `listTypeGrants(X)` returns the grants `grantType(X, …)` would have written with the same argument — a group query matches the stored grantee whole, `role` included, so the listing and `revokeType()` never disagree about what an argument names. The `entity` arm is the exception and answers **coverage**: the grants that currently _apply_ to that entity, which includes grants naming a group they belong to and every default grant. That result is therefore **not a preview of what `revokeType()` would withdraw** — feeding it back to `revokeType()` would aim at grants that were never written for that entity. Coverage is well-formed only for a real principal; a group and a role describe a grant, not someone who could hold one.
- **A group listing widens affirmatively, with `role: 'any'`.** `listTypeGrants({ kind: 'group', groupId, role: 'any' })` returns every grant naming that group, whichever role it carries — the one question exact matching cannot ask. `'any'` is listing-only: it is not a role an entity can hold, `grantType()` and `revokeType()` reject it, and it can never reach storage, so a query can say it and a grantee cannot. Spelling the widening this way rather than by omitting `role` keeps the rule above intact — breadth is never spelled by absence, in a query any more than in a grantee.
- **`revokeType()` returns what it withdrew, and matching nothing is not an error.** The result is the grants as they stood, so a caller can say what was taken away, and an empty array says plainly that nothing matched. It stays a no-op rather than a failure because `revokeType()` matches on an exact `actions` set and the whole target: a grant already withdrawn, or never written, is the ordinary case, and re-running a revocation must be safe. This mirrors a remove through `editAccess()`, where an element the Record does not carry is a no-op returning the Record as it stands. The shapes differ because the targets do: `editAccess()` edits one Record, while one `revokeType()` target can match several `_grant` Records — `grantType()` does not deduplicate, and grants written twice against the same family match alike.

### The two layers use different granularities

Record-level `write` is one coarse bit (above); grants are precise per verb. Type-wide access for a third-party app warrants verb precision in a way per-record sharing among intimates doesn't. The association verbs and `setParent()` don't get their own grant action — they ride `update-own`/`update-any`, the same as content changes, keeping the grant vocabulary from growing a verb for every mutation kind.

## Enforcement: `Stack.asEntity()`

The core library ships a permission-enforcing wrapper so server implementations don't need to reimplement resolution logic. `stack.asEntity(entityId)` — `entityId` is `null` for an anonymous/unauthenticated requester — returns a `ScopedStack`: the same surface as `Stack`, but every operation is checked against both permission layers. If either the Record's own `permissions` or a matching `_grant` record permits the action, access is granted. The owner always has full access and bypasses both checks.

Use `asEntity()` when one `Stack` instance serves requests from multiple, possibly untrusted, entities — e.g. a server adapter.

**A scoped view needs a stack that owns its storage.** `asEntity()` and `asActor()` throw `ScopeUnavailableError` over a stack whose adapter cannot [query within a reach](./adapters.md#querying-within-a-reach) or whose store [others write too](./events.md#where-events-come-from) (`writers: 'shared'`) — in practice, one reached through `APIAdapter`. A server scopes every request to the session that opened it, so such a stack is scoped by opening it with the session meant; a narrower view over it could keep neither its queries, having no reach to hand the server, nor its [feed](./events.md#permission-scoping), whose relayed frames were scoped elsewhere. It is refused whole, never method by method: a view either keeps its scope on every verb or does not exist.

**Resolution may be cached for the lifetime of a single request.** A server MAY resolve the requester's grants and Group memberships once and reuse that snapshot for every check within the same request without deviating from this spec — the per-operation snapshot `ScopedStack` already takes, [described below](#reach). Caching **across** requests is out of scope here: a grant revoked between two requests must take effect on the second, so any longer-lived cache needs an invalidation story this spec does not define.

**`ScopedStack.create()`** additionally checks `_grant` records for a `'create'` action on the target type before allowing the Record to be written. Anonymous requesters are always denied. The owner always passes. The created Record's `createdBy` is always set to the requester, so `-own` grants apply to it immediately — a scoped write always names its author, so an absent `createdBy` means an unscoped `Stack` wrote the Record.

### Delegation: principal and subject

An app that holds its own key may act _on behalf of_ a person (see [App](./identity.md#app)). `asActor()` takes both identities as one [Actor](./data-model.md#actor):

```ts
// The app authenticated; the comment is Bob's.
const scoped = stack.asActor({ subjectId: bobDid, principalId: appDid });
```

Two identities are then in play, and one rule separates them:

> **The principal governs authority; the subject governs attribution.**

| Governed by the **principal** (who authenticated) | Governed by the **subject** (who it's for) |
| ------------------------------------------------- | ------------------------------------------ |
| Grant lookup for the app's own reach              | `createdBy.subjectId` on writes            |
| Setting `permissions` at create time              | `-own` matching                            |
|                                                   | Record-level `permissions` resolution      |
|                                                   | The `getAttachment()` uploader clause      |

Two rules sit across both columns rather than in either. **Resharing and `_group` management are asked of both identities**: each is a privileged capability, so the principal must hold it, and each acts on a named Record, so the subject must be able to reach that Record. Both identities must independently satisfy the rule — owner-or-creator to reshare; for a Group, owner-or-admin for the subject and the owner for the principal, since a roster entry is roster-derived authority and [never counts on the principal's side](#who-a-grant-reaches). Requiring only the principal would let an owner principal — software the owner trusts unconditionally — carry its subject to Records the subject could not otherwise touch, which is the reach `create()` already withholds.

Omitting `principalId`, or giving it equal to `subjectId`, makes the two the same entity — the undelegated case, where the second check asks the same question of the same identity. `asEntity(did)` is shorthand for `asActor({ subjectId: did })`. An Actor always names a subject, so an anonymous principal has no way to act on behalf of anyone.

A `ScopedStack` reports the pair it acts as through read-only `principalId` and `subjectId`, named after the Actor fields `asActor()` took, so code handed a view needn't carry its identity separately. Both are `null` for an anonymous view, and `principalId` equals `subjectId` when undelegated. `asEntity()` and `asActor()` are the only way to obtain one: the class is exported for `instanceof` checks, but its constructor refuses any caller but `Stack`.

**A server at its request boundary passes the session a token names straight through**, since a `TokenSession` is an Actor:

```ts
const session = await tokens.lookupToken(bearer); // { subjectId, principalId }
const scoped = stack.asActor(session);
```

A delegated token's session also carries the `delegationChain` it was issued on, and passes through the same way: the stack validates the chain itself ([Signed delegations](#signed-delegations)).

Both identities are DIDs, so a positional pair would leave nothing to catch a swap — and a swapped pair is undetectable in the undelegated case, where the two are equal. It would surface only once delegation is in use, as authority no longer fenced by the app's grants and every write attributed to the app rather than the person it acted for. Naming both fields removes the order to get wrong.

**Unconditional owner access splits across both identities**, rather than belonging to one. It answers _what data is reachable_ against the subject — an owner subject passes every record-level permission check — and _who may exercise a privileged verb_ against the principal. So an app delegated for the owner reaches what the owner can, on the types it was granted, and still cannot purge, manage a group, or decide who else sees a Record.

Read in the other direction, an **owner principal** acting for someone else — what the owner's own server does when it serves a visitor — would otherwise hand that visitor the owner's own powers. Being the owner is therefore never on its own enough under delegation. Where a privileged verb has a rule to apply, it is applied to both identities; where it rests on nothing but ownership, it is refused outright, or answered as it would be for the subject:

| Verb                                                                            | Why delegation doesn't carry it                                                                                                            |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `includeUnlisted` on `query()`/`subscribe()`                                    | Enumeration standing rests on nothing but ownership — see [Unlisted records](./unlisted.md)                                                |
| Purge                                                                           | Irreversible; the subject holds soft delete already                                                                                        |
| `deleteAttachment()`, `collectAttachmentGarbage()`                              | Irreversible, and neither takes a Record to gate on                                                                                        |
| `defineType()`                                                                  | Stack-wide: every app reading the family validates against the Type                                                                        |
| `listBlobs()`, `head()`                                                         | Each reports on the whole store, including files and writes no Record the subject reaches names                                            |
| The `restoreVersion()` reference-gate exemption                                 | The gate resolves against the subject, whose reach a restore would widen                                                                   |
| Setting an `_app` card's `did` or `appId`                                       | Names who may speak as what — the owner's trust decision, not a reach lent to a subject holding record-level `write`                       |
| Writing a `_grant` Record                                                       | The Record _is_ authority; deciding it is the owner's call, and no scoped caller writes one legitimately                                   |
| Claiming the owner's own DID on an `_entity` card                               | `ownerProfile` adopts whichever card holds it, so the stack's own profile is not a reach lent to a subject                                 |
| Setting an `_entity` card's `successor`                                         | Left to the owner and [the DID the card names](./identity.md#recording-it-on-a-card), whose own statement it is                            |
| The owner's exemption from the `_attachment@1` create refusal                   | The refusal fences a guessed `fileId`, and the uploader clause that would then match resolves against the subject                          |
| Setting `createdAt`/`updatedAt` on a create                                     | A subject could forge a sort position — see [Backdating on import](./data-model.md#backdating-on-import)                                   |
| Reading a soft-deleted Record whole rather than as its tombstone                | The content a soft delete withholds is the owner's — see [Versioning § The tombstone is literal](./versioning.md#the-tombstone-is-literal) |
| `getEntityByDid()` finding an unlisted card                                     | Enumeration standing, as for `includeUnlisted` — see [DID bindings](./identity.md#did-bindings)                                            |
| The reference-gate exemption for a `parentId` or `relationship` target          | The gate resolves against the subject, whose reach the reference would widen                                                               |
| The file-reference-gate exemption, on download and on every write naming a file | The gate resolves against the subject, whose reach the file would widen                                                                    |

Everything else an owner principal does still runs the subject's checks first, so a subject is never carried past one by the software acting for it: `delete()` and `restoreVersion()` through the update/delete gate, resharing and Group management through the two-sided rule above, reads through the ordinary permission and grant path.

The one place an owner principal is deliberately unbounded is grant lookup — it is the owner's own software, so its side of the intersection is not fenced by grants. The subject's side still is, which is what keeps that from being a way around anything.

The right-hand column is why delegation is worth having: `-own` keeps meaning "this person's Records, through whichever app they used", so two apps writing the same commons type still interoperate. The principal's column is why it is safe. Those operations have no grant fence at all — resharing has only owner-or-creator behind it, and `_group` mutation bypasses grants entirely — so resolving them against the subject _alone_ would let any delegated app reshare its subject's data or seize a group it was never granted. An app with no standing of its own is refused them outright.

Standing, not a grant, is what the two-sided rule asks for, and a roster entry is not standing on the principal's side: an app rostered as a Group `admin` manages that Group only when signing as itself, never while acting for someone. Mutating a Group widens access to every Record shared with it, and a roster is editable by admins other than the owner, so a roster is no way to hand that to an app — the same reason [group-targeted grants](#who-a-grant-reaches) don't count there.

Refusing a delegated reshare only contains an app if the same reach isn't available a step earlier, and it isn't: **authority a `create()` writes is gated as a later write of it would be**, asked of the Record being made. `permissions` and `unlisted` pass [the reshare gate](#write-implies-read), and a `_group`'s roster passes the [management rule](./identity.md#group). An app principal is neither owner nor creator, and a roster never names it on the principal's side, so all three refuse it with `StackPermissionError`; the owner's own software acting for its subject passes them as that subject would.

The create is refused outright rather than written with the `permissions` quietly stripped: silently narrowing a write leaves the app believing it shared something it didn't, and a containment boundary an app can't see isn't one it can respect. An empty `permissions` array carries no request and is not refused.

Attachment bytes follow the records that describe them. Reaching a file through a Record the requester can read is already intersected — the check ran against that Record's own type. The uploader clause is not a second grant: it decides _which_ files the subject authored, so the principal still needs a read verb on `_attachment@1` of its own.

**Effective authority is the intersection of both parties' grants.** An app can do only what both it and its subject may do:

| App's grant | Subject's grant | Effective     |
| ----------- | --------------- | ------------- |
| `read-any`  | none            | denied        |
| none        | `read-any`      | denied        |
| `read-any`  | `read-own`      | subject's own |
| `read-own`  | `read-any`      | everything    |

Neither party can lend the other reach it lacks. This matters because the principal/subject binding is asserted when a token is issued, not by the app itself: intersection means a mis-issued delegation cannot escalate anyone, so the binding is a question of correctness rather than a security boundary. A server MAY narrow the principal's side further from what the subject consented to at issuance — OAuth-style scopes — but nothing in core requires it.

On the principal's side of the intersection, **`-own` and `-any` mean the same thing**: the question asked of the app is only whether it may perform this verb on this type at all, since which Records are reachable is settled by the subject. The suffix keeps its ordinary meaning for every undelegated principal.

**Only a grant naming the principal directly, or its subject's [signed delegation](#signed-delegations), counts on its side.** Neither a default grant nor a group-targeted one satisfies the principal half — both would let an app be named by someone other than the owner or the person it acts for (by nobody at all, or by any admin of a granted group), and containment rests on one of those two having named it. Both still count on the **subject's** side, where they mean what they ordinarily do. See [Type-level grants](#type-level-grants).

Two consequences worth stating plainly rather than leaving to be discovered:

- **Per-app isolation on a shared type is not offered.** Two apps both granted `commons/note@1` for the same person see the same notes. Containment is per type — an app reaches only the types the owner granted it — which is what keeps shared commons types interoperable by default.
- **In a personal stack, a delegated `-own` grant is close to `-any`.** Nearly every Record is owner-authored, so `-own` covers nearly all of them. The precision of `-own` pays off in multi-person stacks, not single-owner ones. An owner reaching for `read-own` to _contain_ an app should know it buys almost nothing there — containment comes from which types the app is granted, not from the suffix.

### Signed delegations

A subject can name the software acting for it by signing a delegation, rather than leaving the binding to the owner. **A session carries it as a `delegationChain`**: the encoded chain, root first, on the wire, on a credential and in the token store alike. The work is split once. **The verifier reads what a chain is**, through the `verifyDelegation` callback the stack was opened with (`@haverstack/ucan`'s `delegationVerifier()` for UCAN Delegation 1.0): its signatures, its links from subject to principal, its time bounds, the CID and issuer of each link, and whether it [names a successor](./identity.md#successor-commitment) or delegates record verbs, and then which verbs on which families. **Whether it holds is core's**: its time bounds against one clock, with sixty seconds of skew on each, its links against this stack's revocations and [successions](#delegations-end-at-succession), and, for one [acting as the owner](#acting-as-the-owner), its principal against the stack's own roster. The skew is UCAN's recommended tolerance on a token's own bounds, so it is fixed, unlike `idTimestampSkewMs`, which is each stack's policy for the record IDs clients supply. So core holds no signature code, no verifier keeps a clock or a revocation list of its own, and no server re-implements either rule.

**The stack validates the chain at the start of every operation, in one place.** `asActor(session)` takes a session carrying one as it takes any other, and checks nothing about the chain. Every verb of the view then begins by taking its authority snapshot, which reads the chain, requires it to run from the session's subject to its principal, and checks that it holds — before any standing is asked, so a chain that no longer holds earns the same refusal from a record verb, an owner-only verb or a schema read. Every failure — a chain that is malformed, badly signed, expired or revoked, one with a link issued by an identity since succeeded, one the stack's roster no longer allows, one that names a successor rather than delegating record verbs, one from a key to itself, or a session on a stack opened without a verifier — throws `DelegationRefusedError`, an [authentication failure](./wire-format.md#the-taxonomy-root) a server answers with 401. So expiry, revocation, succession and removal from the roster reach a session already in hand without the server doing anything. A subscription holds its snapshot for its life: the revoked CIDs are a snapshot source that a `_revocation` event clears, as a `_grant` event clears the grants, the succeeded DIDs are one that a `_succession` event clears, the stack's roster is one that a `_group`, `_charter` or `_config` event clears, as does [an admin's term](./charters.md#terms) running out, and each delivery begins with the same check each verb does, so whatever ends a delegation is met at the next delivery. A refusal ends it, reported once through `onError`, as it ends a session on the wire. `Stack.verifyDelegationChain(chain, { principalId, subjectId? })` asks the same in one call, for `/auth/token` to run before it issues a token. It is present exactly when the stack was opened with a verifier, under the [optional-method rule](#serving-requests), so a server checks for it as it checks for `listBlobs()`.

**It counts on the principal's side, as grants naming the principal.** A verified delegation names families and the verbs allowed on them, and each family is read as a grant naming the principal: its verbs as their `-any` actions, through the same per-grant check a stored `_grant` goes through. So [write implies read](#write-implies-read) holds and an `update` or `delete` counts only beside `read`, a family naming a version names nothing, and an ungrantable family is never reached. For each verb, the families it conveys join those the principal's direct grants convey, in the fence a [reach](#reach) carries. It is the standing a direct grant gives, conferred by the person the app acts for instead of by the owner. It changes nothing else:

- **The subject's side is untouched,** so the intersection holds: a delegation lends the principal no reach its subject lacks, the bound an app riding its user's identity already has.
- **No privileged verb rides on it.** Resharing, `_group` management and the verbs in the table above ask for standing, not a grant, and a delegation is neither.

**A delegation names its families, as a grant does.** There is no wildcard family in a grant, and none in a delegation: a chain is accepted only when its policies list the families it allows and they convey something, so what it allows is a list core reads rather than a pattern asked of every family the stack defines. In UCAN terms, each link's policy is empty or constrains `.baseId` to listed values, with `==` or an `or` of `==`, and at least one link constrains it; the chain allows the families every constraining link lists, with the verbs every link's command covers. **A chain that conveys nothing is refused**, decided once, by the grant rules: if no family and verb it names would be conveyed by a grant naming the principal — none named in common, no record verb, a versioned family, only ungrantable families, or a write verb without read — it is refused, at `/auth/token` as at every operation, as such a grant is refused at the write. The verifier refuses only a policy it can't read as a list of families, or a command reaching past the record verbs to [succession](#one-kind-of-chain), and reports the rest for core to read. An app that needs a new family is delegated it, as it would be granted it.

**Its verbs are the grant actions without the suffix:** `create`, `read`, `update` and `delete`, since `-own` and `-any` mean the same on the principal's side. As UCAN commands they are `/haverstack/record/create`, `/haverstack/record/read`, `/haverstack/record/update` and `/haverstack/record/delete`, each invoked with `{ baseId }` for a delegation's policy to constrain.

**Delegations people already hold never widen.** A UCAN command proves every command nested under it, including ones defined later, so the vocabulary is fixed in two ways:

- **The set under `/haverstack/record` is closed.** It proves exactly those four verbs, now and later; any other verb Haverstack defines goes under another path, so delegating `/haverstack/record` never grants something its signer didn't see. Delegating `/haverstack`, or `/`, would cover whatever is defined beneath it, now and in future, so a chain with a link naming either is [refused](#one-kind-of-chain).
- **Arguments only describe.** A later version may invoke these commands with more than `{ baseId }`, but an added argument says more precisely which call is being made and never adds to what a verb can do, so a policy that ignores it allows nothing new. A policy over any other argument is refused outright, as above, so no policy written today can come to mean more.

#### One kind of chain

**A chain is a record delegation or a succession, never both.** `/haverstack/identity/succeed` is the one Haverstack command outside `/haverstack/record`, and a chain of it [names an identity's successor](./identity.md#successor-commitment). The verifier reports which `kind` a chain is, by one rule: if any link's command covers `/haverstack/identity/succeed`, every link must name exactly that command with an empty policy, and the chain is a succession; otherwise it is a record delegation. So a chain mixing the two is refused, and so is one with a link naming a parent of both, such as `/haverstack` or `/`: signing record access never signs away an identity. Only a record delegation authorizes a session, so `verifyDelegationChain()` and every operation refuse a succession. What takes one is [`succeed()`](./identity.md#succession), which holds it to the same reading, time bounds and revocations and requires the session presenting it to be its audience.

### Acting as the owner

**In a stack that names [its own roster](./identity.md#the-stacks-own-roster), a delegation acting as the owner holds only while its principal is an admin on that roster.** A collaborative stack's owner is the Group, and its admins act as the Group through delegations the Group's key signs, from the Group to each admin. Where `_config.rosterId` is set, a chain whose subject is the stack's owner is refused unless its principal has an `admin` association on the designated roster. So removing someone from the roster, or [their term running out](./charters.md#terms), cuts their delegation off at the next operation, and the Group's key, which may be held offline, is not needed to do it.

- **It only withdraws authority.** Being an admin is a condition for the chain to hold, not a grant: it adds nothing to what the chain conveys, and a roster entry without a chain conveys nothing here. So roster-derived authority still [never counts on the principal's side](#who-a-grant-reaches).
- **Issuing a delegation still needs the key.** Naming someone an admin does not let them act as the owner; a chain signed with the owner's key does.
- **The principal is who is asked.** It is the key the chain ends at, the one that authenticated. A `member`, an admin of any other `_group`, and a key an admin delegated on to are each refused, unless that key is itself an admin on the roster.
- **Both halves are read as they stand.** Pointing `rosterId` at another Group moves the condition to that Group's admins at the next operation. A designated Record that is not a live `_group`, which only a direct adapter write can leave, [names nobody](./identity.md#deleting-a-group-withdraws-it), so every such chain is refused.
- **Removal suspends rather than revokes.** Someone named an admin again holds again whatever chain has neither expired nor been revoked. To end a chain for good, [revoke it](#revoking-a-delegation): a `_revocation` refuses it whoever is on the roster.

With no `rosterId`, a chain acting as the owner is held to its time bounds and revocations alone. A chain from any other subject is never asked about the roster, and neither is a session carrying no chain, whose principal the owner's own grants bound.

### Revoking a delegation

**The owner revokes a delegation.** A `_revocation` Record names it by the CID the stack's verifier reports for it — for UCAN, the one the format fixes for every token (CIDv1, DAG-CBOR, SHA-256, base58btc, so it begins `zdpu`) — and the owner writes it as they write a grant. Core reads `cid` as an opaque string, since its form belongs to the delegation format:

```ts
type RevocationContent = { cid: string };
```

**Revoking is a social act, so it is the owner's.** A member who signed a delegation and wants it withdrawn — an app compromised, a mistake noticed — asks the owner, who revokes it. That keeps a withdrawal from happening unseen: the owner learns of the problem and can take whatever other measures it calls for, and what went wrong is known in the community rather than quietly undone. It also keeps `_revocation` an ordinary owner-written family with no other route in. UCAN lets any issuer in a chain revoke; this protocol deliberately narrows that to the owner. What a signer controls is a delegation's `exp`: a short one, renewed as needed, bounds how long a compromised app acts before the owner can be reached.

**A delegation holds only while no live `_revocation` names any link of its chain.** The verifier reports a chain's `cids`, root first, which is where a revocation's CID comes from; `verifyDelegationChain()` returns them for a record delegation. Revoking a link cuts off everything delegated from it. An authority snapshot loads the revoked CIDs once, as it loads grants, so revoking takes effect on the next operation. Revoking a CID already revoked writes a second Record; lifting the refusal means deleting each.

**It is the one family whose Records exist to withdraw authority**, and that exception is deliberate: UCAN delegations hold until revoked, so a revocation has to be a Record whose presence refuses, and no other shape keeps it in the portable stack. Every other authority Record conveys something while live and nothing once deleted; a live `_revocation` takes a delegation away. It is not a kind of `_grant`, because it grants nothing to anyone, and a `_grant` that meant its opposite under some field would make every grant check ask which kind it holds. Nor is it kept with the tokens, which stay outside the portable stack: a revocation has to move with the stack when it changes hosts, or a withdrawn delegation would work again there. The [roster condition](#acting-as-the-owner) is no second exception: it refuses a chain for want of an `admin` association, never because a Record is there to refuse it. A [`_succession`](#delegations-end-at-succession) does refuse chains by being there, but as a consequence of what it records, and nobody writes one to revoke. Otherwise a `_revocation` is an authority Record like `_grant`:

- **Ungrantable, and written by the owner acting alone.** No grant or delegation reaches the family, and every write verb refuses everyone but the owner on it, as on `_grant`. Over the wire the owner writes one with [`POST /records`](./wire-format.md#records).
- **The owner's to change.** Deleting the Record lifts the refusal and `undelete()` restores it; the owner can edit its `cid` as they can a grant's fields. Unlisted ones count, since listing decides nothing about authority.

**Revocations stay in the stack that holds them.** UCAN also defines revocations its issuers sign and pass between parties, which are permanent; those are not accepted, because that format is not final, a revocation exchanged between stacks has to stay readable forever, and it would let a member revoke without the owner. The owner revokes in their own stack, and a delegation used in other stacks is limited there by its `exp` or by those stacks' owners.

### Delegations end at succession

**A delegation holds only while no live `_succession` names the issuer of any of its links as `from`.** When [one identity succeeds another](./identity.md#succession), the old key is lost or in someone else's hands, so nothing it signed goes on conferring authority. This covers a link `from` passed on in the middle of a chain as well as one it signed as the subject. The chain is refused with `DelegationRefusedError`, by every operation and by `verifyDelegationChain()`.

- **It takes effect as a revocation does.** The verifier reports each link's issuer as `issuers`, root first, and an authority snapshot loads the succeeded DIDs once, as it loads the revoked CIDs. A session in hand is refused at its next operation and a subscription at its next delivery.
- **The new identity issues them again.** Nothing is carried over: a delegation is its issuer's signed statement, and only the new key can make one for the new DID.
- **It does not come undone.** A `_succession` is [never changed or deleted](./identity.md#succession), unlike a `_revocation`, which the owner can lift.

A session carrying no chain is not asked. One for the succeeded owner [loses owner standing](./identity.md#succeeding-the-owner) at its next operation. Grants, permission elements and roster entries naming the old DID [move to the new one](./identity.md#what-moves-and-what-stays) instead of ending.

### Authorship follows a succession

**For every access decision, a Record is authored by whoever its `createdBy.subjectId` is now.** While a live [`_succession`](./identity.md#succession) names that DID as `from`, its author is `to`, and is no longer `from`. `createdBy` itself is not rewritten, since it [records who signed at the time](./identity.md#what-moves-and-what-stays). Three things rest on authorship, and all of them follow it:

- **`-own` actions.** A grantee of `update-own` reaches, as `to`, what `from` wrote. As `from` it reaches none of it, even under a [default grant](#who-a-grant-reaches), which names no DID and so has nothing to move.
- **Resharing.** `to` may [reshare](#write-implies-read) what `from` wrote if it can read it, and `from` may not.
- **Downloading one's own upload**, by the [uploader clause](./attachments.md#stack-vs-scopedstack-methods).

The rule is resolved where a [reach](#reach) is built: `authored.subjectIds` lists the requester's DID and each DID it has succeeded, or nothing if it has itself been succeeded. A query is handed that list and a gate asks it of one Record, so the two agree. A subscription follows a succession from its next delivery.

### Reach

Every gate on a Record that rests on grants or permissions asks one question: is the Record in the requester's **reach** for the verb. A reach is both layers above, and delegation, resolved into data — the one statement of each verb's rules, asked of one Record by a gate and handed to an adapter whole by a [query](./adapters.md#querying-within-a-reach):

```ts
type Reach = {
  fence?: BaseId[]; // only Records in these families
  within?: {
    baseIds: BaseId[]; // every Record in these families
    authored?: { subjectIds: EntityId[]; baseIds: BaseId[] }; // Records any of these subjects authored in these families
    permissions: AuthorityAssociation[][]; // Records carrying every element of one of these sets
  };
};
```

A Record is in reach when its family is inside `fence` and it is inside `within`: its family is in `baseIds`; or its family is in `authored.baseIds` and its `createdBy.subjectId` is one of `authored.subjectIds`; or its `permissions` hold every element of one set, by [association identity](./data-model.md#associations). An absent part constrains nothing and an empty list matches nothing, as in a `filter` — an empty set among `permissions` included, since it names no element a Record could carry.

| Verb     | `fence` — the principal's grants convey | `baseIds`    | `authored`   | `permissions`, for each grantee `g` the subject is |
| -------- | --------------------------------------- | ------------ | ------------ | -------------------------------------------------- |
| `create` | `create`                                | `create`     | —            | —                                                  |
| `read`   | `read-own` or `read-any`                | `read-any`   | `read-own`   | `[anyone]`, and `[read g]`                         |
| `update` | `update-own` or `update-any`            | `update-any` | `update-own` | `[write g, read g]` and `[write g, anyone]`        |
| `delete` | `delete-own` or `delete-any`            | `delete-any` | `delete-own` | as for `update`                                    |

- **`fence` is the principal's half**, read the principal's way: only grants naming it directly count, and `-own` and `-any` mean the same thing. It is absent where no grant bounds the principal — without delegation, and for an owner principal ([above](#delegation-principal-and-subject)).
- **`within` is the subject's half**, read the ordinary way: every grant tier counts, groups and the `authenticated` default included. It is absent for an owner subject, who passes every record-level check. So the owner acting alone has the reach `{}`, and an owner subject acting through an app has `{ fence }`.
- **The grantees the subject is** are its own DID and each roster that holds it, at each role it holds there — an `admin` is also a `member`. The permission sets are the [write-implies-read](#write-implies-read) rule stated as data: a `write` element carries the bit only beside the same grantee's `read` or an `anyone`.
- **Grants are read by [the rules above](#what-a-grant-covers)**: a mutate action counts only beside its read companion in the same grant, and a grant on an ungrantable family, or one whose fields evaluation does not recognize, conveys nothing.

`get()`, a refusal's choice of answer and the [feed](./events.md#permission-scoping) ask the `read` reach of one Record; `query()` hands it to the adapter; every write verb asks `update`, and `delete()`/`undelete()` ask `delete`, once the family fences below have passed; `create()` asks `create` of the Record it would make. What rests on standing rather than on a grant or a permission — resharing, Group management, the owner-alone fences — is not a reach and is asked by its own rule.

**An operation reads its authority once.** Building a reach reads the requester's grants, and the subject's rosters unless the subject is the owner; both, and each verb's reach, are then shared by every check the operation makes and every Record it decides. So a `get()` costs the Record, the grants and the rosters, and a `create()` naming a parent and several references costs the same two authority reads as one naming none. Building them whole rather than as each check needs them keeps every gate one question of one value, at a flat cost of two reads. The [successions](#authorship-follows-a-succession) are a third, shared the same way and read only where authorship decides something: an `-own` grant reaching the subject, a reshare, or an uploader's download. A subscription holds the same snapshot for its life and clears it when an event that moves it passes through — see [Change events § Permission scoping](./events.md#permission-scoping).

### Reference-creation gating

A `create` grant on a type authorizes writing Records of that type — it does not, by itself, authorize referencing arbitrary other Records or files through that Record. `ScopedStack.create()`, `editAssociations()` and `setAssociations()` additionally check that the requester may create the specific reference being written, since a reference elsewhere confers access (an `attachment` association or file-ref content field makes the referenced file downloadable via `getAttachment()`):

- **`attachment` associations and file-ref content fields** require file access: the requester is the owner, uploaded the file themselves (holds an `_attachment@1` Record for it), or can already read some Record referencing it. This is exactly `getAttachment()`'s own access rule — reference creation requires what reference possession would grant.
- **`parentId`, and a `relationship` whose target is a Record in this stack** (`{ kind: 'record' }` naming no `stackUrl`), require read access to that Record. The gate tests `stackUrl` for a value rather than for presence, because absent and empty are one target everywhere else — storage, association identity, and the filter all read both as this stack — so both spellings meet the same check. This gate runs before the target's shape is validated, so a reference is refused for the access it names rather than reporting what was wrong with it.
- **`tag` associations** carry no reference and are never gated.
- **The other relationship target arms are never gated** — a `record` target carrying a `stackUrl`, an `entity` target, and an `external` target alike. This is not a gap in the check but the absence of anything for it to protect: the gate exists so that creating a reference cannot convey access to, or confirm the existence of, a Record the requester may not read, and none of these three names a Record in this stack. Core never dereferences them, so no access flows through one, and an accepted write reports back only what the requester already supplied. Gating a target in another stack would additionally require dereferencing that stack at write time, which core does not do — and a stack cannot even recognize its own URL, since `_config` holds no `stackUrl`.
- **`_group` roster associations are exempt** from the `relationship` check — a roster association names an Entity rather than a readable Record (see [Group](./identity.md#group)), and roster mutation is already gated by the stricter admin-or-owner rule there.

**The owner acting alone is exempt from this gate**, before the target is resolved rather than by reading it — there is no Record in their own stack they may not read, so the gate could only ever refuse them for the target's _absence_, and absence is not its question. Refusing there would put a permission error in front of the answers a caller-named `parentId` is owed — the **400** for a malformed one and the **409** for one naming no Record ([Data model § Reparenting](./data-model.md#reparenting)) — making both unreachable through a scope, which is every request a server serves. The exemption grants nothing: it hands the question to `Stack`, which refuses or accepts on its own terms. Delegation does not carry it, on either side; the predicate is the owner acting as itself, the same one [unconditional owner authority](#delegation-principal-and-subject) rests on. The owner may therefore name a `relationship` target that does not exist, exactly as an unscoped `Stack` allows — a dangling relationship is an ordinary state at rest, and no check anywhere refuses one.

A missing target and an existing-but-inaccessible one **always produce the same `StackPermissionError`** for everyone else, with no distinguishing detail. The message names only what the caller passed (the `parentId`, the file ID and its field) and says the target "does not exist or you cannot read it", as `getAttachment()`'s refusal does — otherwise the check itself becomes a confirmation oracle (e.g. for a guessed file hash: content-addressed `fileId`s mean a successful attach-then-read round-trip would otherwise confirm the stack holds those exact bytes). In a content patch, only file-ref fields actually present in the patch are checked — untouched fields carry no new reference.

**`setParent()` applies the same gate as `create()`**, so a move cannot reach a container an authoring call could not have named. It is the only route: [a restore settles no containment](./versioning.md#restore-semantics), so it can neither reach a container nor need gating on one. It is otherwise an ordinary write on the record — not reshare-gated like the access verbs and `setUnlisted()`, because containment decides which listings enumerate a record rather than who may read it, so a move discloses it to nobody who could not already read it and withdraws it from nobody who could. The origin container is ungated: naming it requires reading the record, which the caller has already had to do. See [Data model § Reparenting](./data-model.md#reparenting).

`appId` and `permissions` are deliberately **not** gated by this: `appId` is self-reported, untrusted metadata everywhere (see [App](./identity.md#app) for what can and cannot be checked after the fact), never a permission input. `permissions` at create time, like `unlisted`, is the reshare capability exercised earlier, not a new one, so both pass [the reshare gate](#write-implies-read) instead.

### Per-verb gates

Each [write verb](./data-model.md#mutations) moves one aspect, and passes exactly one gate. Over a Record in no system family:

| Verb                                     | What the requester must hold                                                                                                                |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `patchContent`                           | record-level `write`, or an `update-own`/`update-any` grant on the type — required of the principal and the subject both                    |
| `editAssociations`, `setAssociations`    | the same, plus [reference-creation gating](#reference-creation-gating) on every Association the write adds                                  |
| `setParent`                              | the same, plus read access to the destination                                                                                               |
| `editAccess`, `setAccess`, `setUnlisted` | owner or [the Record's creator](#authorship-follows-a-succession), holding [read](#write-implies-read), asked of both sides of a delegation |

The family fences apply to every verb alike, `create()` included — asked of the Record it would make — whatever the table says: a `_group` Record is writable only by an admin or the owner — its roster is its associations, so on a group the association verbs carry the admin gate, and [its charter](./charters.md#rules) can ask something else of them and of `delete` and `undelete` — a `_grant`, `_install`, `_revocation`, `_charter` or `_config` Record only by the owner acting alone, a [`_succession`](./identity.md#succession) Record by `succeed()` alone, and an `_app` card's `did`/`appId`, like an `_entity` card naming the owner's own DID, only by the owner acting alone (see [Identity § DID bindings](./identity.md#did-bindings)). An `_entity` card's `successor` may also be set by [the DID the card names](./identity.md#recording-it-on-a-card), acting alone. A content fence is asked of the content a write would leave, by whichever verb writes it — `create()`, `patchContent()`, `restoreVersion()` and `commitMigration()` alike — and compared value-wise, so re-sending a value the Record already holds claims nothing.

**No call can combine gates**, so none can bootstrap its own authority: widening access cannot satisfy the read check on a destination, and naming oneself `admin` in a roster cannot satisfy the admin check the same write must pass. A caller who means to do several of these does each one, and is held to each gate in turn.

### Serving requests

**`StackClient` is everything a session can ask of a stack, and `ScopedStack` decides each one; what a session asks about itself, `ScopedStack` alone answers.** A server routing every request through `stack.asActor(session)` therefore makes no ownership or permission determination of its own. Each `StackClient` verb on `ScopedStack` asks a standing, then calls the `Stack` verb of the same name. What `Stack` adds beside `StackClient` is what no session asks: `grantType()`, `revokeType()` and `listTypeGrants()`, the trusted forms of what a session does through the `_grant` Records it reaches; `migrateAll()`, a pass of `commitMigration()`s; `planInstall()`, `installApp()` and `uninstallApp()`, the owner's half of an install; `getAttachmentRecords()`, which presents a download `getAttachment()` already decided (see [Attachments](./attachments.md#finding-a-fileids-metadata-records)); `verifyDelegationChain()`, which a server runs at `/auth/token` when the stack has a verifier; and `flush()`/`close()`.

**What concerns the session itself lives on the session's view.** `ScopedStack` alone has `principalId`, `subjectId`, `ownerActingAlone` and `answerInstall()`: each is about the requester, and an unscoped `Stack` has none. `answerInstall(manifest)` answers a key's [install request](./apps.md#over-the-wire) from `planInstall()` for that key. Being about the requester, an install request travels as authentication does — over the connection, through `APIAdapter.requestInstall()` — rather than through `StackClient`.

`ScopedStack` asks one of four standings of each request, each one `ScopeAuthority` predicate unless noted:

- **What the session reaches** — record-level permissions and grants, for the record API. `getType()`, `listTypes()` and `typeIsCompatible()` ask nothing, since a session needs a schema to read what it reaches.
- **A key acting as itself** — identified and undelegated, for `answerInstall()`: an install is for the key that authenticated.
- **The holder of a chain** — the session whose subject is a succession chain's audience, for [`succeed()`](./identity.md#succession). It comes from the chain presented, so it is asked there rather than of `ScopeAuthority`.
- **The owner acting alone** — a key acting as itself that is the owner, for what rests on nothing but ownership: the verbs in [the delegation table](#delegation-principal-and-subject), including `defineType()`, `listBlobs()` and `head()`, and `commitMigration()` with its one [install exception](./apps.md#migrating-an-installed-apps-types). Where a server must act on this standing rather than be refused by it — dropping a create body's clock fields — [`createOptionsFromWireRecord()`](./wire-format.md#creating-a-record) reads `ScopedStack.ownerActingAlone`, core's answer.

**An optional method is present exactly when the layer beneath has it.** `listBlobs()` and `head()` follow the [optional-method rule](./adapters.md#adapter-capabilities) on `StackClient` as on an adapter: `Stack` has each exactly when its adapter does, and `ScopedStack` exactly when its `Stack` does. A server offers [`GET /blobs`](./wire-format.md#blobs) or [`GET /head`](./wire-format.md#head) by checking the method it will call.

### Known limitation

`ScopedStack`'s group-membership check only resolves `_group` Records living in the same stack as the Record being accessed — it does not implement the cross-stack case described under [Record-level permissions](#record-level-permissions). A server relying on cross-stack groups must still handle that case itself. The same limitation applies to a type-level grant's `group` grantee (above): a group-targeted grant only resolves a roster in the same stack as the `_grant` Record.
