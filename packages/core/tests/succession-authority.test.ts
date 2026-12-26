import { beforeEach, describe, expect, test, vi } from 'vitest';
import { Stack } from '../src/stack/stack.js';
import { StackNotFoundError, StackPermissionError } from '../src/errors.js';
import { MemoryAdapter } from '../src/testing.js';
import { base64urlEncode } from '../src/wire/index.js';
import type {
  AuthorityAssociation,
  DataAssociation,
  DelegationVerifier,
  GrantAction,
  GrantContent,
  StackRecord,
  VerifiedDelegation,
} from '../src/types/index.js';

// What succeed() moves from the old DID to the new one, and what stays.
// See docs/spec/identity.md § What moves and what stays.

const OWNER = 'did:key:z6MkOwner';
const ALICE = 'did:key:z6MkAlice';
const NEW = 'did:key:z6MkNew';
const BOB = 'did:key:z6MkBob';
const OFFLINE = 'did:key:z6MkOffline';
const NOTE_FAMILY = 'com.example.test/note';
const NOTE = `${NOTE_FAMILY}@1`;

/** Core verifies no signatures, so a registry stands in for the verifier. */
const registry = new Map<string, VerifiedDelegation>();
const verifyDelegation: DelegationVerifier = async (chain) => {
  const verified = registry.get(chain.map((link) => link.join('.')).join('|'));
  if (!verified) throw new Error('not a chain this test issued');
  return verified;
};
const issue = (
  subjectId: string,
  principalId: string,
  cids: string[],
  expiresAt: Date | null = null,
): Uint8Array[] => {
  const link = Uint8Array.of(registry.size >> 8, registry.size & 0xff, 1);
  registry.set(link.join('.'), {
    kind: 'succession',
    subjectId,
    principalId,
    notBefore: null,
    expiresAt,
    cids,
    issuers: [subjectId, OFFLINE].slice(0, cids.length),
  });
  return [link];
};
const card = (did: string) =>
  stack.create('_entity@1', {
    did,
    name: 'Alice',
    successor: base64urlEncode(issue(did, OFFLINE, [`commit-${did}`])[0]!),
  });
const chainOf = (from: string, to: string, expiresAt?: Date) =>
  issue(from, to, [`commit-${from}`, `succeed-${to}`], expiresAt);

const element = (label: 'read' | 'write', entityId: string): AuthorityAssociation => ({
  kind: 'permission',
  label,
  grantee: { kind: 'entity', entityId },
});
const rostered = (label: string, entityId: string): DataAssociation => ({
  kind: 'relationship',
  label,
  target: { kind: 'entity', entityId },
});
const grant = (entityId: string, actions: GrantAction[], baseId = NOTE_FAMILY) =>
  stack.grantType(baseId, { actions, grantee: { kind: 'entity', entityId } });
const grantsNaming = async (entityId: string) =>
  (await stack.listTypeGrants()).filter((g) => {
    const { grantee } = g.content as GrantContent;
    return grantee.kind === 'entity' && grantee.entityId === entityId;
  });
const note = (createdBy?: string, permissions?: AuthorityAssociation[]) =>
  stack.create(
    NOTE,
    { text: 'x' },
    { ...(createdBy && { createdBy: { subjectId: createdBy } }), permissions },
  );
const reread = async (record: StackRecord) =>
  (await stack.get(record.id, { includeDeleted: true }))!;
const ids = (records: StackRecord[]) => records.map((r) => r.id).sort();

let adapter: MemoryAdapter;
let stack: Stack;

beforeEach(async () => {
  adapter = await MemoryAdapter.open({ ownerEntityId: OWNER });
  stack = await Stack.open(adapter, { verifyDelegation });
  await stack.defineType({ id: NOTE, name: 'Note', schema: { text: { kind: 'text' } } });
  await card(ALICE);
});

describe('grants', () => {
  test('a grant naming the old DID names the new one, which can do what the old could', async () => {
    const { id } = await grant(ALICE, ['read-any', 'update-any']);
    const record = await note();
    await stack.asEntity(ALICE).patchContent(record.id, { text: 'before' });

    await stack.succeed(chainOf(ALICE, NEW));
    expect((await stack.get(id))!.content).toEqual({
      baseId: NOTE_FAMILY,
      actions: ['read-any', 'update-any'],
      grantee: { kind: 'entity', entityId: NEW },
    });
    await stack.asEntity(NEW).patchContent(record.id, { text: 'after' });
    expect(await stack.asEntity(ALICE).get(record.id)).toBeNull();
    await expect(stack.asEntity(ALICE).patchContent(record.id, { text: 'x' })).rejects.toThrow(
      StackNotFoundError,
    );
  });

  test('an unlisted grant moves, and one naming anyone else does not', async () => {
    const hidden = await grant(ALICE, ['create']);
    await stack.setUnlisted(hidden.id, true);
    const others = [
      await grant(BOB, ['create']),
      await stack.grantType(NOTE_FAMILY, {
        actions: ['create'],
        grantee: { kind: 'authenticated' },
      }),
    ];
    await stack.succeed(chainOf(ALICE, NEW));
    expect(ids(await grantsNaming(NEW))).toEqual([hidden.id]);
    for (const other of others) expect(await reread(other)).toEqual(other);
  });

  test('one the new DID already holds is withdrawn rather than duplicated', async () => {
    const own = await grant(NEW, ['read-any', 'create']);
    const same = await grant(ALICE, ['create', 'read-any']);
    const wider = await grant(ALICE, ['create', 'read-any', 'update-any']);
    await stack.succeed(chainOf(ALICE, NEW));
    expect(ids(await grantsNaming(NEW))).toEqual([own.id, wider.id].sort());
    expect(await grantsNaming(ALICE)).toEqual([]);
    expect((await reread(same)).deletedAt).toBeDefined();
  });

  test('the move is journalled to the session that presented the chain', async () => {
    const { id } = await grant(ALICE, ['create']);
    await stack.asEntity(NEW).succeed(chainOf(ALICE, NEW));
    expect((await stack.getJournal(id)).at(-1)).toMatchObject({
      ops: ['patch'],
      actor: { subjectId: NEW },
    });
  });
});

describe('permission elements', () => {
  test('every element naming the old DID names the new one, on every kind of Record', async () => {
    const shared = await note(undefined, [element('read', ALICE), element('write', ALICE)]);
    const mixed = await note(undefined, [
      { kind: 'anyone', label: 'read' },
      element('read', BOB),
      element('write', ALICE),
    ]);
    const unlisted = await note(undefined, [element('read', ALICE)]);
    await stack.setUnlisted(unlisted.id, true);
    await stack.setAccess('_config', [element('read', ALICE)]);

    await stack.succeed(chainOf(ALICE, NEW));
    expect((await reread(shared)).permissions).toEqual([
      element('read', NEW),
      element('write', NEW),
    ]);
    expect((await reread(mixed)).permissions).toEqual([
      { kind: 'anyone', label: 'read' },
      element('read', BOB),
      element('write', NEW),
    ]);
    expect((await reread(unlisted)).permissions).toEqual([element('read', NEW)]);
    expect((await stack.get('_config'))!.permissions).toEqual([element('read', NEW)]);
    expect(await stack.asEntity(ALICE).get(shared.id)).toBeNull();
    await stack.asEntity(NEW).patchContent(shared.id, { text: 'new' });
  });

  test('one the new DID already holds leaves one element, not two', async () => {
    const record = await note(undefined, [element('read', NEW), element('read', ALICE)]);
    await stack.succeed(chainOf(ALICE, NEW));
    expect((await reread(record)).permissions).toEqual([element('read', NEW)]);
  });

  test('more Records than one page holds all move', async () => {
    for (let i = 0; i < 205; i++) await note(undefined, [element('read', ALICE)]);
    await stack.succeed(chainOf(ALICE, NEW));
    const seen = async (did: string) =>
      (await stack.asEntity(did).query({ filter: { typeId: NOTE }, limit: 1000 })).records.length;
    expect(await seen(NEW)).toBe(205);
    expect(await seen(ALICE)).toBe(0);
  });

  test('an adapter with no queryReadable() moves them too', async () => {
    const record = await note(undefined, [element('read', ALICE)]);
    Object.assign(adapter, { queryReadable: undefined });
    await stack.succeed(chainOf(ALICE, NEW));
    expect((await reread(record)).permissions).toEqual([element('read', NEW)]);
  });
});

describe('rosters', () => {
  const group = (...associations: DataAssociation[]) =>
    stack.create('_group@1', { name: 'g' }, { associations });

  test('member and admin entries move, a sole admin included', async () => {
    const administered = await stack.create(
      '_group@1',
      { name: 'g' },
      { createdBy: { subjectId: ALICE } },
    );
    const joined = await group(rostered('member', ALICE), rostered('contact', ALICE));
    const shared = await note(undefined, [
      {
        kind: 'permission',
        label: 'read',
        grantee: { kind: 'group', groupId: joined.id, role: 'member' },
      },
    ]);

    await stack.succeed(chainOf(ALICE, NEW));
    expect((await reread(administered)).associations).toEqual([rostered('admin', NEW)]);
    // Only a roster entry confers anything; another label is data.
    expect((await reread(joined)).associations).toEqual(
      expect.arrayContaining([rostered('member', NEW), rostered('contact', ALICE)]),
    );
    expect((await reread(joined)).associations).not.toContainEqual(rostered('member', ALICE));

    expect(await stack.asEntity(NEW).get(shared.id)).not.toBeNull();
    expect(await stack.asEntity(ALICE).get(shared.id)).toBeNull();
    await stack.asEntity(NEW).patchContent(administered.id, { name: 'renamed' });
    await expect(
      stack.asEntity(ALICE).patchContent(administered.id, { name: 'x' }),
    ).rejects.toThrow();
  });

  test('an entry the new DID already holds is left as one', async () => {
    const both = await group(rostered('member', ALICE), rostered('member', NEW));
    await stack.succeed(chainOf(ALICE, NEW));
    const members = (await reread(both)).associations!.filter((a) => a.label === 'member');
    expect(members).toEqual([rostered('member', NEW)]);
  });
});

describe('attribution stays', () => {
  test('createdBy, updatedBy, journal actors and snapshots still name the old DID', async () => {
    await grant(ALICE, ['create', 'read-own', 'update-own']);
    const alice = stack.asEntity(ALICE);
    const written = await alice.create(
      NOTE,
      { text: 'a' },
      { permissions: [element('read', ALICE)] },
    );
    await alice.patchContent(written.id, { text: 'b' });
    const before = await reread(written);
    const journal = await stack.getJournal(written.id);
    const versions = await stack.getVersions(written.id);

    await stack.asEntity(NEW).succeed(chainOf(ALICE, NEW));
    const after = await reread(written);
    expect(after).toEqual({ ...before, permissions: [element('read', NEW)] });
    expect(after.createdBy).toEqual({ subjectId: ALICE });
    expect(after.updatedBy).toEqual({ subjectId: ALICE });
    expect(await stack.getVersions(written.id)).toEqual(versions);
    // The move is appended, and names who made it.
    const entries = await stack.getJournal(written.id);
    expect(entries.slice(0, -1)).toEqual(journal);
    expect(journal.map((e) => e.actor)).toEqual([{ subjectId: ALICE }, { subjectId: ALICE }]);
    expect(entries.at(-1)).toMatchObject({ ops: ['reshare'], actor: { subjectId: NEW } });
    expect(
      (await stack.query({ filter: { typeId: NOTE, createdBy: { subjectId: ALICE } } })).records,
    ).toHaveLength(1);
  });
});

describe('authorship follows for access decisions', () => {
  test('-own reaches what the old DID wrote, by gate and by query alike', async () => {
    await grant(ALICE, ['read-own', 'update-own', 'delete-own']);
    const old = await note(ALICE);
    await note(BOB);
    await stack.succeed(chainOf(ALICE, NEW));
    const recent = await note(NEW);

    const view = stack.asEntity(NEW);
    expect(ids((await view.query({ filter: { typeId: NOTE } })).records)).toEqual(
      ids([old, recent]),
    );
    const updated = await view.patchContent(old.id, { text: 'as the new DID' });
    expect(updated.createdBy).toEqual({ subjectId: ALICE });
    expect(updated.updatedBy).toEqual({ subjectId: NEW });
    await view.delete(old.id);
  });

  test('the old DID authors nothing, even under a grant to everyone', async () => {
    await stack.grantType(NOTE_FAMILY, {
      actions: ['read-own', 'update-own'],
      grantee: { kind: 'authenticated' },
    });
    const old = await note(ALICE);
    expect(await stack.asEntity(ALICE).get(old.id)).not.toBeNull();
    await stack.succeed(chainOf(ALICE, NEW));
    expect(await stack.asEntity(ALICE).get(old.id)).toBeNull();
    expect((await stack.asEntity(ALICE).query({ filter: { typeId: NOTE } })).records).toEqual([]);
    expect(await stack.asEntity(NEW).get(old.id)).not.toBeNull();
  });

  test('the new DID may reshare what the old one wrote, and the old one may not', async () => {
    const old = await note(ALICE, [{ kind: 'anyone', label: 'read' }]);
    const share = [{ op: 'add', association: element('read', BOB) }] as const;
    await expect(stack.asEntity(NEW).editAccess(old.id, share)).rejects.toThrow(
      StackPermissionError,
    );
    await stack.succeed(chainOf(ALICE, NEW));
    await expect(stack.asEntity(ALICE).editAccess(old.id, share)).rejects.toThrow(
      StackPermissionError,
    );
    const reshared = await stack.asEntity(NEW).editAccess(old.id, share);
    expect(reshared.permissions).toContainEqual(element('read', BOB));
  });

  test('an upload by the old DID is the new one’s to download', async () => {
    await grant(ALICE, ['create', 'read-own'], '_attachment');
    const upload = await stack
      .asEntity(ALICE)
      .putAttachment(Uint8Array.of(1, 2, 3), { mimeType: 'text/plain' });
    const { fileId } = upload.content;
    await stack.succeed(chainOf(ALICE, NEW));
    expect(await stack.asEntity(NEW).getAttachment(fileId)).toEqual(Uint8Array.of(1, 2, 3));
    await expect(stack.asEntity(ALICE).getAttachment(fileId)).rejects.toThrow(StackPermissionError);
  });

  test('a live subscription follows it from its next delivery', async () => {
    await stack.grantType(NOTE_FAMILY, {
      actions: ['read-own'],
      grantee: { kind: 'authenticated' },
    });
    const old = await note(ALICE);
    const heard: Record<string, string[]> = { [ALICE]: [], [NEW]: [] };
    for (const did of [ALICE, NEW]) {
      await stack.asEntity(did).subscribe((change) => heard[did]!.push(change.recordId), {
        filter: { typeId: NOTE },
      });
    }
    await stack.patchContent(old.id, { text: 'before' });
    await vi.waitFor(() => expect(heard).toEqual({ [ALICE]: [old.id], [NEW]: [] }));
    await stack.succeed(chainOf(ALICE, NEW));
    await stack.patchContent(old.id, { text: 'after' });
    await vi.waitFor(() => expect(heard).toEqual({ [ALICE]: [old.id], [NEW]: [old.id] }));
  });

  test('one DID that has succeeded two authors what both wrote', async () => {
    await card(BOB);
    await grant(NEW, ['read-own']);
    const written = [await note(ALICE), await note(BOB)];
    await stack.succeed(chainOf(ALICE, NEW));
    await stack.succeed(chainOf(BOB, NEW));
    const { records } = await stack.asEntity(NEW).query({ filter: { typeId: NOTE } });
    expect(ids(records)).toEqual(ids(written));
  });
});

describe('an interrupted succession', () => {
  // One failure inside each kind of move, after an earlier Record moved.
  test.each(['patchContent', 'editAccess', 'editAssociations'] as const)(
    'finishes its moves on a retry after %s fails partway',
    async (method) => {
      const grants = [await grant(ALICE, ['create']), await grant(ALICE, ['read-any'])];
      const notes = [
        await note(undefined, [element('read', ALICE)]),
        await note(undefined, [element('read', ALICE)]),
      ];
      const groups = [];
      for (const name of ['a', 'b']) {
        groups.push(await stack.create('_group@1', { name }, { createdBy: { subjectId: ALICE } }));
      }

      const write = adapter[method].bind(adapter) as (...args: unknown[]) => Promise<StackRecord>;
      let calls = 0;
      const spy = vi.spyOn(adapter, method).mockImplementation(async (...args: unknown[]) => {
        if (++calls === 2) throw new Error('disk full');
        return write(...args);
      });
      const chain = chainOf(ALICE, NEW);
      await expect(stack.succeed(chain)).rejects.toThrow('disk full');
      spy.mockRestore();
      expect(await stack.getSuccession(ALICE)).toEqual({ from: ALICE, to: NEW });

      await stack.succeed(chain);
      expect(ids(await grantsNaming(NEW))).toEqual(ids(grants));
      expect(await grantsNaming(ALICE)).toEqual([]);
      for (const n of notes) {
        expect((await reread(n)).permissions).toEqual([element('read', NEW)]);
      }
      for (const g of groups) {
        expect((await reread(g)).associations).toEqual([rostered('admin', NEW)]);
      }
      expect(await stack.getEntityByDid(NEW)).not.toBeNull();
    },
  );

  test('a retry with nothing left writes nothing', async () => {
    const { id } = await grant(ALICE, ['create']);
    const chain = chainOf(ALICE, NEW);
    await stack.succeed(chain);
    const journal = await stack.getJournal(id);
    await stack.succeed(chain);
    expect(await stack.getJournal(id)).toEqual(journal);
  });

  test('a soft-deleted Record keeps the old DID until a retry after its undelete', async () => {
    const record = await note(undefined, [element('read', ALICE)]);
    await stack.delete(record.id);
    const chain = chainOf(ALICE, NEW);
    await stack.succeed(chain);
    await stack.undelete(record.id);
    expect((await reread(record)).permissions).toEqual([element('read', ALICE)]);
    await stack.succeed(chain);
    expect((await reread(record)).permissions).toEqual([element('read', NEW)]);
  });
});

test('the owner’s own succession moves no references', async () => {
  await card(OWNER);
  const granted = await grant(OWNER, ['create']);
  const shared = await note(undefined, [element('read', OWNER)]);
  await stack.succeed(chainOf(OWNER, NEW));
  expect(await reread(granted)).toEqual(granted);
  expect(await reread(shared)).toEqual(shared);
  expect(stack.ownerEntityId).toBe(OWNER);
});
