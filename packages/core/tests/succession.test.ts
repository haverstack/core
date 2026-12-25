import { beforeEach, describe, expect, test, vi } from 'vitest';
import { Stack } from '../src/stack/stack.js';
import {
  DelegationRefusedError,
  StackConflictError,
  StackPermissionError,
  StackValidationError,
} from '../src/errors.js';
import { MemoryAdapter } from '../src/testing.js';
import { base64urlEncode } from '../src/wire/index.js';
import type {
  DelegationVerifier,
  VerifiedDelegation,
  VerifiedSuccession,
} from '../src/types/index.js';

// succeed() records that one identity follows another, once, and ends the
// old one's delegations. See docs/spec/identity.md § Succession.

const OWNER = 'did:key:z6MkOwner';
const ALICE = 'did:key:z6MkAlice';
const NEW = 'did:key:z6MkNew';
const NEWER = 'did:key:z6MkNewer';
const OFFLINE = 'did:key:z6MkOffline';
const APP = 'did:key:z6MkApp';
const NOTE = 'com.example.test/note@1';
const ENTITY = '_entity@1';
const SUCCESSION = '_succession@1';
const COMMITMENT = 'zdpuCommitment';

/**
 * Core verifies no signatures, so a registry stands in for the verifier.
 * packages/ucan/tests/succession.test.ts records a real chain.
 */
const registry = new Map<string, VerifiedDelegation>();
const verifyDelegation: DelegationVerifier = async (chain) => {
  const verified = registry.get(chain.map((link) => link.join('.')).join('|'));
  if (!verified) throw new Error('not a chain this test issued');
  return verified;
};
const issue = (verified: VerifiedDelegation): Uint8Array[] => {
  const link = Uint8Array.of(registry.size >> 8, registry.size & 0xff, 1);
  registry.set(link.join('.'), verified);
  return [link];
};
const commitmentOf = (from: string, cid = COMMITMENT): string =>
  base64urlEncode(
    issue({
      kind: 'succession',
      subjectId: from,
      principalId: OFFLINE,
      notBefore: null,
      expiresAt: null,
      cids: [cid],
      issuers: [from],
    })[0]!,
  );
const chainOf = (from: string, to: string, over: Partial<VerifiedSuccession> = {}) =>
  issue({
    kind: 'succession',
    subjectId: from,
    principalId: to,
    notBefore: null,
    expiresAt: null,
    cids: [COMMITMENT, `zdpu${to.slice(8)}`],
    issuers: [from, OFFLINE],
    ...over,
  });
const delegated = (subjectId: string, issuers = [subjectId]) => ({
  subjectId,
  principalId: APP,
  delegationChain: issue({
    kind: 'record',
    subjectId,
    principalId: APP,
    notBefore: null,
    expiresAt: null,
    families: ['com.example.test/note'],
    verbs: ['read'],
    cids: issuers.map((_, i) => `zdpuRecord${i}`),
    issuers,
  }),
});

let adapter: MemoryAdapter;
let stack: Stack;

const successions = async () =>
  (await stack.query({ filter: { typeId: SUCCESSION, includeDeleted: true } })).records;
const card = (did = ALICE, extra: Record<string, unknown> = {}) =>
  stack.create(ENTITY, {
    did,
    name: 'Alice',
    handle: 'alice',
    successor: commitmentOf(did),
    ...extra,
  });
/** The refusal, having written nothing. */
const refused = async (chain: Uint8Array[], error: new (...args: never[]) => Error) => {
  const before = (await successions()).length;
  await expect(stack.succeed(chain)).rejects.toThrow(error);
  expect(await successions()).toHaveLength(before);
};

beforeEach(async () => {
  adapter = await MemoryAdapter.open({ ownerEntityId: OWNER });
  stack = await Stack.open(adapter, { verifyDelegation });
  await stack.defineType({ id: NOTE, name: 'Note', schema: { text: { kind: 'text' } } });
});

describe('succeed()', () => {
  test('writes one _succession and returns it', async () => {
    await card();
    const record = await stack.succeed(chainOf(ALICE, NEW));
    expect(record.typeId).toBe(SUCCESSION);
    expect(record.content).toEqual({ from: ALICE, to: NEW, commitment: COMMITMENT });
    expect(await successions()).toEqual([record]);
  });

  test('cards the new DID under the old name, leaving the old card as it is', async () => {
    const old = await card();
    await stack.succeed(chainOf(ALICE, NEW));
    expect((await stack.getEntityByDid(NEW))!.content).toEqual({
      did: NEW,
      name: 'Alice',
      handle: 'alice',
    });
    expect(await stack.getEntityByDid(ALICE)).toEqual(old);
    expect(await stack.getSuccession(ALICE)).toEqual({ from: ALICE, to: NEW });
    expect(await stack.getSuccession(NEW)).toBeNull();
  });

  test('a card the new DID already has is kept', async () => {
    await card();
    const own = await stack.create(ENTITY, { did: NEW, name: 'Alice’s new key' });
    await stack.succeed(chainOf(ALICE, NEW));
    expect(await stack.getEntityByDid(NEW)).toEqual(own);
  });

  test('the copy of an unlisted card is unlisted', async () => {
    await stack.setUnlisted((await card()).id, true);
    await stack.succeed(chainOf(ALICE, NEW));
    expect((await stack.getEntityByDid(NEW))!.unlistedAt).toBeDefined();
  });
});

describe('succeed() refuses with StackConflictError', () => {
  test('no card for the old DID', () => refused(chainOf(ALICE, NEW), StackConflictError));

  test('a card recording no commitment', async () => {
    await stack.create(ENTITY, { did: ALICE, name: 'Alice' });
    await refused(chainOf(ALICE, NEW), StackConflictError);
  });

  test('a root that is not the recorded commitment', async () => {
    await card();
    await refused(chainOf(ALICE, NEW, { cids: ['zdpuRival', 'zdpuNew'] }), StackConflictError);
  });

  test('a second succession of one DID, a soft-deleted first one included', async () => {
    await card();
    const chain = chainOf(ALICE, NEW);
    const first = await stack.succeed(chain);
    await refused(chainOf(ALICE, NEWER), StackConflictError);
    // Only a direct adapter write can delete one.
    await adapter.deleteRecord(first.id, {});
    await refused(chainOf(ALICE, NEWER), StackConflictError);
    await refused(chain, StackConflictError);
    expect(await stack.getSuccession(ALICE)).toBeNull();
  });

  test('an identity succeeding itself', async () => {
    await card();
    await refused(chainOf(ALICE, ALICE), StackConflictError);
  });

  test('a new DID that has itself been succeeded', async () => {
    await card(NEW);
    await stack.succeed(chainOf(NEW, NEWER));
    await card(ALICE);
    await refused(chainOf(ALICE, NEW), StackConflictError);
  });

  test('a new DID already committed to a successor of its own', async () => {
    await card(ALICE);
    await card(NEW);
    await refused(chainOf(ALICE, NEW), StackConflictError);
  });
});

test('a DID that has succeeded another can’t adopt a successor', async () => {
  await card();
  await stack.succeed(chainOf(ALICE, NEW));
  const { id } = (await stack.getEntityByDid(NEW))!;
  const successor = commitmentOf(NEW);
  await expect(stack.patchContent(id, { successor })).rejects.toThrow(StackConflictError);
  await stack.delete(id, { purge: true });
  await expect(stack.create(ENTITY, { did: NEW, name: 'Alice', successor })).rejects.toThrow(
    StackConflictError,
  );
});

describe('succeed() refuses with DelegationRefusedError, as a session’s chain is', () => {
  beforeEach(() => card());

  test.each<[string, Partial<VerifiedSuccession>, 'refused' | 'holds']>([
    ['expired', { expiresAt: new Date(Date.now() - 120_000) }, 'refused'],
    ['not valid yet', { notBefore: new Date(Date.now() + 120_000) }, 'refused'],
    ['expired within the skew', { expiresAt: new Date(Date.now() - 20_000) }, 'holds'],
  ])('a chain %s', async (_name, bounds, outcome) => {
    const chain = chainOf(ALICE, NEW, bounds);
    if (outcome === 'refused') return refused(chain, DelegationRefusedError);
    await expect(stack.succeed(chain)).resolves.toBeDefined();
  });

  test.each([COMMITMENT, 'zdpuNew'])('a chain whose link %s is revoked', async (cid) => {
    const chain = chainOf(ALICE, NEW, { cids: [COMMITMENT, 'zdpuNew'] });
    const revocation = await stack.create('_revocation@1', { cid });
    await refused(chain, DelegationRefusedError);
    await stack.delete(revocation.id);
    await expect(stack.succeed(chain)).resolves.toBeDefined();
  });

  test('a record delegation, a chain that does not validate, or no verifier', async () => {
    await refused(delegated(ALICE).delegationChain, DelegationRefusedError);
    await refused([Uint8Array.of(9)], DelegationRefusedError);
    const plain = await Stack.open(adapter);
    await expect(plain.succeed(chainOf(ALICE, NEW))).rejects.toThrow(DelegationRefusedError);
  });

  // The commitment is on the card for any reader to copy.
  test('the commitment alone', () =>
    refused(
      chainOf(ALICE, OFFLINE, { cids: [COMMITMENT], issuers: [ALICE] }),
      DelegationRefusedError,
    ));
});

describe('through asActor()', () => {
  beforeEach(() => card());

  test('the chain’s audience may present it, and is recorded as having', async () => {
    const record = await stack.asActor({ subjectId: NEW }).succeed(chainOf(ALICE, NEW));
    expect(record.content).toEqual({ from: ALICE, to: NEW, commitment: COMMITMENT });
    expect(record.createdBy).toEqual({ subjectId: NEW });
    expect((await stack.getEntityByDid(NEW))!.createdBy).toEqual({ subjectId: NEW });
  });

  test('anyone else is refused, the owner and the old DID included', async () => {
    const chain = chainOf(ALICE, NEW);
    for (const did of [OWNER, ALICE, OFFLINE, null]) {
      await expect(stack.asEntity(did).succeed(chain)).rejects.toThrow(DelegationRefusedError);
    }
    await expect(
      stack.asActor({ subjectId: OWNER, principalId: NEW }).succeed(chain),
    ).rejects.toThrow(DelegationRefusedError);
    expect(await successions()).toEqual([]);
  });

  test('getSuccession() answers whoever may read the old card', async () => {
    await stack.succeed(chainOf(ALICE, NEW));
    const reader = stack.asEntity(APP);
    expect(await reader.getSuccession(ALICE)).toBeNull();
    await stack.grantType('_entity', {
      actions: ['read-any'],
      grantee: { kind: 'entity', entityId: APP },
    });
    expect(await reader.getSuccession(ALICE)).toEqual({ from: ALICE, to: NEW });
  });
});

describe('a succession ends the delegations the old DID issued', () => {
  beforeEach(() => card());

  test('a session in hand is refused at its next operation, wherever the link sits', async () => {
    const issued = stack.asActor(delegated(ALICE));
    const redelegated = stack.asActor(delegated(OWNER, [OWNER, ALICE]));
    const unrelated = stack.asActor(delegated(OWNER));
    for (const view of [issued, redelegated, unrelated]) await view.query({});

    await stack.succeed(chainOf(ALICE, NEW));
    for (const view of [issued, redelegated]) {
      await expect(view.query({})).rejects.toThrow(DelegationRefusedError);
    }
    await expect(unrelated.query({})).resolves.toBeDefined();
    const { delegationChain } = delegated(ALICE);
    await expect(
      stack.verifyDelegationChain!(delegationChain, { principalId: APP }),
    ).rejects.toThrow(DelegationRefusedError);
    // The new identity issues them again.
    await expect(stack.asActor(delegated(NEW)).query({})).resolves.toBeDefined();
  });

  test('a live subscription ends at its next delivery', async () => {
    const onError = vi.fn();
    const handler = vi.fn();
    await stack.asActor(delegated(OWNER, [OWNER, ALICE])).subscribe(handler, { onError });
    await stack.create(NOTE, { text: 'before' });
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1));

    await stack.succeed(chainOf(ALICE, NEW));
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(onError.mock.calls[0]![0]).toBeInstanceOf(DelegationRefusedError);
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

describe('_succession is written by succeed() alone', () => {
  test('grantType() refuses it', async () => {
    await expect(
      stack.grantType('_succession', {
        actions: ['create', 'read-any'],
        grantee: { kind: 'entity', entityId: APP },
      }),
    ).rejects.toThrow(StackValidationError);
  });

  test('every other write verb refuses it, for the owner too', async () => {
    await card();
    const record = await stack.succeed(chainOf(ALICE, NEW));
    const { id, content } = record;
    const note = (await stack.create(NOTE, { text: 'x' })).id;
    const tag = { kind: 'tag', label: 't' } as const;
    const read = {
      kind: 'permission',
      label: 'read',
      grantee: { kind: 'entity', entityId: APP },
    } as const;

    const writes = (s: Stack | ReturnType<Stack['asEntity']>) => ({
      create: () => s.create(SUCCESSION, { from: NEW, to: NEWER, commitment: 'x' }),
      patchContent: () => s.patchContent(id, { to: NEWER }),
      setParent: () => s.setParent(id, note),
      setUnlisted: () => s.setUnlisted(id, true),
      editAssociations: () => s.editAssociations(id, [{ op: 'add', association: tag }]),
      setAssociations: () => s.setAssociations(id, [tag]),
      editAccess: () => s.editAccess(id, [{ op: 'add', association: read }]),
      setAccess: () => s.setAccess(id, [read]),
      delete: () => s.delete(id),
      purge: () => s.delete(id, { purge: true }),
      undelete: () => s.undelete(id),
      restoreVersion: () => s.restoreVersion(id, 1),
      'commitMigration out': () => s.commitMigration(id, NOTE, { text: 'x' }),
      'commitMigration in': () => s.commitMigration(note, SUCCESSION, content),
    });
    for (const s of [stack, stack.asEntity(OWNER)]) {
      for (const [verb, write] of Object.entries(writes(s))) {
        await expect(write(), verb).rejects.toThrow(StackConflictError);
      }
    }
    // Its own author holds no more over it than anyone else.
    for (const [verb, write] of Object.entries(writes(stack.asEntity(NEW)))) {
      await expect(write(), verb).rejects.toThrow();
    }
    await expect(
      stack.asEntity(NEW).create(SUCCESSION, { from: NEW, to: NEWER, commitment: 'x' }),
    ).rejects.toThrow(StackPermissionError);
    expect(await successions()).toEqual([record]);
  });
});

describe('succeed() is safe to retry', () => {
  beforeEach(() => card());

  test('the same chain again returns the same record', async () => {
    const chain = chainOf(ALICE, NEW);
    const record = await stack.succeed(chain);
    expect(await stack.succeed(chain)).toEqual(record);
    expect(await successions()).toEqual([record]);
  });

  test('a retry finishes the step a failure left, with the chain since expired', async () => {
    const createRecord = adapter.createRecord.bind(adapter);
    const spy = vi.spyOn(adapter, 'createRecord').mockImplementation(async (record, opts) => {
      if (record.typeId === ENTITY) throw new Error('disk full');
      return createRecord(record, opts);
    });
    await expect(stack.succeed(chainOf(ALICE, NEW))).rejects.toThrow('disk full');
    spy.mockRestore();
    expect(await stack.getEntityByDid(NEW)).toBeNull();

    await stack.succeed(chainOf(ALICE, NEW, { expiresAt: new Date(0) }));
    expect((await stack.getEntityByDid(NEW))!.content.name).toBe('Alice');
    expect(await successions()).toHaveLength(1);
  });
});
