# Charters

A Group can say what changing its own roster takes. By default [one admin is enough](./identity.md#group) for anything, and a Group's members have no say in how its admins use that power. A **charter** is a `_charter` Record holding a Group's own rules: removing a member needs two admins, a majority of members can recall an admin, an admin's standing ends unless it is renewed. `ScopedStack` enforces whatever the charter says, and core prefers no form of governance over another. A Group with no charter is governed exactly as [Identity § Group](./identity.md#group) describes.

```ts
type CharterContent = {
  groupId: RecordId; // the _group it governs
  rules: CharterRule[]; // alternatives: any one rule naming an action is enough for it
  adminTermDays?: number; // how long an admin's standing lasts
};

type CharterRule = {
  action: CharterAction;
  by: 'member' | 'admin'; // who is counted; an admin is also a member
  count?: number; // how many must approve
  moreThan?: number; // or the share of them approvals must exceed: 0.5 is a majority
};
```

## Who writes one

**The owner acting alone writes, changes and deletes a charter**, as they do a [`_grant`](./access-control.md#what-a-grant-covers), and the family can't be granted. An admin who could edit the charter would be bound by nothing. In a stack a Group owns, the owner is the Group, so its charter is signed for with the Group's own key.

- **One charter governs each Group.** `groupId` is a [binding](./identity.md#did-bindings): immutable once set and unique among charters, a soft-deleted one keeping its claim. It must name a live `_group` in this stack when it is set, or the write is refused with `StackConflictError`.
- **Deleting it returns the Group to the default**, and `undelete()` puts it back in force. An unlisted charter is in force like any other, since [listing decides nothing about authority](./unlisted.md).
- **A change takes effect at the next operation**, on changes not yet made. It undoes nothing done under the rules before it.
- **Content is checked on every write**, and refused with `StackValidationError` when `groupId` is not a well-formed Record ID, a rule names an unknown `action` or `by`, a rule carries both or neither of `count` and `moreThan`, `count` or `adminTermDays` is not a positive whole number, or `moreThan` is not from 0 up to, but not including, 1.

Nothing checks that a charter's rules can be met. One asking for more admins than a Group has leaves that action to the owner, who can also change the charter.

## Rules

| Action          | The change it names                                                  |
| --------------- | -------------------------------------------------------------------- |
| `add-member`    | Someone on the roster in neither role joins it, in either role       |
| `remove-member` | Someone leaves the roster altogether                                 |
| `add-admin`     | Someone becomes an admin, whether or not they were a member          |
| `remove-admin`  | Someone stops being an admin, whether or not they remain as a member |
| `delete`        | The Group is soft-deleted                                            |
| `undelete`      | The Group is restored                                                |

**An action some rule names takes that rule's approval, whoever but [the owner](#what-a-charter-does-not-bind) is asking.** Being an admin is then neither enough nor required: a rule counting members lets a member who is no admin make the change. Several rules naming one action are alternatives, and meeting any one of them is enough.

**Everything else takes an admin**: an action no rule names, and any write to the Group that is none of these, such as renaming it or changing who may read it.

**Whoever is on the roster is counted**, each once, the owner included if it holds an entry. An unscoped `Stack` [stamps the owner](./identity.md#group) as the first admin of each Group it creates. Where the owner is the Group itself, which casts no vote, that entry makes a majority harder to reach, so remove it once another admin is named.

**A write is every action it takes.** Someone who holds only an `admin` entry and loses it leaves the roster, which is both `remove-admin` and `remove-member`; giving them a `member` entry in the same write makes it `remove-admin` alone. Each action a write takes must be allowed for the write to go through. That is what lets one admin replace another in a single write, which a Group with one admin needs, since [its roster always has one](./identity.md#group).

**The actions are read from the roster as stored**, not from which verb made the change, so `editAssociations()` and `setAssociations()` meet the same rules. `create()` is not asked: a Group has no charter until it exists.

**A refusal** is a `StackPermissionError` naming the action and saying that its charter asks for more approval, by the [disclosure rule](./disclosure.md#which-refusal-a-record-answers-with): someone who can't read the Group is told it was not found.

## Approvals

**Whoever makes the change approves it by making it. Everyone else approves by ballot**, on the commons [`poll` and `vote`](../commons/poll.md) types. A rule is open only to someone it counts, so a member can't carry out a change that only admins may approve, however many admins have voted for it. A rule the requester meets alone, such as one admin, needs no poll.

A poll can approve changes when it has:

- **a `relationship` to the Group's Record**, under any label;
- **`method: 'approval'`**, the only method under which each option passes or fails on its own;
- **an option whose `id` is `charterOptionId(groupId, change)`**, for each change put to it: `<action>:<groupId>:<DID>`, or `<action>:<groupId>` for `delete` and `undelete`.

```ts
const change = { action: 'remove-admin', entityId: 'did:key:z6Mk...' } as const;

await member.create(
  'org.haverstack/poll@1',
  {
    question: 'Recall Jane as an admin?',
    method: 'approval',
    options: [{ id: charterOptionId(groupId, change), label: 'Yes' }],
  },
  {
    associations: [
      { kind: 'relationship', label: 'about', target: { kind: 'record', recordId: groupId } },
    ],
  },
);
```

**The option's `id` is what a ballot approves.** It names the action, the Group and the person, so rewording a poll after people have voted can't make their ballots approve something else.

**Ballots are read as the poll type [counts them](../commons/poll.md#counting-methods)**: soft-deleted ones count for nothing, a voter's first ballot stands, and a score above 0 is a yes. A charter asks five more things:

- **The voter is counted by the rule now**, on the roster [in force](#terms). A ballot from someone who has left stops counting, and one from someone who joined after the poll opened counts.
- **The voter was the last to write the ballot.** Anyone holding `update-any` on `vote` can edit another's ballot, so a ballot someone else has touched approves nothing.
- **The voter wrote it themselves**, or through [the owner's own software](./access-control.md#delegation-principal-and-subject). A contained app [holds none of its user's standing on a roster](./access-control.md#who-a-grant-reaches), so a ballot it writes for them is a voice in the poll and not an approval.
- **The poll and the ballot are both `@1`.** Core reads no other version, so one migrated to a later version approves nothing.
- **They are all on one poll.** Ballots on two polls about the same change are not added together.

**Carrying out a change spends its approval.** A poll counts only if it was opened after the last time that same change was made, so recalling someone once doesn't let anyone recall them again after they are reinstated. Until then an approval stands, and any requester the rule counts may act on it. A voter takes theirs back by changing or deleting their ballot. `closesAt` is not read, since [the deadline is for writers](../commons/poll.md#conventions).

**An approval belongs to the DID that gave it.** After a [succession](./identity.md#succession), the roster names the new DID, which votes again.

**Voting takes the ordinary grants**: `create` on `poll` and `vote` with a matching read, `update-own` to change a vote, and read access to the Group, which [linking a poll to it](./access-control.md#reference-creation-gating) needs. The count itself reads every ballot, whatever the requester can see, so a [semi-secret ballot](../commons/poll.md#conventions) counts the same. Whoever holds `delete-any` on `vote` can delete ballots, and so can block an approval but never make one.

## Terms

**With `adminTermDays`, an admin's standing lasts that many days and then lapses to a member's.** The term runs from when they last became an admin, or from when the charter was created if that is later, so writing a charter never ends anyone's standing on the spot. The roster's own [journal](./journal.md) says when they became one.

**A lapsed admin is a member everywhere a roster is read for authority**: managing the Group, [grants](./access-control.md#who-a-grant-reaches) and [permissions](./access-control.md#record-level-permissions) at `role: 'admin'`, which admins a rule counts, and [acting as the owner](./access-control.md#acting-as-the-owner) of a stack whose roster this is. It takes effect at the next operation, or a subscription's next delivery.

**Nothing is written when a term ends.** The `admin` entry stays on the Record, and a reader showing who the admins are has to work the term out as above.

**Renewing is removing the `admin` entry and adding it back**, in two writes, each needing whatever the charter asks for it. An `admin` entry added where one already stands changes nothing, so it renews nothing. Nobody can do both alone: after the first write they are no longer an admin. A Group's only admin is renewed by naming another first, since the roster can't be without one. A succession also starts a new term, as the new DID becomes an admin then.

**If every term lapses, no admin is left to act.** A rule counting members still works, and so does the owner. A charter with terms should have such a rule for `add-admin` and `remove-admin`, as the [template](#templates) does.

## Templates

`CHARTER_TEMPLATES` holds starting points: everything but the `groupId`.

```ts
await stack.create('_charter@1', { groupId, ...CHARTER_TEMPLATES.recall });
```

| Template      | What it says                                                                                                |
| ------------- | ----------------------------------------------------------------------------------------------------------- |
| `twoAdmins`   | Removing anyone, naming an admin and deleting the Group each take two admins                                |
| `recall`      | One admin can name or remove an admin, as by default, and so can more than half the members voting together |
| `yearlyTerms` | `recall`, and an admin's standing lapses after 365 days unless it is renewed                                |

`twoAdmins` suits a Group that already has two. With one, those changes wait for the owner. The two `recall` rules cover `remove-admin` and `add-admin` only, so members vote to make an admin a member again, and to make a member an admin; putting someone on or off the roster stays with the admins.

## What a charter does not bind

**The owner acting alone.** Its authority is unconditional, so whoever signs in with the owner's key, the owner's own software included, is held to no rule, and neither is an unscoped `Stack`. Where a Group owns the stack, that key is the Group's, so a Group that means its charter to hold keeps its key offline.

**Acting for someone else, or for the owner, is no way around a charter:**

- **The owner's own software acting for someone** is held to what the charter asks of that person.
- **[A signed delegation acting as the owner](./access-control.md#acting-as-the-owner) can't write a `_group` at all**, even one naming that family. Managing a Group [asks the principal to be the owner](./identity.md#group), and here the principal is the key the chain ends at. So an admin who acts as the Group for everything else changes its roster as themselves, under its charter.

**The host, and anyone with [direct adapter access](./trust-model.md#direct-adapter-access-is-full-trust)**, for whom no rule here holds.

**A Group's rules are about its roster**, not about what its members do in the stack. Those are [grants](./access-control.md#type-level-grants) and permissions, which are the owner's.

Changes to the charter of the stack's own roster are in [the governance log](./journal.md#the-governance-log), so its members can see when the rules were changed and by whom.
