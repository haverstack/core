import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { CHARTER_TEMPLATES, charterOptionId } from '../src/charters.js';
import type { CharterChange } from '../src/charters.js';
import {
  DelegationRefusedError,
  StackConflictError,
  StackNotFoundError,
  StackPermissionError,
  StackValidationError,
} from '../src/errors.js';
import { Stack } from '../src/stack/stack.js';
import { IncapableMemoryAdapter, MemoryAdapter } from '../src/testing.js';
import type { StackAdapter } from '../src/adapter/index.js';
import type {
  CharterContent,
  CharterRule,
  DataAssociation,
  DeepReadonly,
  GroupRole,
  RecordChange,
  VerifiedRecordDelegation,
} from '../src/types/index.js';

// See docs/spec/charters.md.

const OWNER = 'did:key:owner';
const ANN = 'did:key:ann';
const BEN = 'did:key:ben';
const CAT = 'did:key:cat';
const DAN = 'did:key:dan';
const EVE = 'did:key:eve';
const STRANGER = 'did:key:stranger';
const APP = 'did:key:app';
const POLL = 'org.haverstack/poll';
const VOTE = 'org.haverstack/vote';
const NOTE = 'com.example.test/note';
const DAY = 24 * 60 * 60 * 1000;

let stack: Stack;
/** Admins ANN and BEN; members CAT, DAN and EVE. */
let groupId: string;

const tick = (ms = 1000) => vi.advanceTimersByTime(ms);

const on = (label: GroupRole, entityId: string): DataAssociation => ({
  kind: 'relationship',
  label,
  target: { kind: 'entity', entityId },
});
const about = (recordId: string): DataAssociation => ({
  kind: 'relationship',
  label: 'about',
  target: { kind: 'record', recordId },
});

const ROSTER = [on('admin', ANN), on('admin', BEN), ...[CAT, DAN, EVE].map((d) => on('member', d))];

async function open(adapter: StackAdapter, opts: Parameters<typeof Stack.open>[1] = {}) {
  stack = await Stack.open(adapter, opts);
  await stack.defineType({ id: `${NOTE}@1`, name: 'Note', schema: { text: { kind: 'text' } } });
  await stack.defineType({
    id: `${POLL}@1`,
    name: 'Poll',
    schema: {
      question: { kind: 'string', required: true },
      options: {
        kind: 'array',
        required: true,
        items: {
          kind: 'object',
          properties: {
            id: { kind: 'string', required: true },
            label: { kind: 'string', required: true },
          },
        },
      },
      method: { kind: 'string' },
      scoreMax: { kind: 'number' },
    },
  });
  await stack.defineType({
    id: `${VOTE}@1`,
    name: 'Vote',
    schema: {
      pollId: { kind: 'record-ref', required: true },
      choices: {
        kind: 'array',
        required: true,
        items: {
          kind: 'object',
          properties: {
            optionId: { kind: 'string', required: true },
            score: { kind: 'number', required: true },
          },
        },
      },
    },
  });
  for (const type of [POLL, VOTE]) {
    await stack.grantType(type, {
      actions: ['create', 'read-any', 'update-own', 'delete-own'],
      grantee: { kind: 'authenticated' },
    });
  }
  groupId = await makeGroup();
}

const makeGroup = async () => {
  const { id } = await stack.create(
    '_group@1',
    { name: 'Members' },
    {
      associations: ROSTER,
      permissions: [ANN, BEN, CAT, DAN, EVE].map((entityId) => ({
        kind: 'permission',
        label: 'read',
        grantee: { kind: 'entity', entityId },
      })),
    },
  );
  // The unscoped Stack stamps the owner as an admin, who would be counted.
  await stack.editAssociations(id, [{ op: 'remove', association: on('admin', OWNER) }]);
  return id;
};

const charter = (content: DeepReadonly<Omit<CharterContent, 'groupId'>>, id = groupId) =>
  stack.create('_charter@1', { groupId: id, ...content });
const rule = (
  action: CharterRule['action'],
  by: GroupRole,
  needs: Pick<CharterRule, 'count' | 'moreThan'>,
): CharterRule => ({ action, by, ...needs });

const openPoll = async (
  by: string,
  changes: CharterChange[],
  { content = {}, link = groupId }: { content?: Record<string, unknown>; link?: string } = {},
) =>
  (
    await stack.asEntity(by).create(
      `${POLL}@1`,
      {
        question: 'Do it?',
        method: 'approval',
        options: changes.map((c) => ({ id: charterOptionId(groupId, c), label: 'Yes' })),
        ...content,
      },
      { associations: [about(link)] },
    )
  ).id;
const ballot = (pollId: string, changes: CharterChange[], score = 1) => ({
  pollId,
  choices: changes.map((c) => ({ optionId: charterOptionId(groupId, c), score })),
});
const vote = async (by: string, pollId: string, changes: CharterChange[], score = 1) =>
  (await stack.asEntity(by).create(`${VOTE}@1`, ballot(pollId, changes, score))).id;

const removes = (label: GroupRole, entityId: string) => ({
  op: 'remove' as const,
  association: on(label, entityId),
});
const adds = (label: GroupRole, entityId: string) => ({
  op: 'add' as const,
  association: on(label, entityId),
});
const edit = (by: string, ...edits: ReturnType<typeof adds | typeof removes>[]) =>
  stack.asEntity(by).editAssociations(groupId, edits);
const demote = (by: string, whom: string) => edit(by, removes('admin', whom), adds('member', whom));
const rosterOf = async (role: GroupRole) =>
  ((await stack.get(groupId))!.associations ?? []).flatMap((a) =>
    a.kind === 'relationship' && a.label === role && a.target.kind === 'entity'
      ? [a.target.entityId]
      : [],
  );

/** Reopens the stack, and returns ANN's session acting as its owner by signed delegation. */
const actingAsOwner = async (families: string[]) => {
  const verifyDelegation = async (): Promise<VerifiedRecordDelegation> => ({
    kind: 'record',
    subjectId: OWNER,
    principalId: ANN,
    families,
    verbs: ['create', 'read', 'update', 'delete'],
    cids: ['zdpuA'],
    issuers: [OWNER],
    notBefore: null,
    expiresAt: null,
  });
  await open(await MemoryAdapter.open({ ownerEntityId: OWNER }), { verifyDelegation });
  return stack.asActor({
    subjectId: OWNER,
    principalId: ANN,
    delegationChain: [new Uint8Array([1])],
  });
};

const removeCat: CharterChange = { action: 'remove-member', entityId: CAT };
const recallAnn: CharterChange = { action: 'remove-admin', entityId: ANN };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T00:00:00Z') });
  await open(await MemoryAdapter.open({ ownerEntityId: OWNER }));
  tick();
});
afterEach(() => vi.useRealTimers());

describe('who writes a charter', () => {
  test('the owner acting alone, and nobody else', async () => {
    const content = { groupId, ...CHARTER_TEMPLATES.twoAdmins };
    await expect(stack.asEntity(ANN).create('_charter@1', content)).rejects.toThrow(
      StackPermissionError,
    );
    await expect(
      stack.asActor({ principalId: OWNER, subjectId: ANN }).create('_charter@1', content),
    ).rejects.toThrow(StackPermissionError);
    const { id } = await stack.asEntity(OWNER).create('_charter@1', content);
    await expect(stack.asEntity(ANN).patchContent(id, { rules: [] })).rejects.toThrow(
      StackNotFoundError,
    );
  });

  test('no grant reaches the family', async () => {
    await expect(
      stack.grantType('_charter', { actions: ['create'], grantee: { kind: 'authenticated' } }),
    ).rejects.toThrow(StackValidationError);
  });

  test('one charter governs each Group, a deleted one keeping its claim', async () => {
    const { id } = await charter({ rules: [] });
    await expect(charter({ rules: [] })).rejects.toThrow(StackConflictError);
    await stack.delete(id);
    await expect(charter({ rules: [] })).rejects.toThrow(StackConflictError);
  });

  test('groupId names a live _group and never changes', async () => {
    const note = await stack.create(`${NOTE}@1`, { text: 'x' });
    await expect(charter({ rules: [] }, note.id)).rejects.toThrow(StackConflictError);
    const deleted = await makeGroup();
    await stack.delete(deleted);
    await expect(charter({ rules: [] }, deleted)).rejects.toThrow(StackConflictError);

    const { id } = await charter({ rules: [] });
    const other = await makeGroup();
    await expect(stack.patchContent(id, { groupId: other })).rejects.toThrow(StackConflictError);
  });

  const good = { action: 'add-admin', by: 'admin', count: 1 };
  test.each([
    ['a malformed groupId', { groupId: 'nope' }],
    ['an unknown action', { rules: [{ ...good, action: 'rename' }] }],
    ['an unknown electorate', { rules: [{ ...good, by: 'owner' }] }],
    ['both count and moreThan', { rules: [{ ...good, moreThan: 0.5 }] }],
    ['neither count nor moreThan', { rules: [{ action: 'add-admin', by: 'admin' }] }],
    ['a count of 0', { rules: [{ ...good, count: 0 }] }],
    ['a fractional count', { rules: [{ ...good, count: 1.5 }] }],
    ['a share of 1', { rules: [{ action: 'add-admin', by: 'admin', moreThan: 1 }] }],
    ['a term of 0 days', { adminTermDays: 0 }],
  ])('%s is refused', async (_name, bad) => {
    await expect(stack.create('_charter@1', { groupId, rules: [], ...bad })).rejects.toThrow(
      StackValidationError,
    );
    const { id } = await charter({ rules: [] });
    await expect(stack.patchContent(id, bad)).rejects.toThrow(
      'groupId' in bad ? /./ : StackValidationError,
    );
  });

  test.each(Object.entries(CHARTER_TEMPLATES))('the %s template is valid', async (_name, t) => {
    expect((await charter(t)).content).toEqual({ groupId, ...t });
  });
});

describe('without a rule, one admin is enough', () => {
  test.each([
    ['no charter', async () => {}],
    ['a charter with no rules', () => charter({ rules: [] })],
    [
      "another Group's charter",
      async () => charter(CHARTER_TEMPLATES.twoAdmins, await makeGroup()),
    ],
    [
      'a deleted charter',
      async () => stack.delete((await charter(CHARTER_TEMPLATES.twoAdmins)).id),
    ],
  ])('%s', async (_name, arrange) => {
    await arrange();
    await expect(edit(CAT, removes('member', DAN))).rejects.toThrow(StackPermissionError);
    await edit(ANN, removes('member', CAT));
    await demote(ANN, BEN);
    await stack.asEntity(ANN).delete(groupId);
    await stack.asEntity(ANN).undelete(groupId);
    expect(await rosterOf('admin')).toEqual([ANN]);
  });

  test('an unlisted charter is in force', async () => {
    await stack.setUnlisted((await charter(CHARTER_TEMPLATES.twoAdmins)).id, true);
    await expect(edit(ANN, removes('member', CAT))).rejects.toThrow(StackPermissionError);
  });
});

describe('rules', () => {
  test('two admins: the requester and one ballot', async () => {
    await charter(CHARTER_TEMPLATES.twoAdmins);
    await expect(edit(ANN, removes('member', CAT))).rejects.toThrow(/remove-member/);
    const poll = await openPoll(ANN, [removeCat]);
    await expect(edit(ANN, removes('member', CAT))).rejects.toThrow(StackPermissionError);
    await vote(BEN, poll, [removeCat]);
    await edit(ANN, removes('member', CAT));
    expect(await rosterOf('member')).toEqual([DAN, EVE]);
  });

  test('the requester is counted once, their own ballot included', async () => {
    await charter(CHARTER_TEMPLATES.twoAdmins);
    await vote(ANN, await openPoll(ANN, [removeCat]), [removeCat]);
    await expect(edit(ANN, removes('member', CAT))).rejects.toThrow(StackPermissionError);
  });

  test('a rule is open only to someone it counts', async () => {
    await charter(CHARTER_TEMPLATES.twoAdmins);
    const poll = await openPoll(ANN, [removeCat]);
    await vote(ANN, poll, [removeCat]);
    await vote(BEN, poll, [removeCat]);
    await expect(edit(DAN, removes('member', CAT))).rejects.toThrow(StackPermissionError);
  });

  test('an action no rule names, and a write that is no action, take an admin', async () => {
    await charter(CHARTER_TEMPLATES.twoAdmins);
    await edit(ANN, adds('member', STRANGER));
    await stack.asEntity(ANN).patchContent(groupId, { name: 'Renamed' });
    await stack
      .asEntity(ANN)
      .editAssociations(groupId, [{ op: 'add', association: { kind: 'tag', label: 'x' } }]);
    await expect(edit(CAT, adds('member', APP))).rejects.toThrow(StackPermissionError);
    await expect(
      stack
        .asEntity(CAT)
        .editAssociations(groupId, [{ op: 'add', association: { kind: 'tag', label: 'y' } }]),
    ).rejects.toThrow(StackPermissionError);
  });

  test('a rule open to members carries nothing else in the same write', async () => {
    await charter({ rules: [rule('remove-member', 'member', { count: 1 })] });
    await expect(edit(DAN, removes('member', CAT), adds('member', APP))).rejects.toThrow(
      StackPermissionError,
    );
    await expect(edit(DAN, removes('admin', ANN))).rejects.toThrow(StackPermissionError);
    await edit(DAN, removes('member', CAT));
  });

  test('both association verbs meet the same rules', async () => {
    await charter(CHARTER_TEMPLATES.twoAdmins);
    await expect(
      stack.asEntity(ANN).setAssociations(
        groupId,
        ROSTER.filter((a) => a !== ROSTER[2]),
      ),
    ).rejects.toThrow(StackPermissionError);
  });

  test('delete and undelete are put to their own rules', async () => {
    await charter({
      rules: [rule('delete', 'admin', { count: 2 }), rule('undelete', 'member', { count: 1 })],
    });
    await expect(stack.asEntity(ANN).delete(groupId)).rejects.toThrow(StackPermissionError);
    await vote(BEN, await openPoll(BEN, [{ action: 'delete' }]), [{ action: 'delete' }]);
    await stack.asEntity(ANN).delete(groupId);
    await stack.asEntity(CAT).undelete(groupId);
    tick();
    await expect(stack.asEntity(ANN).delete(groupId)).rejects.toThrow(StackPermissionError);
  });

  test('the owner is bound by none, nor is the unscoped Stack', async () => {
    await charter(CHARTER_TEMPLATES.twoAdmins);
    await edit(OWNER, removes('member', CAT));
    await stack.editAssociations(groupId, [removes('member', DAN)]);
    expect(await rosterOf('member')).toEqual([EVE]);
  });

  test("the owner's own software is held to what its subject is", async () => {
    await charter(CHARTER_TEMPLATES.twoAdmins);
    const view = stack.asActor({ principalId: OWNER, subjectId: ANN });
    const remove = () => view.editAssociations(groupId, [removes('member', CAT)]);
    await expect(remove()).rejects.toThrow(/remove-member/);
    await vote(BEN, await openPoll(BEN, [removeCat]), [removeCat]);
    await remove();
  });

  test('a delegation acting as the owner writes no _group, even one naming the family', async () => {
    const view = await actingAsOwner(['_group']);
    await stack.patchContent('_config', { rosterId: groupId });
    const refused = async () => {
      for (const write of [
        () => view.editAssociations(groupId, [removes('member', CAT)]),
        () => view.patchContent(groupId, { name: 'x' }),
        () => view.delete(groupId),
        () => view.create('_group@1', { name: 'x' }),
      ]) {
        await expect(write()).rejects.toThrow(StackPermissionError);
      }
    };
    expect(await view.get(groupId)).not.toBeNull();
    await refused();
    await charter({ rules: [rule('remove-member', 'member', { count: 1 })] });
    await refused();
    await edit(ANN, removes('member', CAT));
  });

  test('a contained app is refused whatever its user may do', async () => {
    await charter({ rules: [rule('remove-member', 'member', { count: 1 })] });
    const app = stack.asActor({ principalId: APP, subjectId: ANN });
    await expect(app.editAssociations(groupId, [removes('member', CAT)])).rejects.toThrow(
      StackNotFoundError,
    );
  });

  test('someone who cannot read the Group is told it is not found', async () => {
    await charter({ rules: [rule('remove-member', 'member', { count: 1 })] });
    await expect(edit(STRANGER, removes('member', CAT))).rejects.toThrow(StackNotFoundError);
  });
});

describe('recall', () => {
  test('more than half the members demote an admin', async () => {
    await charter(CHARTER_TEMPLATES.recall);
    const poll = await openPoll(CAT, [recallAnn]);
    await vote(DAN, poll, [recallAnn]);
    // Two of five.
    await expect(demote(CAT, ANN)).rejects.toThrow(/remove-admin/);
    await vote(EVE, poll, [recallAnn]);
    await demote(CAT, ANN);
    expect(await rosterOf('admin')).toEqual([BEN]);
    expect(await rosterOf('member')).toContain(ANN);
  });

  test('taking a recalled admin off the roster too is another action', async () => {
    await charter(CHARTER_TEMPLATES.recall);
    const poll = await openPoll(CAT, [recallAnn]);
    for (const voter of [DAN, EVE]) await vote(voter, poll, [recallAnn]);
    await expect(edit(CAT, removes('admin', ANN))).rejects.toThrow(StackPermissionError);
  });

  test('a sole admin is replaced in one write, both changes approved', async () => {
    await demote(ANN, BEN);
    await charter(CHARTER_TEMPLATES.recall);
    const nameDan: CharterChange = { action: 'add-admin', entityId: DAN };
    const poll = await openPoll(CAT, [recallAnn, nameDan]);
    for (const voter of [DAN, EVE]) await vote(voter, poll, [recallAnn, nameDan]);
    await expect(demote(CAT, ANN)).rejects.toThrow(StackConflictError);
    await edit(CAT, removes('admin', ANN), adds('member', ANN), adds('admin', DAN));
    expect(await rosterOf('admin')).toEqual([DAN]);
  });
});

describe('which ballots approve', () => {
  /** Whether ANN may remove CAT, which takes one more admin. */
  const approved = () =>
    edit(ANN, removes('member', CAT)).then(
      () => true,
      () => false,
    );
  beforeEach(() => charter(CHARTER_TEMPLATES.twoAdmins));

  test.each<[string, () => Promise<unknown>]>([
    ['a score of 0', async () => vote(BEN, await openPoll(BEN, [removeCat]), [removeCat], 0)],
    [
      "a score above the poll's range",
      async () => vote(BEN, await openPoll(BEN, [removeCat]), [removeCat], 2),
    ],
    [
      'a ballot for another change',
      async () => vote(BEN, await openPoll(BEN, [removeCat, recallAnn]), [recallAnn]),
    ],
    [
      'an option the poll does not offer',
      async () => vote(BEN, await openPoll(BEN, [recallAnn]), [removeCat]),
    ],
    [
      'a poll under another method',
      async () =>
        vote(BEN, await openPoll(BEN, [removeCat], { content: { method: 'score' } }), [removeCat]),
    ],
    [
      'a poll with an invalid scoreMax',
      async () =>
        vote(BEN, await openPoll(BEN, [removeCat], { content: { scoreMax: 0 } }), [removeCat]),
    ],
    [
      'a ballot migrated to a later version',
      async () => {
        const poll = await openPoll(BEN, [removeCat]);
        const id = await vote(BEN, poll, [removeCat]);
        const { name, schema } = (await stack.getType(`${VOTE}@1`))!;
        await stack.defineType({ id: `${VOTE}@2`, name, schema });
        await stack.commitMigration(id, `${VOTE}@2`, ballot(poll, [removeCat]));
      },
    ],
    [
      'a poll linked to another record',
      async () => {
        const link = await openPoll(BEN, [removeCat]);
        await vote(BEN, await openPoll(BEN, [removeCat], { link }), [removeCat]);
      },
    ],
    [
      'a member, where admins are counted',
      async () => vote(DAN, await openPoll(DAN, [removeCat]), [removeCat]),
    ],
    [
      'a deleted poll',
      async () => {
        const poll = await openPoll(BEN, [removeCat]);
        await vote(BEN, poll, [removeCat]);
        await stack.asEntity(BEN).delete(poll);
      },
    ],
    [
      'a deleted ballot',
      async () => {
        const id = await vote(BEN, await openPoll(BEN, [removeCat]), [removeCat]);
        await stack.asEntity(BEN).delete(id);
      },
    ],
    [
      'a ballot changed to no',
      async () => {
        const poll = await openPoll(BEN, [removeCat]);
        const id = await vote(BEN, poll, [removeCat]);
        await stack.asEntity(BEN).patchContent(id, ballot(poll, [removeCat], 0));
      },
    ],
    [
      'a second ballot, the first standing',
      async () => {
        const poll = await openPoll(BEN, [removeCat]);
        await vote(BEN, poll, [removeCat], 0);
        tick();
        await vote(BEN, poll, [removeCat]);
      },
    ],
    [
      'a ballot someone else last wrote',
      async () => {
        const poll = await openPoll(BEN, [removeCat]);
        const id = await vote(BEN, poll, [removeCat], 0);
        await stack.grantType(VOTE, {
          actions: ['read-any', 'update-any'],
          grantee: { kind: 'entity', entityId: ANN },
        });
        await stack.asEntity(ANN).patchContent(id, ballot(poll, [removeCat]));
      },
    ],
    [
      'a ballot a contained app wrote',
      async () => {
        const poll = await openPoll(BEN, [removeCat]);
        await stack.grantType(VOTE, {
          actions: ['create', 'read-any'],
          grantee: { kind: 'entity', entityId: APP },
        });
        await stack
          .asActor({ principalId: APP, subjectId: BEN })
          .create(`${VOTE}@1`, ballot(poll, [removeCat]));
      },
    ],
  ])('%s does not', async (_name, arrange) => {
    await arrange();
    expect(await approved()).toBe(false);
  });

  test("a ballot written through the owner's own software does", async () => {
    const poll = await openPoll(BEN, [removeCat]);
    await stack
      .asActor({ principalId: OWNER, subjectId: BEN })
      .create(`${VOTE}@1`, ballot(poll, [removeCat]));
    expect(await approved()).toBe(true);
  });

  test('unlisted polls and ballots do', async () => {
    const poll = await openPoll(BEN, [removeCat]);
    const id = await vote(BEN, poll, [removeCat]);
    for (const record of [poll, id]) await stack.asEntity(BEN).setUnlisted(record, true);
    expect(await approved()).toBe(true);
  });

  test('a voter is counted on the roster as it stands', async () => {
    const poll = await openPoll(BEN, [removeCat]);
    await vote(BEN, poll, [removeCat]);
    await vote(DAN, poll, [removeCat]);
    await stack.editAssociations(groupId, [removes('admin', BEN)]);
    expect(await approved()).toBe(false);
    await stack.editAssociations(groupId, [adds('admin', DAN)]);
    expect(await approved()).toBe(true);
  });

  test('ballots on two polls are not added together', async () => {
    await stack.editAssociations(groupId, [adds('admin', DAN)]);
    const { records } = await stack.query({ filter: { typeId: '_charter@1' } });
    await stack.patchContent(records[0]!.id, {
      rules: [rule('remove-member', 'admin', { count: 3 })],
    });
    const poll = await openPoll(BEN, [removeCat]);
    await vote(BEN, poll, [removeCat]);
    await vote(DAN, await openPoll(DAN, [removeCat]), [removeCat]);
    expect(await approved()).toBe(false);
    await vote(DAN, poll, [removeCat]);
    expect(await approved()).toBe(true);
  });

  test('making the change spends the approval, and a new poll gives another', async () => {
    await vote(BEN, await openPoll(BEN, [removeCat]), [removeCat]);
    tick();
    expect(await approved()).toBe(true);
    tick();
    await edit(ANN, adds('member', CAT));
    tick();
    expect(await approved()).toBe(false);
    await vote(BEN, await openPoll(BEN, [removeCat]), [removeCat]);
    expect(await approved()).toBe(true);
  });
});

test('approvals are counted on an adapter that cannot filter by content', async () => {
  await open(await IncapableMemoryAdapter.open({ ownerEntityId: OWNER }));
  tick();
  await charter(CHARTER_TEMPLATES.twoAdmins);
  await vote(BEN, await openPoll(BEN, [removeCat]), [removeCat]);
  await edit(ANN, removes('member', CAT));
});

describe('terms', () => {
  const rename = (by: string) => stack.asEntity(by).patchContent(groupId, { name: 'x' });
  const TERM = { rules: [], adminTermDays: 10 };

  test("run from the charter, and lapse to a member's standing", async () => {
    tick(100 * DAY);
    await charter(TERM);
    tick(10 * DAY - 1);
    await rename(ANN);
    tick(1);
    await expect(rename(ANN)).rejects.toThrow(StackPermissionError);
    expect(await rosterOf('admin')).toEqual([ANN, BEN]);
  });

  test('run from when an admin was named, if that is later', async () => {
    await charter(TERM);
    tick(5 * DAY);
    await edit(ANN, adds('admin', DAN));
    tick(5 * DAY);
    await expect(rename(ANN)).rejects.toThrow(StackPermissionError);
    await rename(DAN);
    tick(5 * DAY);
    await expect(rename(DAN)).rejects.toThrow(StackPermissionError);
  });

  test('are renewed by removing the entry and adding it back, by someone else', async () => {
    await charter(TERM);
    tick(5 * DAY);
    await edit(ANN, adds('admin', BEN));
    await demote(ANN, ANN);
    await expect(edit(ANN, adds('admin', ANN))).rejects.toThrow(StackPermissionError);
    await edit(BEN, adds('admin', ANN));
    tick(5 * DAY);
    // Adding an entry BEN already held renewed nothing.
    await expect(rename(BEN)).rejects.toThrow(StackPermissionError);
    await rename(ANN);
  });

  test('leave members able to name an admin once every one has lapsed', async () => {
    await charter(CHARTER_TEMPLATES.yearlyTerms);
    tick(365 * DAY);
    const nameDan: CharterChange = { action: 'add-admin', entityId: DAN };
    await expect(edit(ANN, adds('admin', DAN))).rejects.toThrow(StackPermissionError);
    const poll = await openPoll(CAT, [nameDan]);
    for (const voter of [ANN, EVE]) await vote(voter, poll, [nameDan]);
    await edit(CAT, adds('admin', DAN));
    await rename(DAN);
  });

  test('a lapsed admin no longer counts toward a rule for admins', async () => {
    await charter({ ...CHARTER_TEMPLATES.twoAdmins, adminTermDays: 10 });
    tick(5 * DAY);
    await stack.editAssociations(groupId, [adds('admin', DAN), adds('admin', EVE)]);
    tick(5 * DAY);
    const poll = await openPoll(BEN, [removeCat]);
    await vote(BEN, poll, [removeCat]);
    await expect(edit(DAN, removes('member', CAT))).rejects.toThrow(StackPermissionError);
    await vote(EVE, poll, [removeCat]);
    await edit(DAN, removes('member', CAT));
  });

  test("end what a grant to the Group's admins conveys, in every read of it", async () => {
    await stack.grantType(NOTE, {
      actions: ['read-any'],
      grantee: { kind: 'group', groupId, role: 'admin' },
    });
    const { id } = await stack.create(`${NOTE}@1`, { text: 'x' });
    await charter(TERM);
    const grants = async () =>
      (await stack.listTypeGrants({ kind: 'entity', entityId: ANN })).filter(
        (g) => g.content.baseId === NOTE,
      ).length;
    expect(await stack.asEntity(ANN).get(id)).not.toBeNull();
    expect(await grants()).toBe(1);
    tick(10 * DAY);
    expect(await stack.asEntity(ANN).get(id)).toBeNull();
    expect(await grants()).toBe(0);
  });

  test('reach a live subscription at its next delivery', async () => {
    await stack.grantType(NOTE, {
      actions: ['read-any'],
      grantee: { kind: 'group', groupId, role: 'admin' },
    });
    const seen: RecordChange[] = [];
    await stack.asEntity(ANN).subscribe((c) => void seen.push(c), {
      filter: { baseId: NOTE },
    });
    const write = async () => {
      await stack.create(`${NOTE}@1`, { text: 'x' });
      await new Promise((done) => setTimeout(done, 0));
      return seen.length;
    };
    expect(await write()).toBe(1);
    const { id } = await charter(TERM);
    expect(await write()).toBe(2);
    tick(10 * DAY);
    expect(await write()).toBe(2);
    await stack.delete(id);
    expect(await write()).toBe(3);
  });

  test("end a delegation acting as the owner on the stack's own roster", async () => {
    const view = await actingAsOwner([NOTE]);
    await stack.patchContent('_config', { rosterId: groupId });
    await charter(TERM);
    await view.query({ filter: { baseId: NOTE } });
    tick(10 * DAY);
    await expect(view.query({ filter: { baseId: NOTE } })).rejects.toThrow(DelegationRefusedError);
  });
});

test("the governance log carries the stack's own roster's charter, and no other", async () => {
  await stack.patchContent('_config', { rosterId: groupId });
  const mine = await charter({ rules: [] });
  const other = await charter({ rules: [] }, await makeGroup());
  await stack.patchContent(mine.id, { adminTermDays: 30 });
  await stack.delete(mine.id);
  const { entries } = await stack.asEntity(CAT).getGovernanceLog();
  expect(entries.filter((e) => e.recordId === mine.id)).toHaveLength(3);
  expect(entries.filter((e) => e.recordId === other.id)).toHaveLength(0);
});
