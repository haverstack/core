import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Stack } from '../src/stack/stack.js';
import {
  StackBadRequestError,
  StackConflictError,
  StackNotFoundError,
  StackPermissionError,
} from '../src/errors.js';
import { MemoryAdapter } from '../src/testing.js';
import type { StackClient } from '../src/stack/client.js';
import type { StackAdapter } from '../src/adapter/index.js';
import type {
  AuthorityAssociation,
  DataAssociation,
  GovernanceLogEntry,
  GrantGrantee,
  GroupRole,
} from '../src/types/index.js';

// See docs/spec/journal.md § The governance log.

const OWNER = 'did:key:owner';
const ADMIN = 'did:key:admin';
const MEMBER = 'did:key:member';
const STRANGER = 'did:key:stranger';
const APP = 'did:key:app';
const NOTE = 'com.example.test/note@1';
const CONFIG = '_config';

let adapter: MemoryAdapter;
let stack: Stack;

/** Moves the clock, so changes either side of it differ in `at`. */
const tick = () => vi.advanceTimersByTime(1000);

const on = (label: GroupRole, entityId: string): DataAssociation => ({
  kind: 'relationship',
  label,
  target: { kind: 'entity', entityId },
});
const READ_BY_STRANGER: AuthorityAssociation = {
  kind: 'permission',
  label: 'read',
  grantee: { kind: 'entity', entityId: STRANGER },
};

const makeGroup = async (name = 'Members') =>
  (await stack.create('_group@1', { name }, { associations: [on('admin', ADMIN)] })).id;
const designate = (rosterId: string | null) => stack.patchContent(CONFIG, { rosterId });
const add = (id: string, entityId: string, role: GroupRole = 'member') =>
  stack.editAssociations(id, [{ op: 'add', association: on(role, entityId) }]);
const remove = (id: string, entityId: string, role: GroupRole = 'member') =>
  stack.editAssociations(id, [{ op: 'remove', association: on(role, entityId) }]);
const rename = (id: string, name: string) => stack.patchContent(id, { name });
const grantTo = (grantee: GrantGrantee) =>
  stack.grantType('com.example.test/note', { actions: ['read-any'], grantee });
const toGroup = (groupId: string, role: GroupRole = 'member'): GrantGrantee => ({
  kind: 'group',
  groupId,
  role,
});

const say = ({ recordId, entry }: GovernanceLogEntry) => `${recordId}#${entry.seq}`;
const log = async (client: StackClient = stack) =>
  (await client.getGovernanceLog()).entries.map(say);
const opsOn = async (id: string, client: StackClient = stack) =>
  (await client.getGovernanceLog()).entries
    .filter((e) => e.recordId === id)
    .map((e) => e.entry.ops);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T00:00:00Z') });
  adapter = await MemoryAdapter.open({ ownerEntityId: OWNER });
  stack = await Stack.open(adapter);
  await stack.defineType({ id: NOTE, name: 'Note', schema: { text: { kind: 'text' } } });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('what counts as a governance change', () => {
  test('the roster, the grants naming it and the designation, oldest first', async () => {
    const id = await makeGroup();
    tick();
    await designate(id);
    tick();
    await add(id, MEMBER);
    tick();
    await stack.patchContent(id, { stackUrl: 'https://club.example' });
    tick();
    await stack.editAccess(id, [{ op: 'add', association: READ_BY_STRANGER }]);
    tick();
    const grant = await grantTo(toGroup(id));
    tick();
    await stack.delete(grant.id);
    tick();
    await designate(null);
    tick();
    await designate(id);

    const { entries, cursor } = await stack.getGovernanceLog();
    expect(entries.map((e) => [e.recordId, e.entry.ops])).toEqual([
      [id, ['create']],
      [CONFIG, ['patch']],
      [id, ['associate']],
      [id, ['patch']],
      [id, ['reshare']],
      [grant.id, ['create']],
      [grant.id, ['delete']],
      [CONFIG, ['patch']],
      [CONFIG, ['patch']],
    ]);
    expect(cursor).toBeNull();
    // Each is the Record's own journal entry, unaltered.
    expect(entries.filter((e) => e.recordId === id).map((e) => e.entry)).toEqual(
      await stack.getJournal(id),
    );
  });

  test('a reparent, a listing change, and a delete and undelete from before designation', async () => {
    const parent = await stack.create(NOTE, { text: 'container' });
    const id = await makeGroup();
    await stack.setParent(id, parent.id);
    await stack.setUnlisted(id, true);
    await stack.setUnlisted(id, false);
    await stack.delete(id);
    await stack.undelete(id);
    await designate(id);
    await expect(stack.delete(id)).rejects.toThrow(StackConflictError);

    const expected = [['create'], ['reparent'], ['unlist'], ['list'], ['delete'], ['undelete']];
    expect(await opsOn(id)).toEqual(expected);
    // Deletion moves nobody off the roster, so it ends no membership period.
    expect(await opsOn(id, stack.asEntity(ADMIN))).toEqual(expected);
  });

  test('grants naming the roster at either role, unlisted ones included', async () => {
    const id = await makeGroup();
    await designate(id);
    const members = await grantTo(toGroup(id));
    const admins = await grantTo(toGroup(id, 'admin'));
    await stack.setUnlisted(admins.id, true);
    expect(await opsOn(members.id)).toEqual([['create']]);
    expect(await opsOn(admins.id)).toEqual([['create'], ['unlist']]);
  });

  test('neither other groups nor grants naming anyone else', async () => {
    const id = await makeGroup();
    const other = await makeGroup('Friends');
    await designate(id);
    await rename(other, 'Old friends');
    await add(other, MEMBER);
    const others = [
      await grantTo(toGroup(other)),
      await grantTo({ kind: 'entity', entityId: MEMBER }),
      await grantTo({ kind: 'authenticated' }),
    ];
    for (const grant of others) await stack.delete(grant.id);
    expect(new Set((await stack.getGovernanceLog()).entries.map((e) => e.recordId))).toEqual(
      new Set([id, CONFIG]),
    );
  });

  test('a grant whose grantee is edited counts only while it names the roster', async () => {
    const id = await makeGroup();
    await designate(id);
    const grant = await grantTo({ kind: 'entity', entityId: MEMBER });
    await stack.patchContent(grant.id, { actions: ['create'] }); // seq 2
    // A patch merges one level deep, so the whole grantee is replaced.
    const replace = (grantee: GrantGrantee) => stack.patchContent(grant.id, { grantee });
    await replace(toGroup(id)); // seq 3
    await stack.setUnlisted(grant.id, true); // seq 4
    await replace({ kind: 'authenticated' }); // seq 5
    await stack.setUnlisted(grant.id, false); // seq 6
    await stack.delete(grant.id); // seq 7
    expect((await log()).filter((s) => s.startsWith(grant.id))).toEqual(
      [3, 4, 5].map((seq) => `${grant.id}#${seq}`),
    );
  });

  test('of the writes to _config, only those moving rosterId', async () => {
    const id = await makeGroup();
    await designate(id);
    await stack.setAccess(CONFIG, [{ kind: 'anyone', label: 'read' }]);
    expect(await opsOn(CONFIG)).toEqual([['patch']]);
  });

  test('reading the log writes nothing', async () => {
    const id = await makeGroup();
    await designate(id);
    const before = await adapter.head!();
    await stack.getGovernanceLog();
    await stack.asEntity(ADMIN).getGovernanceLog();
    expect(await adapter.head!()).toBe(before);
  });
});

describe('who sees which entries', () => {
  test('a member sees from the entry that added them to the one that removed them', async () => {
    const id = await makeGroup();
    tick();
    await designate(id);
    const before = await grantTo(toGroup(id));
    tick();
    await add(id, MEMBER); // seq 2
    tick();
    const during = await grantTo(toGroup(id, 'admin'));
    await rename(id, 'Club'); // seq 3
    tick();
    const member = stack.asEntity(MEMBER);
    const whileMember = [`${id}#2`, `${during.id}#1`, `${id}#3`].sort();
    expect((await log(member)).sort()).toEqual(whileMember);

    await remove(id, MEMBER); // seq 4
    tick();
    await rename(id, 'Society'); // seq 5
    await stack.delete(before.id);
    await designate(null);
    await designate(id);
    expect((await log(member)).sort()).toEqual([...whileMember, `${id}#4`].sort());

    tick();
    await add(id, MEMBER, 'admin'); // seq 6
    tick();
    await rename(id, 'Guild'); // seq 7
    expect((await log(member)).sort()).toEqual(
      [...whileMember, `${id}#4`, `${id}#6`, `${id}#7`].sort(),
    );
  });

  test('the roster orders its own entries, however close in time', async () => {
    const id = await makeGroup();
    await designate(id);
    await rename(id, 'Club'); // seq 2
    await add(id, MEMBER); // seq 3
    await remove(id, MEMBER); // seq 4
    await rename(id, 'Society'); // seq 5
    const seen = (await log(stack.asEntity(MEMBER))).filter((s) => s.startsWith(id));
    expect(seen).toEqual([`${id}#3`, `${id}#4`]);
  });

  test('one read of the roster journal gives both the entries and the periods', async () => {
    const id = await makeGroup();
    await designate(id);
    await add(id, MEMBER);
    const getJournal = vi.spyOn(adapter, 'getJournal');
    await stack.asEntity(MEMBER).getGovernanceLog();
    expect(getJournal.mock.calls.filter(([recordId]) => recordId === id)).toHaveLength(1);
  });

  test('a change of role is no gap in membership', async () => {
    const id = await makeGroup();
    await designate(id);
    tick();
    await add(id, MEMBER);
    tick();
    await add(id, MEMBER, 'admin');
    await remove(id, MEMBER);
    tick();
    const grant = await grantTo(toGroup(id));
    expect(await log(stack.asEntity(MEMBER))).toContain(`${grant.id}#1`);
  });

  test('someone on the roster since its creation sees it all, removed since or not', async () => {
    const id = await makeGroup();
    await designate(id);
    const admin = stack.asEntity(ADMIN);
    expect(await log(admin)).toEqual(await log());
    tick();
    await remove(id, ADMIN, 'admin'); // the creator, the owner, remains
    const all = await log();
    tick();
    await rename(id, 'Club');
    expect(await log(admin)).toEqual(all);
  });

  test('the owner acting alone sees every entry, on the roster or not', async () => {
    const id = await makeGroup();
    await designate(id);
    tick();
    await remove(id, OWNER, 'admin');
    tick();
    await rename(id, 'Club');
    await grantTo(toGroup(id));
    expect(await log(stack.asEntity(OWNER))).toEqual(await log());
    expect(await opsOn(id, stack.asEntity(OWNER))).toHaveLength(3);
  });

  test('members see the authority elements getJournal() keeps from them', async () => {
    const id = await makeGroup();
    await designate(id);
    await add(id, MEMBER);
    const change = { op: 'add', association: READ_BY_STRANGER } as const;
    await stack.editAccess(id, [change]);
    await stack.setAccess(id, [
      READ_BY_STRANGER,
      { kind: 'permission', label: 'read', grantee: { kind: 'entity', entityId: MEMBER } },
    ]);

    const member = stack.asEntity(MEMBER);
    await expect(member.getJournal(id)).rejects.toThrow(StackPermissionError);
    const { entries } = await member.getGovernanceLog();
    expect(entries.find((e) => e.entry.ops.includes('reshare'))!.entry.associations).toEqual([
      change,
    ]);
  });

  test('an app acting for a member, an admin or the owner is refused', async () => {
    const id = await makeGroup();
    await designate(id);
    await add(id, MEMBER);
    await add(id, APP, 'admin'); // a roster entry never counts on the principal's side
    for (const subjectId of [MEMBER, ADMIN, OWNER]) {
      const view = stack.asActor({ principalId: APP, subjectId });
      await expect(view.getGovernanceLog()).rejects.toThrow(StackPermissionError);
    }
  });

  test('the owner acting for a member sees what the member sees', async () => {
    const id = await makeGroup();
    await designate(id);
    tick();
    await add(id, MEMBER);
    const view = stack.asActor({ principalId: OWNER, subjectId: MEMBER });
    expect(await log(view)).toEqual([`${id}#2`]);
  });

  test('someone never on the roster learns of it only if they can read it', async () => {
    const id = await makeGroup();
    const refusal = (client: StackClient) => client.getGovernanceLog().catch((e: Error) => e);
    const none = (await refusal(stack)) as Error;
    await designate(id);
    for (const entity of [STRANGER, null]) {
      const refused = await refusal(stack.asEntity(entity));
      expect(refused).toBeInstanceOf(StackNotFoundError);
      expect((refused as Error).message).toBe(none.message);
    }
    await stack.setAccess(id, [READ_BY_STRANGER]);
    expect(await refusal(stack.asEntity(STRANGER))).toBeInstanceOf(StackPermissionError);
  });

  test('with no roster designated there is no log to read', async () => {
    const id = await makeGroup();
    await designate(id);
    await designate(null);
    for (const client of [stack, stack.asEntity(OWNER), stack.asEntity(ADMIN)]) {
      await expect(client.getGovernanceLog()).rejects.toThrow(StackNotFoundError);
    }
  });
});

describe('the window', () => {
  const pages = async (client: StackClient, limit: number) => {
    const seen: string[] = [];
    let after: string | undefined;
    do {
      const page = await client.getGovernanceLog({ after, limit });
      expect(page.entries.length).toBeGreaterThan(0);
      expect(page.entries.length).toBeLessThanOrEqual(limit);
      seen.push(...page.entries.map(say));
      after = page.cursor ?? undefined;
    } while (after);
    return seen;
  };

  test('paging returns every entry once, in order, entries at one instant included', async () => {
    const id = await makeGroup();
    await designate(id);
    await add(id, MEMBER);
    for (let i = 0; i < 4; i++) {
      await grantTo(toGroup(id));
      await rename(id, `Club ${i}`);
      if (i % 2) tick();
    }
    for (const client of [stack, stack.asEntity(MEMBER)]) {
      const { entries } = await client.getGovernanceLog();
      const keys = entries.map((e) => [e.entry.at.getTime(), e.recordId, e.entry.seq] as const);
      const sorted = [...keys].sort(
        (a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[2] - b[2]),
      );
      expect(keys).toEqual(sorted);
      expect(new Set(entries.map(say)).size).toBe(entries.length);
      for (const limit of [1, 2, 3, entries.length, 100]) {
        expect(await pages(client, limit)).toEqual(entries.map(say));
      }
    }
  });

  test('an entry appended between pages is neither missed nor a shift', async () => {
    const id = await makeGroup();
    await designate(id);
    tick();
    await rename(id, 'Club');
    const first = await stack.getGovernanceLog({ limit: 1 });
    tick();
    await rename(id, 'Society');
    const rest = await stack.getGovernanceLog({ after: first.cursor! });
    expect([...first.entries, ...rest.entries].map(say)).toEqual(await log());
  });

  test.each([
    { limit: 0 },
    { limit: -1 },
    { limit: 1.5 },
    { limit: NaN },
    { after: '' },
    { after: 'not a cursor' },
    { after: btoa('{}') },
    { after: btoa('["x","y",1]') },
  ])('%j is refused', async (query) => {
    await designate(await makeGroup());
    for (const client of [stack, stack.asEntity(OWNER), stack.asEntity(ADMIN)]) {
      await expect(client.getGovernanceLog(query)).rejects.toThrow(StackBadRequestError);
    }
  });
});

test('an adapter that answers for its server is asked instead, with its own cursor', async () => {
  const page = { entries: [], cursor: null };
  const getGovernanceLog = vi.fn(async () => page);
  (adapter as StackAdapter).getGovernanceLog = getGovernanceLog;
  const query = { after: 'a cursor core never minted', limit: 2 };
  expect(await stack.getGovernanceLog(query)).toBe(page);
  expect(getGovernanceLog).toHaveBeenCalledWith(query);
  await expect(stack.getGovernanceLog({ limit: 0 })).rejects.toThrow(StackBadRequestError);
  expect(getGovernanceLog).toHaveBeenCalledTimes(1);
});
