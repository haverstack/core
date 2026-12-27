import { beforeEach, describe, expect, test, vi } from 'vitest';
import { Stack } from '../src/stack/stack.js';
import { DelegationRefusedError, StackConflictError, StackPermissionError } from '../src/errors.js';
import { MemoryAdapter } from '../src/testing.js';
import { base64urlEncode } from '../src/wire/index.js';
import type {
  DataAssociation,
  DelegationVerifier,
  StackRecord,
  VerifiedDelegation,
} from '../src/types/index.js';

// What moves when the identity succeeded is the stack's owner.
// See docs/spec/identity.md § Succeeding the owner.

const OWNER = 'did:key:z6MkOwner';
const NEW = 'did:key:z6MkNew';
const BOB = 'did:key:z6MkBob';
const OFFLINE = 'did:key:z6MkOffline';
const APP = 'did:key:z6MkApp';
const NOTE_FAMILY = 'com.example.test/note';
const NOTE = `${NOTE_FAMILY}@1`;
const ENTITY = '_entity@1';
const CONFIG = '_config';

/** Core verifies no signatures, so a registry stands in for the verifier. */
const COMMITMENT = [Uint8Array.of(1)];
const CHAIN = [Uint8Array.of(1), Uint8Array.of(2)];
const DELEGATION = [Uint8Array.of(3)];
const bounds = { notBefore: null, expiresAt: null };
const registry = new Map<string, VerifiedDelegation>([
  [
    '1',
    {
      kind: 'succession',
      subjectId: OWNER,
      principalId: OFFLINE,
      ...bounds,
      cids: ['commit'],
      issuers: [OWNER],
    },
  ],
  [
    '1|2',
    {
      kind: 'succession',
      subjectId: OWNER,
      principalId: NEW,
      ...bounds,
      cids: ['commit', 'succeed'],
      issuers: [OWNER, OFFLINE],
    },
  ],
  [
    '3',
    {
      kind: 'record',
      subjectId: NEW,
      principalId: APP,
      ...bounds,
      cids: ['delegate'],
      issuers: [NEW],
      families: [NOTE_FAMILY],
      verbs: ['read'],
    },
  ],
]);
const verifyDelegation: DelegationVerifier = async (chain) => {
  const verified = registry.get(chain.map((link) => link.join('.')).join('|'));
  if (!verified) throw new Error('not a chain this test issued');
  return verified;
};

const ownerProfile = { name: 'Jane', successor: base64urlEncode(COMMITMENT[0]!) };
const open = () => Stack.open(adapter, { verifyDelegation, ownerProfile });
const cards = async () =>
  (
    await stack.query({
      filter: { baseId: '_entity', includeDeleted: true, includeUnlisted: true },
    })
  ).records;
const ownerOnly = (did: string) => stack.asEntity(did).setAccess(CONFIG, []);
const admin = (entityId: string): DataAssociation => ({
  kind: 'relationship',
  label: 'admin',
  target: { kind: 'entity', entityId },
});

let adapter: MemoryAdapter;
let stack: Stack;

beforeEach(async () => {
  adapter = await MemoryAdapter.open({ ownerEntityId: OWNER });
  stack = await open();
  await stack.defineType({ id: NOTE, name: 'Note', schema: { text: { kind: 'text' } } });
});

describe('ownership moves', () => {
  test('_config, the adapter and getOwnerEntity() all name the new DID', async () => {
    const old = (await stack.getOwnerEntity())!;
    await stack.succeed(CHAIN);

    expect((await stack.get(CONFIG))!.content).toEqual({ ownerEntityId: NEW });
    expect(stack.ownerEntityId).toBe(NEW);
    expect(adapter.ownerEntityId).toBe(NEW);
    const card = (await stack.getOwnerEntity())!;
    expect(card.content).toEqual({ did: NEW, name: 'Jane' });
    expect(await stack.asEntity(NEW).getOwnerEntity()).toEqual(card);
    expect(await stack.getEntityByDid(OWNER)).toEqual(old);
  });

  test('as an ordinary versioned write, journalled to who presented the chain', async () => {
    const heard: string[] = [];
    await stack.subscribe((change) => heard.push(change.recordId));
    await stack.asEntity(NEW).succeed(CHAIN);

    const config = (await stack.get(CONFIG))!;
    expect(config).toMatchObject({ version: 2, updatedBy: { subjectId: NEW } });
    expect((await stack.getJournal(CONFIG)).at(-1)).toMatchObject({
      ops: ['patch'],
      actor: { subjectId: NEW },
    });
    expect((await stack.getVersion(CONFIG, 1))!.content).toEqual({ ownerEntityId: OWNER });
    await vi.waitFor(() => expect(heard).toContain(CONFIG));
  });

  test('the roster designated in _config stays', async () => {
    const { id } = await stack.create('_group@1', { name: 'members' });
    await stack.patchContent(CONFIG, { rosterId: id });
    await stack.succeed(CHAIN);
    expect((await stack.get(CONFIG))!.content).toEqual({ ownerEntityId: NEW, rosterId: id });
  });

  test('succeeding anyone else leaves the owner', async () => {
    registry.set('4', { ...registry.get('1')!, subjectId: BOB, issuers: [BOB] });
    registry.set('4|2', { ...registry.get('1|2')!, subjectId: BOB, issuers: [BOB, OFFLINE] });
    const link = Uint8Array.of(4);
    await stack.create(ENTITY, { did: BOB, name: 'Bob', successor: base64urlEncode(link) });
    await stack.succeed([link, Uint8Array.of(2)]);
    expect((await stack.get(CONFIG))!.content).toEqual({ ownerEntityId: OWNER });
  });
});

describe('every other write of _config refuses to change ownerEntityId', () => {
  beforeEach(() =>
    stack.defineType({
      id: '_config@2',
      name: 'Config',
      schema: { ownerEntityId: { kind: 'string', required: true } },
    }),
  );

  test.each(['before', 'after'])('%s a succession, for the owner too', async (when) => {
    if (when === 'after') await stack.succeed(CHAIN);
    const owner = when === 'after' ? NEW : OWNER;
    const other = when === 'after' ? OWNER : NEW;
    for (const s of [stack, stack.asEntity(owner)]) {
      const writes = {
        patch: () => s.patchContent(CONFIG, { ownerEntityId: other }),
        clear: () => s.patchContent(CONFIG, { ownerEntityId: '' }),
        migrate: () => s.commitMigration(CONFIG, '_config@2', { ownerEntityId: other }),
        delete: () => s.delete(CONFIG),
        purge: () => s.delete(CONFIG, { purge: true }),
      };
      for (const [verb, write] of Object.entries(writes)) {
        await expect(write(), verb).rejects.toThrow(StackConflictError);
      }
    }
    expect(stack.ownerEntityId).toBe(owner);
  });

  test('a restore cannot bring the old owner back', async () => {
    await stack.succeed(CHAIN);
    for (const s of [stack, stack.asEntity(NEW)]) {
      await expect(s.restoreVersion(CONFIG, 1)).rejects.toThrow(StackConflictError);
    }
    expect(stack.ownerEntityId).toBe(NEW);
  });
});

describe('owner standing', () => {
  test('an owner-only verb is the new DID’s and no longer the old one’s', async () => {
    const [from, to] = [stack.asEntity(OWNER), stack.asEntity(NEW)];
    await expect(ownerOnly(OWNER)).resolves.toBeDefined();
    await expect(ownerOnly(NEW)).rejects.toThrow(StackPermissionError);
    await from.query({});

    await stack.succeed(CHAIN);
    await expect(ownerOnly(OWNER)).rejects.toThrow(StackPermissionError);
    await expect(ownerOnly(NEW)).resolves.toBeDefined();
    // Views taken before it follow too.
    await expect(from.setAccess(CONFIG, [])).rejects.toThrow(StackPermissionError);
    await expect(to.setAccess(CONFIG, [])).resolves.toBeDefined();
  });

  test('what the owner wrote is the new DID’s to read, and closed to the old one', async () => {
    const { id } = await stack.asEntity(OWNER).create(NOTE, { text: 'x' });
    await stack.succeed(CHAIN);
    expect(await stack.asEntity(OWNER).get(id)).toBeNull();
    expect((await stack.asEntity(OWNER).query({})).records).toEqual([]);
    expect((await stack.asEntity(NEW).get(id))!.createdBy).toEqual({ subjectId: OWNER });
  });

  test('nothing naming the old DID goes on conferring authority on it', async () => {
    const group = await stack.create('_group@1', { name: 'members' });
    expect(group.associations).toEqual([admin(OWNER)]);
    const shared = await stack.create(
      NOTE,
      { text: 'x' },
      {
        permissions: [
          { kind: 'permission', label: 'read', grantee: { kind: 'entity', entityId: OWNER } },
        ],
      },
    );
    const grant = await stack.grantType(NOTE_FAMILY, {
      actions: ['create'],
      grantee: { kind: 'entity', entityId: OWNER },
    });
    await stack.succeed(CHAIN);
    expect((await stack.get(group.id))!.associations).toEqual([admin(NEW)]);
    expect(await stack.asEntity(OWNER).get(shared.id)).toBeNull();
    expect((await stack.get(grant.id))!.content).toMatchObject({ grantee: { entityId: NEW } });
    await expect(stack.asEntity(OWNER).patchContent(group.id, { name: 'x' })).rejects.toThrow();
  });

  test('live subscriptions follow it from their next delivery', async () => {
    const heard: Record<string, string[]> = { [OWNER]: [], [NEW]: [] };
    for (const did of [OWNER, NEW]) {
      await stack.asEntity(did).subscribe((change) => heard[did]!.push(change.recordId), {
        filter: { typeId: NOTE },
      });
    }
    const before = await stack.create(NOTE, { text: 'before' });
    await vi.waitFor(() => expect(heard).toEqual({ [OWNER]: [before.id], [NEW]: [] }));
    await stack.succeed(CHAIN);
    const after = await stack.create(NOTE, { text: 'after' });
    await vi.waitFor(() => expect(heard).toEqual({ [OWNER]: [before.id], [NEW]: [after.id] }));
  });

  test('a live delegation from the new DID is held to the roster once it is the owner', async () => {
    const { id } = await stack.create('_group@1', { name: 'members' });
    await stack.patchContent(CONFIG, { rosterId: id });
    const session = { subjectId: NEW, principalId: APP, delegationChain: DELEGATION };
    const onError = vi.fn();
    await stack.asActor(session).subscribe(() => {}, { onError });
    await stack.create(NOTE, { text: 'before' });
    await stack.succeed(CHAIN);
    await stack.create(NOTE, { text: 'after' });
    await vi.waitFor(() => expect(onError).toHaveBeenCalled());
    expect(onError.mock.calls[0]![0]).toBeInstanceOf(DelegationRefusedError);
    await expect(stack.asActor(session).query({})).rejects.toThrow(DelegationRefusedError);
  });
});

describe('the reserved owner DID', () => {
  test('is the new one, and the old one is claimed like any other', async () => {
    await stack.grantType('_entity', {
      actions: ['create'],
      grantee: { kind: 'entity', entityId: BOB },
    });
    const claim = (did: string) => stack.asEntity(BOB).create(ENTITY, { did, name: 'Mallory' });
    await expect(claim(OWNER)).rejects.toThrow(StackPermissionError);

    await stack.succeed(CHAIN);
    await expect(claim(NEW)).rejects.toThrow(StackPermissionError);
    // Only its card's uniqueness holds the old DID now.
    await expect(claim(OWNER)).rejects.toThrow(StackConflictError);
    await stack.delete((await stack.getEntityByDid(OWNER))!.id, { purge: true });
    await expect(claim(OWNER)).resolves.toBeDefined();
  });
});

describe('reopening with ownerProfile', () => {
  test('adopts the new DID’s card and creates none', async () => {
    await stack.succeed(CHAIN);
    const before = await cards();
    stack = await open();
    expect(stack.ownerEntityId).toBe(NEW);
    expect(await cards()).toEqual(before);
    expect((await stack.getOwnerEntity())!.content).toEqual({ did: NEW, name: 'Jane' });
  });

  test('adopts a card the new DID already had', async () => {
    const own = await stack.create(ENTITY, { did: NEW, name: 'Jane’s new key' });
    await stack.succeed(CHAIN);
    stack = await open();
    expect(await stack.getOwnerEntity()).toEqual(own);
    expect(await cards()).toHaveLength(2);
  });
});

test.each(['before', 'after'])(
  'a failure %s ownership moves leaves a stack that reopens, and a retry finishes',
  async (when) => {
    const { id } = await stack.create('_group@1', { name: 'members' });
    const method = when === 'before' ? 'patchContent' : 'editAssociations';
    const spy = vi.spyOn(adapter, method).mockImplementation(async (): Promise<StackRecord> => {
      throw new Error('disk full');
    });
    await expect(stack.succeed(CHAIN)).rejects.toThrow('disk full');
    spy.mockRestore();
    stack = await open();
    expect(stack.ownerEntityId).toBe(when === 'before' ? OWNER : NEW);

    await stack.succeed(CHAIN);
    expect(stack.ownerEntityId).toBe(NEW);
    expect((await stack.get(id))!.associations).toEqual([admin(NEW)]);
    expect(await cards()).toHaveLength(2);
    const { version } = (await stack.get(CONFIG))!;
    await stack.succeed(CHAIN);
    expect((await stack.get(CONFIG))!.version).toBe(version);
  },
);
