import { beforeEach, describe, expect, test } from 'vitest';
import { Stack } from '../src/stack/stack.js';
import { StackConflictError, StackPermissionError } from '../src/errors.js';
import { MemoryAdapter } from '../src/testing.js';
import { base64urlEncode } from '../src/wire/index.js';
import type { DelegationVerifier, VerifiedDelegation } from '../src/types/index.js';

// `_entity.successor` records an identity's successor commitment.
// See docs/spec/identity.md § Recording it on a card.

const OWNER = 'did:key:z6MkOwner';
const ALICE = 'did:key:z6MkAlice';
const MALLORY = 'did:key:z6MkMallory';
const APP = 'did:key:z6MkApp';
const ENTITY = '_entity@1';

/**
 * Core verifies no signatures, so a registry stands in for the verifier:
 * each envelope is opaque bytes answering with the chain it stands for.
 * packages/ucan/tests/succession.test.ts pairs the card with the real one.
 */
const registry = new Map<string, VerifiedDelegation>();
let verifications = 0;
const verifyDelegation: DelegationVerifier = async (chain) => {
  verifications++;
  const verified = registry.get(chain.map((link) => link.join('.')).join('|'));
  if (!verified) throw new Error('not a chain this test issued');
  return verified;
};
const encode = (verified: VerifiedDelegation): string => {
  const envelope = Uint8Array.of(registry.size >> 8, registry.size & 0xff, 255);
  registry.set(envelope.join('.'), verified);
  return base64urlEncode(envelope);
};

const commitmentOf = (subjectId: string, cids = ['zdpuCommitment']): string =>
  encode({
    kind: 'succession',
    subjectId,
    principalId: 'did:key:z6MkOffline',
    notBefore: null,
    expiresAt: null,
    cids,
    issuers: [subjectId],
  });
const recordDelegationOf = (subjectId: string): string =>
  encode({
    kind: 'record',
    subjectId,
    principalId: APP,
    notBefore: null,
    expiresAt: null,
    families: ['com.example.test/note'],
    verbs: ['read'],
    cids: ['zdpuRecord'],
    issuers: [subjectId],
  });

let adapter: MemoryAdapter;
let stack: Stack;

const card = (content: Record<string, unknown> = {}) =>
  stack.create(ENTITY, { did: ALICE, name: 'Alice', ...content });
const successorOf = async (id: string) => (await stack.get(id))!.content.successor;
const grantEntity = (entityId: string) =>
  stack.grantType('_entity', {
    actions: ['create', 'read-any', 'update-any'],
    grantee: { kind: 'entity', entityId },
  });

beforeEach(async () => {
  verifications = 0;
  adapter = await MemoryAdapter.open({ ownerEntityId: OWNER });
  stack = await Stack.open(adapter, { verifyDelegation });
});

describe('what a successor may be', () => {
  test('the commitment of the DID the card names is stored', async () => {
    const successor = commitmentOf(ALICE);
    const { id } = await card({ successor });
    expect(await successorOf(id)).toBe(successor);
  });

  test.each<[string, string, () => string]>([
    ['another identity’s commitment', ALICE, () => commitmentOf(MALLORY)],
    ['a record delegation', ALICE, () => recordDelegationOf(ALICE)],
    ['a chain longer than one link', ALICE, () => commitmentOf(ALICE, ['zdpuA', 'zdpuB'])],
    ['a chain the verifier refuses', ALICE, () => base64urlEncode(Uint8Array.of(1, 2))],
    ['a value that is not base64url', ALICE, () => 'not base64url!'],
    [
      'a did that is not a did:key',
      'did:web:alice.example',
      () => commitmentOf('did:web:alice.example'),
    ],
    ['a card naming no did yet', '', () => commitmentOf(ALICE)],
  ])('refuses %s, on create and on adoption', async (_name, did, successor) => {
    const value = successor();
    await expect(card({ did, successor: value })).rejects.toThrow(StackConflictError);

    const { id } = await card({ did });
    await expect(stack.patchContent(id, { successor: value })).rejects.toThrow(StackConflictError);
    expect(await successorOf(id)).toBeUndefined();
  });

  test('a stack opened without verifyDelegation refuses to set one', async () => {
    const plain = await Stack.open(adapter);
    const successor = commitmentOf(ALICE);
    await expect(plain.create(ENTITY, { did: ALICE, name: 'Alice', successor })).rejects.toThrow(
      StackConflictError,
    );

    const { id } = await plain.create(ENTITY, { did: ALICE, name: 'Alice' });
    await expect(plain.patchContent(id, { successor })).rejects.toThrow(StackConflictError);
  });
});

describe('a successor is immutable once set', () => {
  test('a card without one adopts one once', async () => {
    const { id } = await card();
    const successor = commitmentOf(ALICE);
    await stack.patchContent(id, { successor });

    for (const next of [commitmentOf(ALICE), '', null]) {
      await expect(stack.patchContent(id, { successor: next })).rejects.toThrow(StackConflictError);
    }
    expect(await successorOf(id)).toBe(successor);
  });

  test('a write carrying it unchanged succeeds, with or without a verifier', async () => {
    const successor = commitmentOf(ALICE);
    const { id } = await card({ successor });
    verifications = 0;
    await stack.patchContent(id, { name: 'Alice S.', successor });
    expect(verifications).toBe(0);

    const plain = await Stack.open(adapter);
    const updated = await plain.patchContent(id, { name: 'Alice Smith', successor });
    expect(updated.content).toEqual({ did: ALICE, name: 'Alice Smith', successor });
  });

  test('a restore of a snapshot without one is refused, keeping the current value', async () => {
    const { id } = await card();
    const successor = commitmentOf(ALICE);
    await stack.patchContent(id, { successor });

    await expect(stack.restoreVersion(id, 1)).rejects.toThrow(StackConflictError);
    expect(await successorOf(id)).toBe(successor);
  });

  test('a restore of a snapshot carrying the same one succeeds', async () => {
    const successor = commitmentOf(ALICE);
    const { id } = await card({ successor });
    await stack.patchContent(id, { name: 'Alice Smith' });

    const restored = await stack.restoreVersion(id, 1);
    expect(restored.content).toEqual({ did: ALICE, name: 'Alice', successor });
  });

  test('a migration neither drops it nor asks for it again', async () => {
    const successor = commitmentOf(ALICE);
    const { id } = await card({ successor });
    await stack.defineType({
      id: '_entity@2',
      name: 'Entity',
      schema: (await stack.getType(ENTITY))!.schema,
      migratesFrom: ENTITY,
    });
    await expect(
      stack.commitMigration(id, '_entity@2', { did: ALICE, name: 'Alice' }),
    ).rejects.toThrow(StackConflictError);

    verifications = 0;
    await stack.commitMigration(id, '_entity@2', { did: ALICE, name: 'Alice', successor });
    expect(verifications).toBe(0);
    expect(await successorOf(id)).toBe(successor);
  });
});

describe('who may set it', () => {
  test('a grantee who is neither the owner nor the card’s DID writes everything else', async () => {
    const { id } = await card();
    await grantEntity(MALLORY);
    const scoped = stack.asEntity(MALLORY);
    const successor = commitmentOf(ALICE);

    await expect(scoped.patchContent(id, { successor })).rejects.toThrow(StackPermissionError);
    await expect(
      scoped.create(ENTITY, { did: APP, name: 'App', successor: commitmentOf(APP) }),
    ).rejects.toThrow(StackPermissionError);
    await expect(scoped.patchContent(id, { name: 'Alice S.' })).resolves.toBeDefined();

    await stack.patchContent(id, { successor });
    await expect(
      scoped.patchContent(id, { did: ALICE, name: 'Alice Smith', successor }),
    ).resolves.toMatchObject({ content: { name: 'Alice Smith', successor } });
    await expect(scoped.patchContent(id, { successor: null })).rejects.toThrow(
      StackPermissionError,
    );
  });

  test('a requester cannot name itself in the write that sets another card’s', async () => {
    const { id } = await card();
    await grantEntity(MALLORY);
    await expect(
      stack.asEntity(MALLORY).patchContent(id, { did: MALLORY, successor: commitmentOf(MALLORY) }),
    ).rejects.toThrow(StackConflictError);
  });

  test('the owner acting alone sets it', async () => {
    const { id } = await card();
    const successor = commitmentOf(ALICE);
    await stack.asEntity(OWNER).patchContent(id, { successor });
    expect(await successorOf(id)).toBe(successor);
  });

  test('the DID the card names sets it, given write on the card', async () => {
    const { id } = await card();
    const successor = commitmentOf(ALICE);
    await expect(stack.asEntity(ALICE).patchContent(id, { successor })).rejects.toThrow();
    expect(await successorOf(id)).toBeUndefined();

    await grantEntity(ALICE);
    await stack.asEntity(ALICE).patchContent(id, { successor });
    expect(await successorOf(id)).toBe(successor);
  });

  test.each([
    ['an app acting for the DID', { principalId: APP, subjectId: ALICE }],
    ['an app acting for the owner', { principalId: APP, subjectId: OWNER }],
    ['the owner’s key acting for the DID', { principalId: OWNER, subjectId: ALICE }],
    ['the DID acting for the owner', { principalId: ALICE, subjectId: OWNER }],
  ])('%s is refused', async (_name, session) => {
    const { id } = await card();
    await grantEntity(APP);
    await grantEntity(ALICE);
    const scoped = stack.asActor(session);
    await expect(scoped.patchContent(id, { successor: commitmentOf(ALICE) })).rejects.toThrow(
      StackPermissionError,
    );
    await expect(scoped.patchContent(id, { name: 'Alice Smith' })).resolves.toBeDefined();
  });
});

describe('ownerProfile.successor', () => {
  test('the owner card is created carrying it', async () => {
    const successor = commitmentOf(OWNER);
    const opened = await Stack.open(await MemoryAdapter.open({ ownerEntityId: OWNER }), {
      verifyDelegation,
      ownerProfile: { name: 'Jane', successor },
    });
    expect((await opened.getOwnerEntity())!.content).toEqual({
      did: OWNER,
      name: 'Jane',
      successor,
    });
  });

  test('an owner card that already exists is left as it is', async () => {
    await stack.create(ENTITY, { did: OWNER, name: 'Jane' });
    const reopened = await Stack.open(adapter, {
      verifyDelegation,
      ownerProfile: { name: 'Jane', successor: commitmentOf(OWNER) },
    });
    expect((await reopened.getOwnerEntity())!.content).toEqual({ did: OWNER, name: 'Jane' });
  });
});
