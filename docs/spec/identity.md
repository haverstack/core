# Identity

Everywhere the system means "who" — a permission element's `grantee`, `GrantContent.grantee`, group membership associations, a token's session, every [Actor](./data-model.md#actor) (`createdBy`, `updatedBy`, a change's `actor`), `_config.ownerEntityId` — the value is a **DID** ([Decentralized Identifier](https://www.w3.org/TR/did-core/)) string, e.g. `did:key:z6Mk...`.

**Why DIDs, why no provider.** Stacks are for individuals and small groups with cohesive identity, not a global directory of principals. Identity must be _verifiable without a provider_, but doesn't need global discovery infrastructure. Once central providers are ruled out and a domain is undesirable as a hard requirement (a domain is rented identity with a renewal-date failure mode), one primitive remains: cryptographic self-certification. An identity is a keypair; claims are signatures; anyone can verify without asking anyone.

One claim in the served topology falls outside that guarantee, and it is named rather than glossed: a server's assertion of _which owner's stack it hosts_ is an unsigned field in its discovery response, not a signature — see [Wire format § Identity is trusted on transport](./wire-format.md#identity-is-trusted-on-transport) for why the server cannot prove it and what a client can do instead.

**`did:key` is the mandatory floor.** Adopting DID _syntax_, rather than inventing a bespoke identifier format, means not having to pick a winner among self-certifying schemes — the field just needs a `did:` prefix, and every method is distinguishable by it without the data model caring:

| Method    | What it is                           | Role here                                      |
| --------- | ------------------------------------ | ---------------------------------------------- |
| `did:key` | a public key, encoded — nothing else | **the floor — mandatory to implement**         |
| `did:web` | a domain in DID clothing             | optional, for those who _want_ domain identity |
| `did:plc` | ATProto's rotation directory         | optional, for a future ATProto bridge          |

`@haverstack/core/did` generates and verifies `did:key` (Ed25519) via `generateDidKeypair()` / `verifyDidSignature()` / etc. (`did/did.ts`) using Web Crypto only — zero infrastructure, zero resolution, zero registry, no dependency. Other methods are valid `entityId` values but core doesn't mint or resolve them.

**Key custody is not this library's job.** `generateDidKeypair()` returns a `privateKey`; nothing in `@haverstack/core` or any adapter stores it — only the public DID travels with stack data. Where the private key lives (OS keychain, encrypted file, hardware key) and how it's backed up is an app/UX concern. `@haverstack/keys` supplies defaults, and an app may replace any of them: the identity key is written down and kept offline, a [successor](#successor-commitment) key it commits to is written down apart from it, and each device holds a key of its own in a replaceable store, with a [delegation](./access-control.md#signed-delegations) from the identity. Core requires none of it. What a person writes down to rebuild one has a specified form, so it outlives the app that wrote it: see [Recovery material](./recovery.md).

## Entity

An Entity represents the owner or author of a Stack — a person or organization. Entities are modeled as **Records** of the built-in system type `_entity`, rather than as a separate object type, so they get attachments (e.g. an avatar), relationships, and all other Record capabilities for free.

Crucially, an `_entity` record is a **stack-local profile card about a DID** — not the identity itself:

```ts
type EntityContent = {
  did: string; // The identity this profile is about, e.g. "did:key:z6Mk..."
  name: string; // Display name — human-friendly, not necessarily unique. May contain spaces and punctuation. e.g. "Jane Smith"
  handle?: string; // Short, conventionally URL-safe label. e.g. "janesmith". Optional.
  successor?: string; // The identity's successor commitment, one base64url UCAN envelope. Optional.
};
```

`successor` is the identity's own signed statement rather than a label, and [only the owner or that identity may set it](#recording-it-on-a-card). `name`/`handle` are _this stack owner's_ labels for that DID — the petname pattern (Zooko's triangle: global, human-readable, decentralized — pick two; the escape is names local to the observer). Two stacks holding `_entity` cards with different display names for the same `did:key:...` is correct behavior: each is its owner's own contact card for that identity. Cross-stack ID collisions are a non-issue mechanically — DIDs are globally unique by construction, unlike a `RecordId` (unique within a stack only; see [Record IDs](./data-model.md#record-ids)).

**`handle` is a label, not a key, and nothing enforces its uniqueness — deliberately.** The petname model makes global uniqueness incoherent: a handle is one observer's name for a DID, so two stacks are free to use the same handle for different people, or different handles for the same person. Uniqueness _within_ a stack is coherent but pointless, since `did` already identifies the profile and nothing in the library ever resolves an entity by handle. Two cards labeled `janesmith` are a display problem for the app that allowed it, not a data-integrity violation — and forbidding them would reject ordinary states like a half-finished rename or a contact import. The URL-safe, no-spaces shape is likewise conventional: `_entity@1` declares `handle` as a plain string and validates nothing beyond that.

An app that wants handle lookup anyway builds it on `query({ filter: { content: { handle } } })` and must handle duplicates itself. Note that filtering on `content` requires the adapter to declare a `filter.content` reach, which a server behind `adapter-api` may decline (see [Adapters](./adapters.md#adapter-capabilities)) — another reason not to design a lookup around it.

The Stack has a designated owner, identified by `_config.ownerEntityId` (a DID) — not by pointing at any particular `_entity` record's `RecordId`. It changes only when [the owner's identity is succeeded](#succeeding-the-owner). The owner's own `_entity` record (`content.did === ownerEntityId`) is created automatically by `Stack.open(adapter, { ownerProfile })` if one doesn't exist yet — idempotent, safe to pass on every open. Anything the [binding rules](#did-bindings) count as holding the owner's `did` counts as existing here too, or the bootstrap would mint a card those rules then refuse and reopening with `ownerProfile` would fail: a soft-deleted card still reserves the `did`, and so does one migrated to a later `_entity` version, since uniqueness spans the whole type family. Restoring a deleted owner card is `undelete()`'s job, not reopening's. `ownerProfile` takes `name`, `handle` and `successor`, and a card that already exists is left as it is: adding a `successor` to one is a `patchContent()`. `Stack.open()`'s bootstrap writes the card unscoped, so it carries no `createdBy` — the same convention as every other Record an unscoped `Stack` writes.

## App

Apps that write to a Stack are also modeled as Records, using the built-in system type `_app`, so all Records created by a specific app are queryable.

```ts
type AppContent = {
  appId: string; // The software this card is about, reverse-DNS. e.g. "com.example.myapp"
  name: string; // Display name of the app e.g. "My Notes App"
  version?: string; // Semver string e.g. "1.0.0". appId is the machine-readable
  // identity, so no handle is needed.
  did?: string; // The DID this app authenticates with, when it holds a key of its own.
  // Absent for apps that ride their user's identity.
};
```

`appId` is a **reverse-DNS string** (`"com.example.myapp"`), not a `RecordId` — it names software, not a Record, and the same string means the same app in every stack.

**A card carries two `appId`s, and they answer different questions.** `content.appId` names the software the card is _about_; the card Record's own `appId` names whatever _wrote_ the card, exactly as it does on every other Record. Registering a third-party app through an admin console is the ordinary case where the two differ, so the cross-check below reads `content.appId` — the Record-level field would report the console.

### Two ways an app reaches a stack

Nothing here requires an app to have an identity. Which posture applies depends on who chose the software, and only one of them involves the stack owner naming it:

- **The app rides its user's identity.** It authenticates as the person using it and reports `appId` as attribution. This is the default and it is what a visitor's own software does — someone posting to your stack with their own client, the shape IndieAuth and Micropub already use, where clients are never pre-registered by the resource owner. The owner grants **types to people** (often via a default grant), never software they have never heard of. An unknown app is bounded by the person it acts as, who is bounded by the owner's grants.
- **The app holds its own key.** An app the owner installs authenticates with a DID of its own, and is granted the types it needs. The DID is usually a `did:key` the app mints, but can be [a `did:web` when its publisher hosts it](./apps.md#an-app-that-is-its-own-publisher). This is the _containment_ posture, for software the owner chose and can enumerate — a third-party notes app, a blog server, an indexing bot. It is opt-in, never a mandate.

An app that holds a key acts in one of two ways. Alone — an indexer with no person behind it authors its own Records, and `-own` scoping fences it exactly as it fences any entity. Or **on behalf of** a person, which is what a blog server does when a visitor comments through it. That second case splits "who authenticated" from "who authored", and [Access control § Enforcement](./access-control.md#enforcement-stackasentity) defines what each half governs.

### Attribution and what can be trusted

`appId` **grants nothing** — it is never an input to an access decision, in any posture. Whether it can be _trusted_ depends on whether there is a verified principal to check it against:

- A Record written by a delegated app carries `createdBy.principalId` — the DID that actually authenticated. That DID is verified by construction (the handshake proved key possession), so a claimed `appId` is checked at the write: find the `_app` Record whose `content.did` equals the principal, and compare that card's `content.appId` to the `appId` being stamped. A mismatch is refused with `StackPermissionError`. The check runs where the fact is known rather than being left to each reader, so a stored `appId` on a Record whose `createdBy` carries a `principalId` is one the registry agreed to.
- A delegated app the owner never registered has no card to check against, so its `appId` stays a bare self-report. Registering the app is what turns it into a checked claim — which is the same act that makes `principalId` resolvable at all.
- A Record written by an app riding its user's identity carries no `createdBy.principalId`, because there was no separate principal. Its `appId` is an assertion by whoever held the token and cannot be checked against anything.

So `appId` is sound for "posted via X" display and for grouping a stack's Records by the software that wrote them. On a Record with no `createdBy.principalId` it is not an audit trail on its own; `createdBy.principalId` is the field that answers _which principal actually did this_, and only for delegated writes.

The check costs a lookup over the `_app` family per delegated write that carries an `appId`, narrowed to `content.did` where the adapter advertises a [`filter.content` reach](./adapters.md#adapter-capabilities) and cursor-walked where it doesn't — the same shape, and the same cost, as the binding-uniqueness check described below.

**Both fields describe the write that created the Record, and are never restamped.** A later mutation leaves `appId` and `createdBy` naming whoever authored the Record, so a Record edited later by different software still reports its creator. The cross-check above therefore answers "which app _wrote_ this", not "which app touched it last".

**Per-edit app attribution does not exist**, and version history is not a way around that: a [snapshot](./versioning.md#version-history) carries `content`, the `typeId` it was read under, the author's `createdBy` and the `updatedBy` of that one change, never `appId`. So a Record whose creator is a verified delegated app says nothing about the software behind any later edit, and nothing records it. An app that needs edits attributable individually should model them as Records of its own rather than reading attribution off the edited one.

Linking the two is the owner's job, not the library's: an `_app` Record with a `did` is the owner's card for a piece of software, the same way an `_entity` Record is their card for a person. `grantType()` writes a `_grant` Record and nothing else, since naming an app is a display decision the library has no truthful answer for. The one call that writes a card is `installApp()`, applying a manifest the owner approved, and it takes the name from that manifest — see [App installs](./apps.md).

**The `_app` registry is integrity-bearing.** It is the only thing standing between "this DID authenticated" and "this is My Notes App", and a lookup is worth no more than the registry behind it. Two protections apply, and they close different routes to the same end — a card bearing a name the owner trusts, pointing at a key someone else holds:

- **`_app` cannot be granted.** It sits alongside `_grant` and `_config` in the types `grantType()` refuses (see [Access control § Type-level grants](./access-control.md#type-level-grants)), so no type-level grant ever authorises writing a card. Otherwise anyone holding `create` on `_app@1` could register a card claiming a DID belonging to a legitimately installed app, and the cross-check would resolve to a name they chose.
- **`did` and `appId` are owner-only to set.** Both are halves of the lookup — one finds the card, the other is what the claim is checked against — so a write-holder who could set either would reach the same impersonation: repoint a card at their own key, or relabel a card they control to claim another app's `appId`. `ScopedStack` refuses both with `StackPermissionError`, and asks it of the owner [acting alone](./access-control.md#delegation-principal-and-subject) — an owner principal acting for a write-holder would otherwise reach the same impersonation from the other side.

That second rule is what makes "only the owner writes cards" true, rather than nearly true. Type-level grants are refused, but record-level `write` on an individual card is shareable like on any other Record, so a write-holder is a real writer of that card — free to correct its `name` or `version`, and refused the two fields a trust decision reads.

**The rule reads values, not keys.** A write that carries `did` or `appId` unchanged is not setting it, so it is not refused: a client that reads a card, edits its `name` and sends the whole content object back is exercising exactly the reach the previous paragraph describes, and a content patch being a merge is a calling convention rather than a permission boundary. Only a write that would introduce or alter one of the two fields needs the owner. The same reading applies to the [reserved owner DID](#did-bindings) below — the refusal is on _claiming_ it — and `restoreVersion()` compares the snapshot against the Record's present content for the same reason.

Both fields are also **bindings** in the sense defined next, which is where immutability — and, for `did`, uniqueness — comes from.

## DID bindings

Two system types carry fields that are **lookup keys rather than display values**: something resolves _through_ them to reach a name the owner chose, or the key an identity chose to follow it.

| Field               | What resolves through it                                                     | Unique |
| ------------------- | ---------------------------------------------------------------------------- | ------ |
| `_entity.did`       | an Actor's `subjectId` → who it names                                        | yes    |
| `_entity.successor` | an identity → the key that [may name its successor](#recording-it-on-a-card) | no     |
| `_app.did`          | an Actor's `principalId` → which app wrote it                                | yes    |
| `_app.appId`        | a verified principal → the `appId` it may claim                              | no     |

A binding is not a value a card happens to hold; it is what makes the card _about_ something. Two rules follow:

- **Immutable once set** — every field in the table, under the rule every [immutable field](./data-model.md#immutable-fields) follows. Adopting a value is a one-way step a card carrying none can still take, but a card that holds one never moves off it. This is the rule that stops an existing card being _moved_ onto a value — repointed at another key, or relabelled to claim another app's `appId` — which is impersonation by a quieter route than minting a card.
- **Unique within a stack** — the two `did` fields, the ones a lookup resolves _by_. A second card claiming a value already in use is refused with `StackConflictError`, on create and on update. A soft-deleted card keeps its claim: a deleted card is `undelete()`-able, so releasing the value on delete would let a new card take it and the old one come back beside it. Without uniqueness, "the Record whose `did` matches" has no single answer — and ambiguity is all an impersonating card needs.

**`_app.appId` is immutable but not unique**, and the asymmetry is load-bearing. Nothing resolves a card _by_ `appId`: the cross-check finds the card by `content.did` and only compares `appId` to what the principal claimed, so `_app.did` being unique already gives that lookup its single answer. Uniqueness on `appId` would add no disambiguation and would forbid a state the stack has to be able to reach — two cards naming the same software under different keys. `appId` is required, so a card for an app's new key necessarily repeats it, and without the exemption the replacement card that [key rotation](#deferred-key-rotation) calls for could not be written at all, nor the same app registered on a second device. Both cards are the owner's own to write, `_app` being ungrantable; what stays refused is moving an _existing_ card onto an `appId` it did not have. `_entity.successor` needs no uniqueness either: a commitment is its card's own `did`'s, which is already unique.

A subject whose key changes therefore gets a new card, matching this document's deferral of [key rotation](#deferred-key-rotation) — a new key is a new identity, not the same one relabelled. Records written under the old key keep pointing at the old card, which is what makes their attribution still resolvable.

**`_entity` stays grantable; `_app` does not.** Naming people is ordinary app work — a contacts app creates and relabels cards — so `_entity` cards are reachable by grant, fenced by the two binding rules and by who may set two values: the owner's own DID, below, and a [`successor`](#recording-it-on-a-card). Naming software is a trust decision about who may speak as what, so `_app` adds the owner-only rule above. The asymmetry is deliberate: both registries resolve a name, but only one of them is deciding whether to believe a claim.

Note the contrast with `handle`, where duplicates are explicitly fine on both `_entity` and `_group`. A handle is a display label nothing resolves by; the fields above are lookup keys a trust decision reads.

**One DID is reserved: the owner's own.** A card claiming `ownerEntityId` is refused to everyone but the owner acting alone, on create and on adoption, with `StackPermissionError`. The reservation exists because this is the one binding that feeds back into the stack's own identity: `ownerProfile` adopts whichever card holds the owner's DID rather than minting a second one, so a card written by someone else would _become_ the owner's profile, and uniqueness would then make that permanent. Every other DID stays open, which is the reach `_entity` is grantable for. The reservation follows `ownerEntityId`, so [succeeding the owner](#succeeding-the-owner) moves it to the new DID.

**Residual, stated rather than fixed:** the rules bind an _existing_ card, so a grantee holding `create` on `_entity@1` can still mint the _first_ card for any other DID no card names yet, with whatever display name they like. That is inherent to letting apps write contact cards at all; an owner who wants every petname to be their own choice should not grant `create` on `_entity`. The card is attributed to whoever wrote it — `createdBy.subjectId` names the grantee, not the owner — so a petname's provenance is always checkable. `_app` has no equivalent gap, being ungrantable.

The uniqueness check reads before it writes, so two creates racing on one value can both pass. Closing that properly means a unique index over a JSON field that each adapter would enforce separately, which is a decision about where uniqueness lives rather than a fix belonging to this rule.

**Resolving a DID to its `_entity` card is `getEntityByDid()`, not a hand-rolled query.** The rules above — family-wide, soft-deleted cards included — make "the card claiming this DID" single-valued, and getting any of them wrong produces the same wrong answer: reporting no profile for a DID that has one. `getEntityByDid(did)` and `getOwnerEntity()` (the owner's own DID, the one reserved above) live on `StackClient`, so both `Stack` and a scoped caller reach the same lookup. Under `ScopedStack`, the card is found as stored, then gated and presented as [`get()`](./versioning.md#the-tombstone-is-literal) is: a reader who may read a soft-deleted card gets its tombstone, the owner acting alone gets it whole, and only the owner acting alone finds an unlisted one. So `null` can mean the card is missing, unreadable, or (for anyone else) unlisted, never proof it doesn't exist. See `packages/core/src/stack/client.ts`.

## Group

A Group is a set of Entities, modeled as a Record of the built-in system type `_group`. Groups serve two distinct purposes, distinguished by a single optional field:

- **Permission group** — lives in a personal stack, used purely to manage access to Records. No shared stack. Lets you grant permissions to a set of Entities without listing them individually on every Record.
- **Collaborative group** — a Group that additionally owns its own Stack, used as a shared workspace. The presence of `stackUrl` in content is what makes a Group collaborative.

A permission group can be promoted to a collaborative group at any time by adding a `stackUrl` — no migration, no restructuring.

```ts
type GroupContent = {
  name: string; // Display name — human-friendly, not necessarily unique. e.g. "Jane's Book Club"
  handle?: string; // Short, conventionally URL-safe label. e.g. "janes-book-club". Optional.
  stackUrl?: string; // If present, this group owns a shared collaborative stack at this URL. Absent = permission-only group.
};
```

A group's `handle` is a label on the same terms as an entity's — unenforced, not a key, and not what addresses the group. A collaborative group is reached at its `stackUrl`; a permission group is referenced by its record id.

**Group identity.** "A group with cohesive identity" is anything that controls a key: a group can be given its own keypair (held by its admins), so it can be granted access, own a collaborative stack (`stackUrl`), and sign as itself. Membership associations list member DIDs, same as any other entity reference — no new machinery. Group key generation/custody is deferred; nothing here blocks it.

**Membership** is expressed via associations on the `_group` Record, using the existing Association model:

```ts
{ kind: "relationship", label: "member", target: { kind: "entity", entityId: "<DID>" } }
{ kind: "relationship", label: "admin",  target: { kind: "entity", entityId: "<DID>" } }
```

The `entity` target is what makes a roster a roster: membership names an identity, not a Record. A roster entry carrying a `record` target confers nothing, even if its `recordId` happens to equal a member's DID — see [Relationship targets](./data-model.md#relationship-targets).

This gives roles for free via association labels, and membership is queryable like any other Record data. There is no role hierarchy beyond this single distinction — matching the scale a Group actually serves (a small, cohesive set of Entities), not a general-purpose permissions system:

- **`member`** — counted by group ACLs (a permission element whose grantee is `{ kind: 'group', groupId, role: 'member' }`).
- **`admin`** — everything `member` gets, plus may manage the Group Record itself: update its content, add or remove roster (`member`/`admin`) associations, and delete it. An `admin` association implies `member` for every purpose, which is why `role: 'member'` on a grantee is the wider set and `role: 'admin'` the narrower.

**Removal from a roster withdraws what the roster conveyed**, a creator's standing to reshare what they wrote included, since that [needs read](./access-control.md#write-implies-read).

**A roster entry and a permission element are the same shape of edge.** Both are elements on the Record they govern, journalled and delta'd identically — see [Access control § Record-level permissions](./access-control.md#record-level-permissions). What separates them is the aspect: a roster is the Group's associations, moving through `editAssociations()`/`setAssociations()` under the Group's admin rule, and an ACL is its permissions, moving through `editAccess()`/`setAccess()` under the reshare rule.

**Role-gated group management.** Mutating a `_group` Record — `patchContent`, `setParent`, `setUnlisted`, `editAssociations`/`setAssociations` of roster associations, `editAccess`/`setAccess`, `delete`, `undelete` — requires the requester to be an `admin` of that Group, or the stack owner. This replaces the ordinary write-bit/grant check for `_group` Records specifically: membership rosters live on the very Record that write access would otherwise let a write-holder rewrite, so "can write this record" is deliberately not sufficient to add or remove members. `ScopedStack` enforces this — _who_ may write a `_group`; the invariant below is a separate question about _what_ a write may leave behind, and `Stack` enforces that for every requester including the owner. Under [delegation](./access-control.md#delegation-principal-and-subject) the subject must be an `admin` or the owner, and the principal must be the owner: a roster entry is roster-derived authority, which [never counts on the principal's side](./access-control.md#who-a-grant-reaches). So a contained app manages no Group, whatever roster it is on, and the owner's own software manages one only for a subject who could.

**A Group can ask for more than one admin.** The rule above is the default. A [charter](./charters.md) is a Record holding the Group's own rules: which roster changes take several admins or a vote of its members, and how long an admin's standing lasts. Wherever this page says `admin`, it means one whose [term](./charters.md#terms) has not run out.

**At least one `admin`, always.** A `_group` Record's roster carries at least one `admin` entry, and that is an invariant of the Record rather than a convenience at create time — no Group is ever management-orphaned. The stack owner can always manage any Group regardless of roster, per the owner's unconditional-access rule.

Three rules hold it, one per way a roster can change:

- **Create** stamps the creator — the **subject** — as the first `admin` (a `relationship` association added at create time), so the invariant is true from the Record's first version. A create needs a `create` grant on `_group@1`, or the owner, and because it writes a roster it is also asked the management rule above, of the Group it would make. Undelegated that always holds, since the creator is its stamped admin; under delegation it refuses an app principal, so no app creates a Group it could not then manage.
- **Any write that would leave the roster with no `admin`** is refused with `StackConflictError` — whether reached through `setAssociations()`, which replaces the roster wholesale, or through `editAssociations()`, which removes entries. The check reads the roster the write would _produce_, not the one it started from, which is what makes it precise: an `admin` may remove themselves while another remains, and may not remove the last one, without either case needing to name who is being removed.
- **Restore** never rolls the roster back at all — see [Restore semantics](./versioning.md#restore-semantics). A Group's content rolls back; its roster is authority and changes only deliberately. So no restore can empty a roster, and none has to be refused to keep from it.

**The owner does not bypass this.** They can already manage any Group, so the rule costs them nothing they wanted — and a bypass would mean nothing downstream could rely on the invariant, which is most of what it is for.

### Deleting a Group withdraws it

**A soft-deleted `_group` Record carries no roster.** Every place a roster is _resolved_ — a record-level permission's [`group` grantee](./access-control.md#record-level-permissions), a [group-targeted grant](./access-control.md#type-level-grants), and the coverage arm of `listTypeGrants()` — reads a tombstone as naming nobody, so the Group reaches no one for as long as it stands deleted. `undelete()` restores the Group and everything it conveyed, exactly as `undelete()` on a `_grant` Record restores what `revokeType()` withdrew: deleting is how each of the two authority families is withdrawn, and it is recoverable in both.

This is the same rule the family check states, at the other end of the Record's life. A `groupId` naming a Record outside the `_group` family confers nothing because it was never a roster; one naming a tombstone confers nothing because it has stopped being one. Neither is refused at the write — a grantee is resolved on the permission path, never asserted on a write — so both simply deny.

**Management is the exception, and it is what makes the withdrawal recoverable.** The admin rule above reads the roster off the `_group` Record the request already named, rather than resolving it from elsewhere, so an `admin` still manages a Group they have deleted and can `undelete()` it. Were that not so, a Group would be recoverable only by the stack owner, and an admin deleting one would be discarding it rather than withdrawing it.

A **purge** needs no rule of its own: it destroys the Record, so there is nothing left to resolve.

**Taken together the three rules close the invariant by construction**: every `_group` Record holds an `admin` from its first version, no write moves the roster to zero, and no restore moves the roster at all. An admin-less roster is therefore not a state the API can reach — only a direct adapter write, which is [full trust](./access-control.md#the-write-bit-a-recoverability-trust-model) and outside every invariant, can manufacture one. Because the check reads the post-state it still does the right thing if one ever appears — a roster-replacing write naming an incoming `admin` is permitted, one that leaves it admin-less is refused — but that is a property falling out of the framing, not a repair path the rules promise.

What this does **not** promise: that an `admin` is _reachable_, or still in their term, since the invariant counts the entries a roster stores. An admin who loses their key, or leaves, strands a Group as thoroughly as an empty roster would — the invariant closes an accidental write, not the general problem of custody. An `admin` may also demote every other `admin`; concentrating the role is a management decision the roster is there to express, not a violation.

**Roster resolution is `ScopedStack`'s**: it fetches the `_group` Record and walks its `relationship` associations, so a server built on it inherits the rule. A `_group` Record in a different stack from the Record it governs is not resolved — see [Access control § Known limitation](./access-control.md#known-limitation).

**Open question, deliberately not resolved here:** the roles above describe who may manage the Group _Record_. In the stack a Group owns, who may act as it is settled by [the delegations its key signs](./access-control.md#acting-as-the-owner). A Group that holds its own key will eventually need to answer the same elsewhere — who may accept grants on its behalf, or speak for it to other stacks. That's a distinct question from record management and isn't foreclosed by this definition.

### The stack's own roster

**`_config.rosterId` names the one `_group` Record that says who the stack's members are.** Any stack may hold many `_group` Records, and nothing about a Group itself marks it as the stack's own; the designation does. It is optional, and a stack without one has an owner and no recorded members.

- **The designated roster is authoritative for the group's membership.** A `_group` with a `stackUrl` in someone's personal stack is a pointer to the collaborative stack, and its associations say nothing about who belongs there.
- **Its admins manage it as admins of any Group do.** The [management rule](#group) is unchanged by designation, which gives them no owner authority: they cannot change `_config`, or which Group it names.
- **Every other `_group` in the stack is the owner's own list**, under the same rules as in a stack with no designation.
- **Its admins are the only ones who may act as the owner by signed delegation.** A signed delegation whose subject is the stack's owner [holds only while its principal is an `admin` here](./access-control.md#acting-as-the-owner), so removing someone cuts theirs off without the owner's key. That only withdraws authority: issuing the delegation still needs the key, and roster-derived authority [never counts on the principal's side](./access-control.md#who-a-grant-reaches), this roster's included.
- **Its members can read the governance changes made while they were members**: [the governance log](./journal.md#the-governance-log) covers this roster, its [charter](./charters.md), the grants naming it, and each change of designation.

**Only the owner acting alone sets, changes or clears it**, with `patchContent()` on `_config`; clearing is [a patch to `null`](./data-model.md#absent-content-fields). `ScopedStack` refuses everyone else with `StackPermissionError`: a member, an admin of the named Group, and any delegated caller, one acting for the owner included. See [Access control § What a grant covers](./access-control.md#what-a-grant-covers).

**The roster named is a live `_group` in this stack.** Two rules hold that, and `Stack` asks both of every requester:

- **A write to `_config` that leaves a `rosterId`** is refused with `StackValidationError` when the value is not a well-formed Record ID, and with `StackConflictError` when it names no live `_group`: a missing Record, a soft-deleted one, or one of another family. `restoreVersion()` is asked like any other write, so a snapshot naming a Group deleted since cannot be restored.
- **The designated roster cannot be soft-deleted, purged or migrated out of `_group`** while `_config` names it. Each is refused with `StackConflictError`; clear or change the designation first. The owner does not bypass this, for the reason they do not bypass [the at-least-one-admin invariant](#group): nothing downstream could rely on the rule otherwise.

#### Finding the roster

**`getStackRoster()` returns the designated `_group` Record, or `null`.** It lives on `StackClient`, because a member needs the roster and cannot get to it otherwise: no query returns `_config`, and reading it is not a member's business. Over the wire it is [`GET /roster`](./wire-format.md#roster).

- **It is gated and presented as `get()` on that Record is.** Designation confers no read, on the roster's members included. A stack whose members should see it gives the Group a `read` permission whose [grantee](./access-control.md#record-level-permissions) is the Group itself, at `role: 'member'`.
- **A soft-deleted roster is returned**, as [`getEntityByDid()`](#did-bindings) returns a soft-deleted card: [its tombstone](./versioning.md#the-tombstone-is-literal), or the Record whole to the owner acting alone. Only a direct adapter write produces one, since a designated roster cannot be deleted.
- **`null` never proves there is no roster.** Under `ScopedStack` it means none is designated or the requester cannot read the one that is, and the two are not told apart.

A `Stack` whose adapter has its own `getStackRoster()` asks that: `APIAdapter` connects as a requester who may not read `_config`, so the server resolves the designation.

## Authentication: challenge–response

Token issuance is not an out-of-band secret handoff, and the handshake that replaces one is a **normative wire contract** — [Wire format § Authentication](./wire-format.md#authentication) pins the endpoints, the signed payload, and the error vocabulary. It has to be normative to be worth anything: a client that must be handed a token by some server-specific means is back to an out-of-band handoff, for every server. In outline:

1. Client requests a nonce for its DID: `POST /auth/challenge { did }` → server responds `{ nonce, expiresAt }`.
2. Client signs a domain-separated payload binding the server's origin, its DID and the nonce — `buildAuthChallengePayload()` builds it, `signAuthChallenge()` signs it — and sends the signature back: `POST /auth/token { did, nonce, signature }`.
3. Server verifies the signature against the payload it builds itself, with `verifyAuthChallenge()`, and, on success, calls `StackTokenStore.createToken({ subjectId: did })` and returns the bearer token.

**Which keys a server authenticates is one answer.** Without help, `verifyAuthChallenge()` verifies an Ed25519 `did:key`, which needs no lookup since the public key is decoded from the DID string, and refuses any other DID. A server may supply a `verifyDid` callback, which then decides every DID. A server accepting [signed delegations](./access-control.md#signed-delegations) passes `@haverstack/ucan`'s `didVerifier({ resolveKey })`, built from the same `resolveKey` its chain validation uses, so it authenticates as principals exactly the identities it accepts as issuers: every `did:key` type UCAN requires, and any other DID that resolver finds.

`@haverstack/core/wire` supplies both halves of steps 2 and 3 and runs no server; a server implementation brings the endpoints, nonce storage and single-use enforcement.

"Access granted to the holder of key X" is verifiable with no provider, no email loop, no OAuth.

**What the handshake does not establish is delegation.** Proving key possession proves the principal — it says nothing about whom that key may act for, and an app that could name its own subject would be choosing its own authority. So the handshake alone never delegates. A binding reaches a session one of two ways: the subject signs a delegation to the app, which `/auth/token` accepts beside the handshake ([Wire format § The handshake](./wire-format.md#the-handshake)) and the server passes to `asActor()` as a [signed delegation](./access-control.md#signed-delegations), or the owner asserts it out of band, which is safe unproven because [effective authority is the intersection](./access-control.md#delegation-principal-and-subject) of both parties' grants.

**The handshake authenticates the client to the server, and not the reverse.** A server proves nothing about itself here beyond holding the URL you dialed — it cannot, holding none of the owner's keys — which is why the signed payload binds the server's origin: see [Wire format § Identity is trusted on transport](./wire-format.md#identity-is-trusted-on-transport) for what that buys and what stays open.

**Verified-but-ungranted is distinguishable from anonymous.** Verification establishes "this requester controls the key behind this identifier, and will be the same someone next time" — exactly the line a Grant's `{ kind: 'authenticated' }` tier depends on. Concretely: anonymous → **401**; verified-but-ungranted → **403** (see [Wire format § Error responses](./wire-format.md#error-responses)). Verified ≠ trusted, or even human — DIDs are free to mint, so this is about stability and accountability of the identifier, not vetting of the person. Default grants remain appropriate only for low-stakes actions; anything of consequence should be granted to specific known DIDs. Servers SHOULD log the requester DID on denied-but-verified requests — actionable signal that plain anonymous noise isn't.

## Successor commitment

A `did:key` can't change its key, so an identity meant to last names its successor while it still can: when it is created, it signs a delegation to a second key that is kept offline. If the first key is lost or compromised, the second names the identity's new DID. Both statements are [UCAN delegations](./access-control.md#signed-delegations) of one command, `/haverstack/identity/succeed`, so there is no format of Haverstack's own to sign or verify:

| Field        | The commitment                                      | The succession                        |
| ------------ | --------------------------------------------------- | ------------------------------------- |
| `iss`        | the identity's DID                                  | the successor key's DID               |
| `sub`        | the identity's DID                                  | the identity's DID                    |
| `aud`        | the successor key's DID, an Ed25519 `did:key`       | the new DID                           |
| `cmd`        | `/haverstack/identity/succeed`                      | `/haverstack/identity/succeed`        |
| `pol`        | empty                                               | empty                                 |
| `exp`, `nbf` | neither, since it may be needed at any time         | `exp` allowed                         |
| Signed       | when the identity is created, by the identity's key | when it is needed, by the offline key |

`@haverstack/ucan` issues them with `issueSuccessorCommitment()` and `issueSuccession()`, which `@haverstack/keys` calls when it creates an identity and when it recovers one. The offline key signs nothing until it is needed, and the commitment holds no secret, but the succession can't be proven without it, so it has to be kept where losing the identity's key doesn't lose it too.

**A succession is a delegation chain like any other.** `[commitment, succession]`, root first, runs from the old DID as its subject to the new DID as its audience, and is validated by the same signature and link checks. `delegationVerifier()` reports it with `kind: 'succession'`, its subject, its audience as `principalId`, its time bounds and each link's CID. It reports each link's issuer too. Its bounds and the stack's [`_revocation` Records](./access-control.md#revoking-a-delegation) apply as they do to every chain. The verifier reports what they are checked against and enforces neither: [`succeed()`](#succession) checks both, and so must anything else that acts on a succession. The commitment alone is also such a chain, ending at the successor key itself.

**A valid chain doesn't show which commitment came first.** Someone who steals the identity's key can sign a rival commitment to a successor of their own, and a succession from it validates equally well. Nothing in either chain says which commitment is the original, so a valid succession alone doesn't settle who follows a compromised identity. What a stack can hold it against is the commitment [it recorded on the identity's card](#recording-it-on-a-card).

**It authorizes no record verb.** A chain is [one kind or the other](./access-control.md#one-kind-of-chain), and a session carrying a succession is refused with `DelegationRefusedError`.

### Recording it on a card

**An `_entity` card's `successor` holds the commitment for the DID it names**: the one envelope, base64url-encoded as a [delegation chain's links are on the wire](./wire-format.md#the-handshake). A stack that records it when it first cards an identity has an answer to which commitment came first, as far as that stack saw.

**It is a [binding](#did-bindings), under the rules every binding follows.** A card without one may adopt one once. After that, every write that would change or remove it is refused with `StackConflictError`, `restoreVersion()` of a snapshot without it included, so a card stays on the commitment it recorded. A write carrying it unchanged is not setting it.

**Only two requesters may set it: the owner, and the DID the card names, each [acting alone](./access-control.md#delegation-principal-and-subject).** `ScopedStack` refuses everyone else with `StackPermissionError`, a grantee who may write the card's other fields and any delegated caller included. This is a fence on top of the ordinary write gate, so the identity still needs `write` on its card, or a grant, to reach it.

**The value is checked when it is set**, with the `verifyDelegation` callback the stack was opened with. The write is refused with `StackConflictError` unless all of these hold:

- The stack was opened with `verifyDelegation`. One without it can't check a commitment, so it refuses every write that sets one. A card already carrying one stays writable there.
- The card's `did` is a `did:key`. A method that rotates its keys keeps its DID and needs no successor.
- The value reads as a succession of exactly one link, whose subject is the card's `did`.
- That `did` is not the `to` of a [`_succession`](#succession-is-one-shot), a soft-deleted one included.

A commitment's time bounds and revocations are not checked here: as with any succession, they are for whoever acts on it, which here is [`succeed()`](#succession).

**Residual, stated rather than fixed: the first commitment a stack records is not always the first one signed.** A stack that first cards an identity after its key leaked, or whose card for it carries no `successor` yet, may record an attacker's commitment. It is signed by the identity's real key, so nothing in it gives that away, and immutability then keeps it. Recording the commitment when the identity is created, with `ownerProfile` for the owner's own, is what closes the window.

## Succession

**`succeed(chain)` records that one identity follows another.** The chain is `[commitment, succession, ...]`, the encoded envelopes root first: `from` is its subject and `to` its audience. It writes one `_succession` Record and returns it:

```ts
type SuccessionContent = {
  from: EntityId; // the old DID
  to: EntityId; // the DID that follows it
  commitment: string; // the CID of the chain's root
};
```

**The chain is held to the rules every delegation chain is.** Each failure is refused with `DelegationRefusedError`:

- **It is read by the stack's `verifyDelegation`**, and must be of the succession [kind](./access-control.md#one-kind-of-chain). A stack opened without a verifier records no succession. The commitment alone is refused as well: it ends at the offline key and names no new identity, and since it is on the card for any reader to copy, it proves nothing about whoever hands it over.
- **Its time bounds and revocations are checked** as a session's chain is: one clock, sixty seconds of skew, and no link named by a live [`_revocation`](./access-control.md#revoking-a-delegation).
- **Its holder presents it**, and the holder of a chain is its audience. Through `asActor(session)` the session's subject must be `to`; a session for anyone else, the owner included, is refused. No other standing is asked. An unscoped `Stack` is full trust and takes the chain as given.

**What it contradicts in the stack is refused with `StackConflictError`:**

- No `_entity` card for `from`, or a card recording no [`successor`](#recording-it-on-a-card).
- A root whose CID is not that of the commitment the card records. This is what a [rival commitment](#successor-commitment) signed with a stolen key fails.
- `from` has already succeeded, `to` is `from`, or `to` has itself been succeeded.
- `to`'s card already carries a `successor`: see [below](#succession-is-one-shot).

**A `_succession` never changes.** `succeed()` is the only verb that writes the family. `Stack` refuses every other write, deleting and purging included, with `StackConflictError`, so the refusal binds the owner too, and `grantType()` [refuses the family](./access-control.md#what-a-grant-covers). There is one per `from`, and a soft-deleted one, which only a direct adapter write can leave, still holds its claim, as a [binding](#did-bindings) does. As with bindings, the check reads before it writes, so two successions of one DID racing each other can both pass.

**`to` gets a card and `from` keeps its own.** If no card claims `to`, `succeed()` creates one with the old card's `name` and `handle`, unlisted if the old one is. The old card stays as it is, because Records written by the old DID are still attributed to it.

**It is safe to retry.** The `_succession` is written first, then the card, then [ownership](#succeeding-the-owner) if `from` holds it, then [the references that move](#what-moves-and-what-stays). An adapter write is [atomic for one Record](./adapters.md#interface-split) and never for several, so a failure can leave some references moved and others not. Once the `_succession` exists, a chain naming the same `from`, `to` and commitment finishes whatever is left and returns that Record. Its bounds and revocations are not asked again, since they were when it was recorded, so a succession that has since expired can still be finished.

**Delegations `from` issued end.** A record delegation with any link issued by `from` is [refused from the next operation](./access-control.md#delegations-end-at-succession). The new identity issues them again.

**A served stack takes one at [`POST /identity/succeed`](./wire-format.md#succession)**, from a session for `to`. A server refuses a `_succession` sent to `POST /records` as it refuses any other write of the family.

### What moves and what stays

**Authority follows the identity, and attribution records who signed at the time.** `succeed()` rewrites every live reference that gives `from` authority, unlisted Records included, so that it names `to`:

| Reference                                                                                    | How it moves                                                                                                             |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| A [`_grant`](./access-control.md#type-level-grants) whose grantee is `from`                  | Its `grantee` is patched. If `to` already holds a grant of the same family and actions, it is soft-deleted instead       |
| A [permission element](./access-control.md#record-level-permissions) whose grantee is `from` | Replaced by one edit. If `to` already holds the same element, one is left                                                |
| A `member` or `admin` [roster entry](#group) for `from`                                      | The same. The two DIDs change places in one write, so a roster with `from` as its only `admin` is never left without one |

**Each move is an ordinary write**: journalled, announced on the feed, and attributed to the session that presented the chain, or to nobody on an unscoped `Stack`. A patched or withdrawn `_grant` gains a version as any other does, and the other two [never bump](./versioning.md#version-history).

**These stay as they are:**

- **Attribution.** `createdBy`, `updatedBy`, journal actors and version snapshots go on naming `from`, and a [`createdBy` filter](./data-model.md#filter) matches them as stored. What authorship confers does follow the identity, with nothing rewritten: for an access decision, `to` is the author of what `from` wrote, and `from` is not. See [Access control § Authorship follows a succession](./access-control.md#authorship-follows-a-succession).
- **Every other mention.** A relationship to `from` that is not a roster entry is data, and so is a DID in content.
- **The past.** Which [governance log](./journal.md#who-sees-which-entries) entries a member sees follows the DID the roster held at the time, so `to` sees them from the succession on.
- **Soft-deleted Records**, which [refuse edits](./versioning.md#mutations-are-refused-not-applied-to-a-tombstone). One that is undeleted later names `from` again, as does a `_grant` restored to an earlier version. Calling `succeed()` again with the same chain moves it.

Nothing redirects a later write. A grant made to `from` after its succession reaches `from`, until the next such call.

### Succeeding the owner

**When `from` is the stack's owner, `succeed()` sets `_config.ownerEntityId` to `to`.** It is [the only change that field ever takes](./data-model.md#immutable-fields), and it needs no standing beyond the chain's: the commitment recorded on the owner's card is what the old identity signed to allow it. The write is an ordinary version of `_config`, journalled and announced as [every move](#what-moves-and-what-stays) is.

- **`to` is the owner and `from` is not.** Owner standing is read from `ownerEntityId` as each operation begins, so a session for `from` has none at its next operation and a subscription none at its next delivery. A session for `to` has it from the same moment, one already in hand included.
- **References naming `from` move as anyone's do.** The owner needs none of them, but an unscoped `Stack` stamps the owner as `admin` of the Groups it creates, so entries left behind would go on giving the old key authority.
- **The reserved DID is `to`.** Only the owner acting alone may write a card claiming it, under the [binding rules](#did-bindings). `from` is a DID like any other, held only by its card being unique.
- **`to`'s card is the owner's card**, returned by `getOwnerEntity()` and adopted by `ownerProfile` on the next open. The card is written before `ownerEntityId` moves, so the new owner always has one. A card already claiming `to` is adopted, whoever wrote it: refusing it would let anyone who can create cards block the succession. The owner can relabel it.

**Whoever names the owner's DID from outside has to update it.** That is a client pinning a server with `APIAdapter`'s [`ownerEntityId` option](./wire-format.md#identity-is-trusted-on-transport), and an app passing a plain-string `ownerEntityId` to a [local adapter's `open()`](./adapters.md#construction). Both fail with `OwnerMismatchError` until they expect `to`, and the error can't tell a succession from a misdirected server. `getSuccession()` on another stack they trust, or the owner's word, can.

The new owner can't be succeeded in turn, since [succession is one-shot](#succession-is-one-shot).

### Succession is one-shot

**An identity that has succeeded another commits to no successor of its own.** Once a `did:key` is a `to`, its card may never adopt a `successor`, and `succeed()` refuses a `to` whose card already has one, so the order of the two writes doesn't matter. A successor committing to its own successor would make a chain of rotations, which is a rotation method of Haverstack's own. An identity that expects to change keys more than once wants a [DID method that rotates](#deferred-key-rotation).

### Following an old DID

**`getSuccession(did)` returns `{ from, to }`, or `null`.** It is on `StackClient`, so a reader who meets an old DID on a Record can find the identity that follows it. One step is always the whole way, since succession is one-shot.

Under `ScopedStack` it answers whoever can read the card for `did`, found and gated as [`getEntityByDid()`](#did-bindings) does. The `_succession` Record itself can't be granted, and who follows an identity belongs with what its card says about it. So `null` can mean that nobody follows `did` or that the requester can't read its card, never proof that nobody does.

## Deferred: key rotation

With pure `did:key`, identity _is_ the key: lose it and you're a new identity. For individuals and small groups who know each other, that's a recoverable social event ("new key, it's me" over a trusted channel; contacts card the new key), not a protocol failure. Carding it is a new `_entity` record rather than an edit to the old one — [`did` is immutable once set](#did-bindings), which is the same rule that lets an app's replacement card carry the `appId` its predecessor already claimed. A [successor commitment](#successor-commitment) lets the old identity's own signature say which new one follows it, and [`succeed()`](#succession) records it, once. That rotates nothing: the new DID is a different identity with a card of its own. Rotation is a property of a DID method rather than of the stack: a method that rotates keeps one DID across its keys, so `did` stays immutable and the card, grants and roster entries naming it stay put. Such DIDs are already valid `entityId` values, and core verifies them through a resolver the caller supplies (`verifyAuthChallenge()`'s `verifyDid`), decoding only `did:key` itself. Multi-device works without rotation in the meantime: the identity key bootstraps a session per device via challenge–response; devices hold revocable tokens, never the key.

**Deferred alongside it: proving a server↔owner binding.** A server states which owner's stack it hosts and signs nothing, because it holds none of the owner's keys ([Wire format § Identity is trusted on transport](./wire-format.md#identity-is-trusted-on-transport)). Closing that needs a delegation the owner signs, naming a key the server holds, so the server speaks for the owner without holding the owner's key. Until then a client's recourse is `APIAdapter`'s `ownerEntityId` option: state the DID you expect, and refuse a server that reports a different one. After [the owner's succession](#succeeding-the-owner) that is the new DID.
