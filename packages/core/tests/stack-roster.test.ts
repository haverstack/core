import { describe, test, expect, beforeEach } from 'vitest';
import { Stack } from '../src/stack/stack.js';
import {
  StackConflictError,
  StackNotFoundError,
  StackPermissionError,
  StackValidationError,
} from '../src/errors.js';
import { immutableFieldsOf } from '../src/stack/field-rules.js';
import { MemoryAdapter } from '../src/testing.js';
import { SYSTEM_TYPES } from '../src/types/index.js';
import type { StackAdapter } from '../src/types/adapter.js';
import type { AuthorityAssociation, DataAssociation } from '../src/types/index.js';

// `_config.rosterId` names the stack's own roster.
// See docs/spec/identity.md § The stack's own roster.

const OWNER = 'did:key:owner';
const ADMIN = 'did:key:admin';
const STRANGER = 'did:key:stranger';
const APP = 'did:key:app';
const NOTE = 'com.example.test/note@1';
const CONFIG = '_config';
const MISSING_ID = '1hk153xffffz';

let adapter: MemoryAdapter;
let stack: Stack;

const admin = (entityId: string): DataAssociation => ({
  kind: 'relationship',
  label: 'admin',
  target: { kind: 'entity', entityId },
});

const makeGroup = async (name = 'Members'): Promise<string> =>
  (await stack.create('_group@1', { name }, { associations: [admin(ADMIN)] })).id;

const designate = (rosterId: string | null) => stack.patchContent(CONFIG, { rosterId });
const configContent = async () => (await stack.get(CONFIG))!.content;

beforeEach(async () => {
  adapter = await MemoryAdapter.open({ ownerEntityId: OWNER });
  stack = await Stack.open(adapter);
  await stack.defineType({ id: NOTE, name: 'Note', schema: { text: { kind: 'text' } } });
});

describe('the rosterId field', () => {
  test('_config@1 declares it as an optional string', async () => {
    expect((await stack.getType('_config@1'))!.schema.rosterId).toEqual({ kind: 'string' });
  });

  test('ownerEntityId is the only immutable _config field', () => {
    expect(immutableFieldsOf(SYSTEM_TYPES.CONFIG)).toEqual(['ownerEntityId']);
  });

  test.each([
    ['the unscoped Stack', () => stack],
    ['the owner acting alone', () => stack.asEntity(OWNER)],
  ])('%s sets, changes and clears it', async (_name, client) => {
    const first = await makeGroup();
    const second = await makeGroup();

    await client().patchContent(CONFIG, { rosterId: first });
    expect(await configContent()).toEqual({ ownerEntityId: OWNER, rosterId: first });
    await client().patchContent(CONFIG, { rosterId: second });
    expect(await configContent()).toEqual({ ownerEntityId: OWNER, rosterId: second });
    await client().patchContent(CONFIG, { rosterId: null });
    expect(await configContent()).toEqual({ ownerEntityId: OWNER });
  });

  test('ownerEntityId stays immutable beside a designation', async () => {
    const rosterId = await makeGroup();
    await expect(stack.patchContent(CONFIG, { rosterId, ownerEntityId: STRANGER })).rejects.toThrow(
      StackConflictError,
    );
    expect(await configContent()).toEqual({ ownerEntityId: OWNER });
  });
});

describe('who may write _config', () => {
  const everyBit = (entityId: string): AuthorityAssociation[] =>
    (['read', 'write'] as const).map((label) => ({
      kind: 'permission',
      label,
      grantee: { kind: 'entity', entityId },
    }));

  const REQUESTERS: [string, () => ReturnType<Stack['asEntity']>][] = [
    ['an anonymous requester', () => stack.asEntity(null)],
    ['a non-owner', () => stack.asEntity(STRANGER)],
    ['an admin of the named group', () => stack.asEntity(ADMIN)],
    ['an app acting for the owner', () => stack.asActor({ principalId: APP, subjectId: OWNER })],
    [
      'the owner acting for someone else',
      () => stack.asActor({ principalId: OWNER, subjectId: ADMIN }),
    ],
  ];

  test.each(REQUESTERS)('%s cannot set, change or clear rosterId', async (_name, view) => {
    const rosterId = await makeGroup();
    const other = await makeGroup();
    await expect(view().patchContent(CONFIG, { rosterId })).rejects.toThrow(StackPermissionError);
    await designate(rosterId);
    for (const value of [other, null]) {
      await expect(view().patchContent(CONFIG, { rosterId: value })).rejects.toThrow(
        StackPermissionError,
      );
    }
    await expect(view().restoreVersion(CONFIG, 1)).rejects.toThrow(StackPermissionError);
    expect((await configContent()).rosterId).toBe(rosterId);
  });

  test('record-level write on _config does not reach it', async () => {
    const rosterId = await makeGroup();
    await stack.setAccess(CONFIG, [...everyBit(ADMIN), ...everyBit(APP)]);
    for (const view of [
      stack.asEntity(ADMIN),
      stack.asActor({ principalId: APP, subjectId: OWNER }),
    ]) {
      await expect(view.patchContent(CONFIG, { rosterId })).rejects.toThrow(StackPermissionError);
    }
  });

  test('reading _config stays on its ordinary gate', async () => {
    expect(await stack.asEntity(STRANGER).get(CONFIG)).toBeNull();
    await stack.setAccess(CONFIG, [{ kind: 'anyone', label: 'read' }]);
    expect(await stack.asEntity(STRANGER).get(CONFIG)).not.toBeNull();
  });
});

describe('the roster named is a live _group', () => {
  test.each([
    ['the empty string', ''],
    ['a string of another shape', 'NOT-AN-ID'],
    ['a reserved id', '_config'],
    ['a number', 7],
  ])('patchContent() refuses %s as malformed', async (_name, rosterId) => {
    await expect(stack.patchContent(CONFIG, { rosterId })).rejects.toThrow(StackValidationError);
    expect(await configContent()).toEqual({ ownerEntityId: OWNER });
  });

  test('patchContent() refuses a missing, soft-deleted or non-_group record', async () => {
    const deleted = await makeGroup();
    await stack.delete(deleted);
    const note = await stack.create(NOTE, { text: 'not a group' });
    for (const rosterId of [MISSING_ID, deleted, note.id]) {
      await expect(designate(rosterId)).rejects.toThrow(StackConflictError);
    }
    expect(await configContent()).toEqual({ ownerEntityId: OWNER });
  });

  /** A `_config` whose version 1 names `rosterId`, over a store holding one note. */
  const withPastRoster = async (rosterId: unknown) => {
    const at = new Date();
    const base = { id: CONFIG, typeId: '_config@1', createdAt: at, updatedAt: at };
    const adapter = await MemoryAdapter.open({
      seed: {
        config: { ...base, version: 2, content: { ownerEntityId: OWNER } },
        history: {
          versions: [
            {
              version: 1,
              typeId: '_config@1',
              content: { ownerEntityId: OWNER, rosterId },
              updatedAt: at,
            },
          ],
          journal: [],
        },
      },
    });
    return Stack.open(adapter);
  };

  test.each(['', 'NOT-AN-ID', 7])('restoreVersion() refuses malformed %j', async (rosterId) => {
    const past = await withPastRoster(rosterId);
    await expect(past.restoreVersion(CONFIG, 1)).rejects.toThrow(StackValidationError);
  });

  test('restoreVersion() refuses a missing record or one of another family', async () => {
    const past = await withPastRoster(MISSING_ID);
    await expect(past.restoreVersion(CONFIG, 1)).rejects.toThrow(StackConflictError);
    await past.defineType({ id: NOTE, name: 'Note', schema: { text: { kind: 'text' } } });
    await past.create(NOTE, { text: 'not a group' }, { id: MISSING_ID });
    await expect(past.restoreVersion(CONFIG, 1)).rejects.toThrow(StackConflictError);
  });

  test('restoreVersion() refuses a group deleted since, and restores it once undeleted', async () => {
    const rosterId = await makeGroup();
    await designate(rosterId); // version 2
    await designate(null);
    await stack.delete(rosterId);
    await expect(stack.restoreVersion(CONFIG, 2)).rejects.toThrow(StackConflictError);

    await stack.undelete(rosterId);
    await stack.restoreVersion(CONFIG, 2);
    expect((await configContent()).rosterId).toBe(rosterId);
  });
});

describe('the designated roster stays while _config names it', () => {
  test.each([
    ['soft delete by the unscoped Stack', () => stack, {}],
    ['soft delete by the owner acting alone', () => stack.asEntity(OWNER), {}],
    ['soft delete by an admin of the roster', () => stack.asEntity(ADMIN), {}],
    ['purge by the unscoped Stack', () => stack, { purge: true }],
    ['purge by the owner acting alone', () => stack.asEntity(OWNER), { purge: true }],
  ])('%s is refused until the designation is cleared', async (_name, client, opts) => {
    const rosterId = await makeGroup();
    await designate(rosterId);
    const refused = client().delete(rosterId, opts);
    await expect(refused).rejects.toThrow(StackConflictError);
    await expect(refused).rejects.toThrow(/Clear _config\.rosterId first/);
    expect(await stack.get(rosterId)).not.toBeNull();

    await designate(null);
    await client().delete(rosterId, opts);
    expect(await stack.get(rosterId)).toBeNull();
  });

  test('purge stays owner-only, so an admin is refused it whatever _config names', async () => {
    const rosterId = await makeGroup();
    await designate(rosterId);
    const purge = () => stack.asEntity(ADMIN).delete(rosterId, { purge: true });
    await expect(purge()).rejects.toThrow(StackPermissionError);
    await designate(null);
    await expect(purge()).rejects.toThrow(StackPermissionError);
  });

  test('migrating it out of _group is refused', async () => {
    const rosterId = await makeGroup();
    await designate(rosterId);
    const migrate = () => stack.commitMigration(rosterId, NOTE, { text: 'was a group' });
    await expect(migrate()).rejects.toThrow(StackConflictError);
    await designate(null);
    expect((await migrate()).typeId).toBe(NOTE);
  });

  test('every other _group is deletable', async () => {
    await designate(await makeGroup());
    const other = await makeGroup('Friends');
    await stack.asEntity(ADMIN).delete(other);
    expect(await stack.get(other)).toBeNull();
  });
});

test('designation changes nothing about who manages the roster', async () => {
  const rosterId = await makeGroup();
  await designate(rosterId);
  const edits = [{ op: 'add', association: admin(STRANGER) }] as const;
  await expect(stack.asEntity(STRANGER).editAssociations(rosterId, edits)).rejects.toThrow(
    StackNotFoundError,
  );
  await stack.asEntity(ADMIN).editAssociations(rosterId, edits);
  expect((await stack.get(rosterId))!.associations).toContainEqual(admin(STRANGER));
});

// See docs/spec/identity.md § Finding the roster.
describe('getStackRoster()', () => {
  const MEMBER = 'did:key:member';

  /** A designated roster holding MEMBER, readable by its own members. */
  const designateReadable = async (): Promise<string> => {
    const id = await makeGroup();
    await stack.editAssociations(id, [
      {
        op: 'add',
        association: {
          kind: 'relationship',
          label: 'member',
          target: { kind: 'entity', entityId: MEMBER },
        },
      },
    ]);
    await stack.setAccess(id, [
      {
        kind: 'permission',
        label: 'read',
        grantee: { kind: 'group', groupId: id, role: 'member' },
      },
    ]);
    await designate(id);
    return id;
  };

  test('returns the designated _group, not another one', async () => {
    await makeGroup('Friends');
    const id = await makeGroup();
    await designate(id);
    const roster = await stack.getStackRoster();
    expect(roster!.id).toBe(id);
    expect(roster).toEqual(await stack.get(id));
  });

  test('is null while no roster is designated, whatever groups the stack holds', async () => {
    const id = await makeGroup();
    expect(await stack.getStackRoster()).toBeNull();
    await designate(id);
    await designate(null);
    expect(await stack.getStackRoster()).toBeNull();
  });

  test('a member of a roster its members may read gets it as get() answers', async () => {
    const id = await designateReadable();
    const view = stack.asEntity(MEMBER);
    const roster = await view.getStackRoster();
    expect(roster!.id).toBe(id);
    expect(roster).toEqual(await view.get(id));
    expect(await view.get(CONFIG)).toBeNull();
  });

  test('a requester who cannot read it gets null, as for no roster', async () => {
    for (const entity of [STRANGER, null]) {
      expect(await stack.asEntity(entity).getStackRoster()).toBeNull();
    }
    await designateReadable();
    for (const entity of [STRANGER, null]) {
      expect(await stack.asEntity(entity).getStackRoster()).toBeNull();
    }
  });

  test('designation alone gives a member no read', async () => {
    const id = await designateReadable();
    await stack.setAccess(id, []);
    expect(await stack.asEntity(MEMBER).getStackRoster()).toBeNull();
  });

  // Only a direct adapter write soft-deletes a designated roster.
  test('a soft-deleted roster is presented as get() presents a tombstone', async () => {
    const id = await designateReadable();
    await stack.setAccess(id, [{ kind: 'anyone', label: 'read' }]);
    await adapter.deleteRecord(id);

    const opts = { includeDeleted: true };
    const view = stack.asEntity(MEMBER);
    const tombstone = await view.getStackRoster();
    expect(tombstone).toEqual(await view.get(id, opts));
    expect(tombstone!.deletedAt).toBeInstanceOf(Date);
    expect(tombstone!.content).toEqual({});
    expect(tombstone!.associations).toBeUndefined();

    for (const whole of [stack, stack.asEntity(OWNER)]) {
      const roster = await whole.getStackRoster();
      expect(roster).toEqual(await whole.get(id, opts));
      expect(roster!.content).toEqual({ name: 'Members' });
    }
  });

  test('an adapter that answers for its server is asked instead of _config', async () => {
    const roster = (await stack.get(await makeGroup()))!;
    adapter.getRecord = async () => null;
    (adapter as StackAdapter).getStackRoster = async () => roster;
    expect(await stack.getStackRoster()).toBe(roster);
  });
});
