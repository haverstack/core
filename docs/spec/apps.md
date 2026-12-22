# App installs

An app the owner does not run — one that holds its own key and reaches the stack through `APIAdapter` (see [Identity § Two ways an app reaches a stack](./identity.md#two-ways-an-app-reaches-a-stack)) — knows its schema but cannot define it, since [defining a Type is owner-acting-alone](./access-control.md#what-a-grant-covers). Every such app needs the same owner-side steps: define its types, register its key on an `_app` card, grant that key the types it needs. An **install** is those steps as one reviewable act, and a Record that remembers what was approved.

The app ships a **manifest** — a request. What the stack stores is the owner's **approval** of it, as an `_install` Record. The owner reviews a plan of what applying the manifest would change, then applies exactly that plan.

```ts
type AppManifest = {
  appId: AppId; // reverse-DNS, as on an _app card
  name: string;
  version?: string;
  types: DefineTypeOptions[]; // the types the app defines; a type handle is one
  requests: InstallRequest[]; // the grants its keys hold
};

type InstallRequest = { baseId: BaseId; actions: GrantAction[] };

const plan = await stack.planInstall(manifest, { did: appDid });
// …show the plan to the owner…
await stack.installApp(manifest, { did: appDid, fingerprint: plan.fingerprint });
```

Migrations are not part of a manifest. They are app code, passed to `Stack.open()` on every startup (see [Data model § Type migrations](./data-model.md#type-migrations)), and the app runs them itself — see [Migrating an installed app's types](#migrating-an-installed-apps-types).

`planInstall()`, `installApp()` and `uninstallApp()` live on `Stack` and are absent from `StackClient`, like `grantType()`: they are the owner's half of an install, which no session asks (see [Access control § Serving requests](./access-control.md#serving-requests)). An app reaches them only through the request it can make over the wire — see [Over the wire](#over-the-wire).

## The `_install` record

```ts
type InstallContent = {
  appId: AppId; // a binding: immutable, unique among installs
  name: string;
  version?: string;
  defines: TypeId[]; // every version the owner has approved
  requests: InstallRequest[]; // the grants each of the app's keys holds
};
```

`_install@1` is a system type, pre-seeded with the others ([Data model § System types](./data-model.md#system-types)). It is integrity-bearing in the way `_grant` is — it decides which grants exist and who may commit migrations — and is protected the same way:

- **It cannot be granted.** `grantType()` refuses `_install` beside `_grant`, `_config` and `_app` (see [Access control § What a grant covers](./access-control.md#what-a-grant-covers)), and a `request` naming any of the four is refused at the write.
- **Its `requests` are held to a manifest's rules.** Every write checks them as `planInstall()` checks a manifest's: each a grant `grantType()` would accept, and each family requested once. A `defines` entry listed twice is refused with them, as a type listed twice in a manifest is.
- **Only the owner acting alone writes one.** `ScopedStack` refuses every write to an `_install` Record on the same terms as a `_grant` Record, whatever the Record's own `permissions` say.
- **`appId` is a binding**, immutable and unique on the terms [Identity § DID bindings](./identity.md#did-bindings) sets out: one install answers for each app, and an existing install cannot be relabelled to answer for another.
- **It claims only its own families.** Every `defines` entry must be a versioned TypeId in the install's own namespace (see [Who owns a family](#who-owns-a-family)); anything else is refused with `StackValidationError` on create, patch, migration and restore alike. `appId` being unique is what makes each family's owner single.

Every `request` must name a family and actions from the grant vocabulary; `StackValidationError` otherwise.

**An install and an `_app` card answer different questions.** A card is one per _key_: an app on two devices, or after a key change, has two cards sharing an `appId`. An install is one per _software_. A card says who a key is; an install says what the owner agreed to let that software do. They are linked rather than merged so neither has to answer the other's question.

**Associations hold the links.** An install carries a `relationship` labelled `install.app` to each `_app` card it was installed for, and one labelled `install.grant` to each `_grant` Record it produced. That is what tells a grant the install made from one the owner wrote by hand, and it is what uninstalling withdraws.

**Version history is the upgrade log.** Applying a changed manifest patches the install, so what was approved at any earlier point is a [version](./versioning.md#version-history) of it.

## Who owns a family

**A family belongs to the app whose `appId` is its namespace** — the part of the `BaseId` before the `/`. `com.example.notes/note` is `com.example.notes`'s, whether or not that app is installed, so ownership never depends on which app reached a stack first. A Type's namespace is already how its author is named ([Data model § Types](./data-model.md#types)); an install only makes that enforceable.

Two kinds of family belong to no app. **System families** (`_entity`, `_grant`, …) are the library's. **Commons families** (`org.haverstack/…`) are governed in the open by the [Schema Commons](../commons/README.md), precisely so that no single app controls a shape every app reads. A manifest may list commons types so that installing it defines them, but defining one claims nothing, and no app may migrate a commons family.

**Using a family is a request; owning one is control of its schema.** Any app may ask for grants on any grantable family — another app's, a commons one, `_entity` — and the owner sees each such request, with the family's owner, in the plan. Only the owner of a family defines its versions and migrates its records, so two apps can never publish rival versions of the same family. An app that wants to add to records it does not own defines a family of its own and links its records to them with `relationship` associations; the shared family is untouched.

**Residual, stated rather than fixed:** `appId` is the app's own claim. Any key can present a manifest under `com.example.notes`. Where that app is not installed, approving it gives the key the app's families. Where it is, approving it links the key to the existing install: the key is registered as that app, holds its grants and may migrate its types, and the manifest's `requests` replace those of every key already linked. The plan names the `appId` asking and the keys already linked, so the owner is the check. Proving who publishes an app is deferred alongside [key rotation](./identity.md#deferred-key-rotation), which is the same problem: tying a key to an identity that outlives it.

## Plan, then apply

`planInstall(manifest, { did })` writes nothing. It reports what applying the manifest for that key would change:

```ts
type InstallPlan = {
  manifest: AppManifest;
  did: EntityId;
  existing: (StackRecord & { content: InstallContent }) | null;
  newFamilies: BaseId[]; // families the install would claim for the first time
  newVersions: TypeId[]; // versions not yet in `defines`
  requestsAdded: InstallRequest[];
  requestsRemoved: InstallRequest[];
  foreignRequests: (InstallRequest & { owner: AppId | 'commons' | 'system' | null })[];
  typeChanges: { id: TypeId; change: 'new' | 'schema' | 'name' }[]; // types installApp() would write
  newKey: boolean; // whether `did` is not yet linked, or linked through a soft-deleted `_app` card
  linkedKeys: EntityId[]; // keys already linked, whose grants the plan also sets
  fingerprint: string; // names this plan, for installApp() to apply only while it still holds
};
```

`typeChanges` lists every manifest type whose definition would write — not yet defined, or defined with a different schema or name — commons types included. Defining a commons type claims nothing, but the first definition of a version fixes its shape for every app that reads it, so the owner sees it like any other.

A key whose `_app` card the owner soft-deleted counts as new: `installApp()` undeletes the card and restores its grants, so the owner approves that as they would a key never seen before, and the plan is never empty. `linkedKeys` lists only keys with a live card.

`linkedKeys` matters most beside `newKey`: a new key on an existing install joins those keys as the same app (see [Who owns a family](#who-owns-a-family)), and `requestsAdded` and `requestsRemoved` apply to all of them.

`foreignRequests` are the requests on families outside the app's own namespace, each naming the family's [owner](#who-owns-a-family): another app's `appId`, `'commons'`, `'system'`, or `null` for a family with no namespace. They are the requests an approval most needs to show — an app asking to read another app's records, or `_entity`, is asking for reach beyond its own data.

An app that uploads files requests `_attachment`. Each upload creates an [`_attachment` record](./attachments.md#the-_attachment-record-type), and a request covers one family, so a request on the family whose records reference the file does not cover the upload: the manifest lists `{ baseId: '_attachment', actions: ['create', 'read-own'] }` as well. `create` admits the upload. `read-own` lets the app read the `_attachment` record back and, when it acts for someone else, [reach the uploaded file](./attachments.md#stack-vs-scopedstack-methods) to attach it to a record. `planInstall()` shows it in `foreignRequests`, owned by `'system'`.

It refuses what no approval could make valid: a type outside the app's own namespace and the commons (`StackValidationError` — use a request instead), a type whose schema [`defineType()` would refuse](./data-model.md#types) or that is listed twice (`StackValidationError`), a type already defined whose new schema is not [additive](./data-model.md#schema-drift-detection) (`StackSchemaDriftError`), a request [`grantType()` would refuse](./access-control.md#type-level-grants) or a family requested twice (`StackValidationError`), and a `did` whose `_app` card names a different `appId` (`StackConflictError`).

`installApp(manifest, { did, fingerprint })` applies the manifest:

1. Defines each of the manifest's types. The plan has already refused a schema `defineType()` would, so a manifest's types are written all or none.
2. Registers the key on an `_app` card when it has none, undeleting a soft-deleted one. An existing card's `name` is left alone: it is the owner's label.
3. Creates the install, or patches it — undeleting it first if it was uninstalled. `defines` gains the manifest's versions and never loses any, since a Type once defined stays defined; `requests` becomes the manifest's.
4. Brings the grants of **every** key linked to the install to exactly `requests`: a grant no longer requested is revoked, a missing one is written, and the links follow.

**Nothing is applied that was not approved.** Every apply names the plan it approves: `installApp()` plans the manifest again for `did` and refuses with `StackConflictError` unless the result is the plan whose `fingerprint` it was given — the install changing, a type being defined, or a key being linked since the owner saw it. A caller applying in the same breath passes the plan's own `fingerprint`; a server that shows the owner a plan in one request and applies it in another carries the fingerprint between them, holding only the manifest and the key. Either way the remedy is the same: plan again and show the owner the new plan.

**A fingerprint names the plan the owner saw, in canonical form.** It is a SHA-256 over the plan as `planInstall()` reports it — the manifest, the key, the change lists, `newKey`, `linkedKeys`, and the existing install's `name`, `version` and deleted state — in the canonical form core's other hashes use, as a [`schemaHash`](./data-model.md#schema-drift-detection) names a schema: each type taken by its `id`, `name`, `migratesFrom` and `schemaHash`, every list as a set, and keys in one fixed order. No Record's `version` is in it: an edit no plan shows — the owner relabelling an `_app` card, say — leaves a pending approval standing, and one that changes what applying would do changes the plan. Two plans share a fingerprint only when they show the owner the same thing as core compares it, so an approval of one manifest never applies another, and a manifest whose keys or lists a store has reordered is the same plan. What is applied is the manifest as given, as a schema is stored as written.

**A stale approval is a conflict.** [Versioning](./versioning.md#optimistic-concurrency-ifversion) separates the two refusals by recovery: `StackConflictError` when the caller must fix its input, `StackVersionConflictError` when it may retry after re-reading. A stale approval is the first: the approval itself is the input, and retrying with the re-planned manifest would apply what the owner never saw. The fix is a new approval of the new plan.

`installApp()` applies the copy of the manifest its own planning made, and only once that plan's fingerprint is the approved one, so changing the caller's object or a plan's `manifest` afterwards changes nothing that is applied. Re-applying a manifest whose plan is empty changes nothing. A plan is empty only when the manifest's `name` and `version` are also the install's, so an upgrade that changes only those still reaches the owner.

**Residual, stated rather than fixed:** the check plans and then applies, so a write landing between the two — a type defined, a key linked — is applied over rather than refused. [`ifVersion`](./versioning.md#optimistic-concurrency-ifversion) closes the same window for a Record by checking inside the write; an install spans many writes, and nothing holds the stack still across them. The window is the length of one `installApp()` call, and everything a plan reads — Types, `_app` cards, `_install` and `_grant` Records — only the owner writes.

## Migrating an installed app's types

[Migration is owner-acting-alone](./access-control.md#what-a-grant-covers), and an installed app's migrations are its own code, which the owner should not have to run with owner authority. An install closes the gap: a contained app may commit migrations within its own families. `ScopedStack.commitMigration()` — and so `migrateAll()` run by the app over `APIAdapter`, which commits through `POST /records/:id/migrate` — admits a request that is not the owner acting alone when **all** of these hold:

1. The source and target families are both in the namespace of one live install, and both in its `defines`.
2. The target TypeId is in that install's `defines` — a version the owner approved.
3. The requester holds `update-any` on each family through a grant naming its DID directly. Default and group grants do not count, on the terms they do not count for [a principal](./access-control.md#who-a-grant-reaches). The manifest has to request it, so the plan shows it.
4. The requester is acting alone — not delegated — as the DID of an `_app` card linked to the install.

The new content is held to the [file-reference gate](./access-control.md#reference-creation-gating) a create applies: every `file-ref` field must name a file the app can already read, so a migration cannot point a Record at someone else's attachment.

The Record must also be live. The owner may migrate a soft-deleted Record, but an app cannot read one, so its migration is refused with `StackConflictError` until the Record is undeleted.

The reasons migration is otherwise owner-only do not reach this case. A migration that crosses into `_attachment` or moves a DID binding needs a system family at one end, and no install can claim one; nor can it claim a commons family, which every app reads. Ordinary write access is not consent to move a Record between versions; the owner's approval of the version is. Every migration still snapshots the Record's prior content and type to [version history](./versioning.md#version-history), so it stays recoverable like any other write.

Approving a new version is therefore also approving its migration. Until the owner approves it, the app reads records at the older version through [`presentAt: 'latest'`](./data-model.md#type-migrations).

**The app sweeps what it can see.** `migrateAll()` ordinarily sweeps every record of the family, deleted and unlisted included. A non-owner can do neither: `includeUnlisted` is [owner-only](./unlisted.md#includeunlisted-is-owner-only), and a soft-deleted record reaches it as a [tombstone](./versioning.md#the-tombstone-is-literal) with no content to migrate. So the app passes `sweep: 'listed'`:

```ts
const { migrated, skipped } = await stack.migrateAll('com.example.notes/note', { sweep: 'listed' });
```

which migrates live, listed records and counts the soft-deleted ones it passed over in `skipped`. Unlisted records are not enumerable to it, so they are not counted. Both kinds stay at their version, still found by a query on that `typeId`, and the app commits each one with `commitMigration()` when it next reaches it — after an undelete, or reading an unlisted record by ID.

## Uninstalling

`uninstallApp(appId)` revokes every grant linked to the install and soft-deletes it. The app's records stay: they are the owner's data, and purging them is a separate, deliberate act. Its `_app` cards stay too, since they are what its records' attribution resolves through (see [Identity § Attribution and what can be trusted](./identity.md#attribution-and-what-can-be-trusted)). A deleted install confers no migration authority.

Installing the same `appId` again undeletes the install and grants its requests afresh.

## Over the wire

Install has two halves, and only one of them is the same on every server. **The app's half** — present a manifest, learn whether it was approved — is pinned by [`POST /installs`](./wire-format.md#installs), so an app installs itself the same way on any stack. **The owner's half** — review the plan, approve it — is a person deciding, through whatever the server offers (an admin page, a notification); it is not on the wire, and underneath it is `planInstall()` then `installApp()`. The app sends its half through `APIAdapter.requestInstall()`, the connection it authenticated on, and the server answers it with `ScopedStack.answerInstall()`, for the session's own key.

```ts
// Present only when the server advertises install requests.
if (!adapter.requestInstall) throw new Error('This stack takes no install requests');
const result = await adapter.requestInstall(manifest);
// { status: 'pending' } until the owner approves this manifest for this key,
// then { status: 'installed', install } once applying it would change nothing
```

**The key is the session's.** The request names no DID: the handshake already proved which key is asking, so no app can ask for an install on behalf of a key it does not hold.

**A request is not an approval.** A pending request lives with the server, not in the stack, so a key that merely authenticated writes nothing into the owner's data. The stack holds only what the owner approved.

**An app reads its own install.** `installApp()` gives every linked key record-level `read` on the install, and withdraws it from any key of the app no longer linked — one whose `_app` card was deleted, say — leaving other readers the owner added alone, so the app sees which versions and grants were approved with an ordinary read — by id, or `query({ filter: { baseId: '_install' } })`, which returns only installs it can read. Upgrading is the same request with the new manifest: `pending` until the owner approves, with the app reading at the older version through `presentAt: 'latest'` meanwhile.
