import { describe, test, expect, beforeEach } from 'vitest';
import { Stack } from '../src/stack/stack.js';
import {
  DelegationRefusedError,
  StackPermissionError,
  StackValidationError,
} from '../src/errors.js';
import { MemoryAdapter } from '../src/testing.js';
import type {
  DataAssociation,
  DelegationVerifier,
  RecordVerb,
  VerifiedDelegation,
  VerifiedRecordDelegation,
} from '../src/types/index.js';

const OWNER = 'did:key:z6MkOwner';
const MEMBER = 'did:key:z6MkMember';
const APP = 'did:key:z6MkApp';
const NOTE = 'com.example.test/note@1';
const COMMENT = 'com.example.test/comment@1';
const fam = (typeId: string): string => typeId.split('@')[0]!;

/**
 * Core verifies no signatures, so these tests stand a registry in for the
 * verifier: each delegation gets an opaque one-link chain, and verifying
 * that chain answers with the delegation it stands for.
 */
const registry = new Map<string, VerifiedDelegation>();
const keyOf = (chain: readonly Uint8Array[]) => chain.map((link) => link.join('.')).join('|');
const fakeVerifier: DelegationVerifier = async (chain) => {
  const delegation = registry.get(keyOf(chain));
  if (!delegation) throw new Error('not a chain this test issued');
  return delegation;
};
const chainFor = (delegation: VerifiedDelegation): Uint8Array[] => {
  const chain = [Uint8Array.of(registry.size >> 8, registry.size & 0xff, 1)];
  registry.set(keyOf(chain), delegation);
  return chain;
};

/** A delegation allowing the listed verbs on the listed families. */
const delegation = (
  subjectId: string,
  allowed: [RecordVerb, string][],
  principalId = APP,
  cids = [`zdpu${subjectId.replace(/[^1-9A-HJ-NP-Za-km-z]/g, '')}`],
): VerifiedRecordDelegation => ({
  kind: 'record',
  subjectId,
  principalId,
  notBefore: null,
  expiresAt: null,
  families: [...new Set(allowed.map(([, baseId]) => baseId))],
  verbs: [...new Set(allowed.map(([verb]) => verb))],
  cids,
  issuers: [subjectId],
});

/** Whether `s` refuses a chain whose one link is `cid`, as revoked. */
const refuses = async (s: Stack, cid: string): Promise<boolean> => {
  const chain = chainFor(delegation(MEMBER, [['read', fam(NOTE)]], APP, [cid]));
  return s.verifyDelegationChain!(chain, { principalId: APP }).then(
    () => false,
    (err: unknown) => {
      if (err instanceof DelegationRefusedError) return true;
      throw err;
    },
  );
};

const VERBS: RecordVerb[] = ['create', 'read', 'update', 'delete'];
/** Every verb on each family named, system families included. */
const everything = (subjectId: string, families: string[] = []): VerifiedRecordDelegation =>
  delegation(
    subjectId,
    [fam(NOTE), fam(COMMENT), '_grant', '_config', '_revocation', ...families].flatMap((b) =>
      VERBS.map((verb): [RecordVerb, string] => [verb, b]),
    ),
  );

let stack: Stack;

beforeEach(async () => {
  stack = await Stack.open(await MemoryAdapter.open({ ownerEntityId: OWNER }), {
    verifyDelegation: fakeVerifier,
  });
  await stack.defineType({ id: NOTE, name: 'Note', schema: { text: { kind: 'text' } } });
  await stack.defineType({ id: COMMENT, name: 'Comment', schema: { text: { kind: 'text' } } });
  await stack.grantType(fam(COMMENT), {
    actions: ['create', 'read-any'],
    grantee: { kind: 'entity', entityId: MEMBER },
  });
});

// The subject's signed scope stands where a grant naming the principal
// would: an app the owner never named reaches what its subject delegated,
// and never more than the subject itself reaches.
describe('Signed delegations — the principal side', () => {
  test('a delegation admits a principal no grant names', async () => {
    const view = stack.asActor({
      subjectId: MEMBER,
      principalId: APP,
      delegationChain: chainFor(delegation(MEMBER, [['create', fam(COMMENT)]])),
    });
    const record = await view.create(COMMENT, { text: 'hi' });
    expect(record.createdBy).toEqual({ subjectId: MEMBER, principalId: APP });
  });

  test('the view keeps its own copy of the chain it was handed', async () => {
    const chain = chainFor(delegation(MEMBER, [['read', fam(COMMENT)]]));
    const view = stack.asActor({ subjectId: MEMBER, principalId: APP, delegationChain: chain });
    chain[0] = chainFor(everything(MEMBER))[0]!;
    await expect(view.create(COMMENT, { text: 'hi' })).rejects.toThrow(StackPermissionError);
  });

  test('without the delegation the same principal is refused', async () => {
    const view = stack.asActor({ subjectId: MEMBER, principalId: APP });
    await expect(view.create(COMMENT, { text: 'hi' })).rejects.toThrow(StackPermissionError);
  });

  test('it admits only the verbs and families it allows', async () => {
    await stack.create(COMMENT, { text: 'seen' });
    const view = stack.asActor({
      subjectId: MEMBER,
      principalId: APP,
      delegationChain: chainFor(delegation(MEMBER, [['read', fam(COMMENT)]])),
    });
    expect((await view.query({ filter: { typeId: COMMENT } })).records).toHaveLength(1);
    await expect(view.create(COMMENT, { text: 'hi' })).rejects.toThrow(StackPermissionError);
  });

  test('it never reaches past what the subject itself reaches', async () => {
    await stack.create(NOTE, { text: 'private' });
    const view = stack.asActor({
      subjectId: MEMBER,
      principalId: APP,
      delegationChain: chainFor(everything(MEMBER)),
    });
    expect((await view.query({ filter: { typeId: NOTE } })).records).toHaveLength(0);
    await expect(view.create(NOTE, { text: 'hi' })).rejects.toThrow(StackPermissionError);
  });

  test('it adds to the grants naming the principal rather than replacing them', async () => {
    await stack.create(NOTE, { text: 'owner note' });
    await stack.create(COMMENT, { text: 'owner comment' });
    await stack.grantType(fam(NOTE), {
      actions: ['read-any'],
      grantee: { kind: 'entity', entityId: APP },
    });
    const view = stack.asActor({
      subjectId: OWNER,
      principalId: APP,
      delegationChain: chainFor(delegation(OWNER, [['read', fam(COMMENT)]])),
    });
    expect((await view.query({ filter: { typeId: NOTE } })).records).toHaveLength(1);
    expect((await view.query({ filter: { typeId: COMMENT } })).records).toHaveLength(1);
  });

  // A delegation's families are read by the same rule a stored grant's are.
  // What a chain conveys is read by the grant rules, and a chain that
  // conveys nothing by them is refused, as such a grant is at the write.
  test('a chain conveying nothing as a grant would is refused', async () => {
    const nothing = [
      delegation(OWNER, [['read', COMMENT]]), // a versioned family names none
      delegation(OWNER, [['read', '_grant']]), // ungrantable
      delegation(OWNER, [['update', fam(COMMENT)]]), // write without read
      delegation(OWNER, []), // no family at all
    ];
    for (const verified of nothing) {
      const chain = chainFor(verified);
      await expect(stack.verifyDelegationChain!(chain, { principalId: APP })).rejects.toThrow(
        DelegationRefusedError,
      );
      const view = stack.asActor({ subjectId: OWNER, principalId: APP, delegationChain: chain });
      await expect(view.query({})).rejects.toThrow(DelegationRefusedError);
    }
  });

  test('it never reaches an ungrantable family, even from the owner', async () => {
    await stack.grantType(fam(NOTE), {
      actions: ['read-any'],
      grantee: { kind: 'entity', entityId: MEMBER },
    });
    const view = stack.asActor({
      subjectId: OWNER,
      principalId: APP,
      delegationChain: chainFor(everything(OWNER)),
    });
    expect((await view.query({ filter: { typeId: '_grant@1' } })).records).toHaveLength(0);
    expect((await view.query({ filter: { typeId: '_config@1' } })).records).toHaveLength(0);
  });

  // A delegation conveys what a grant naming the principal would, and a
  // grant's update or delete counts only beside read.
  test('update or delete counts only where read is delegated too', async () => {
    const note = await stack.create(COMMENT, { text: 'mine' });
    const updateOnly = stack.asActor({
      subjectId: OWNER,
      principalId: APP,
      delegationChain: chainFor(delegation(OWNER, [['update', fam(COMMENT)]])),
    });
    await expect(updateOnly.patchContent(note.id, { text: 'changed' })).rejects.toThrow(
      DelegationRefusedError,
    );
    const withRead = stack.asActor({
      subjectId: OWNER,
      principalId: APP,
      delegationChain: chainFor(
        delegation(OWNER, [
          ['update', fam(COMMENT)],
          ['read', fam(COMMENT)],
        ]),
      ),
    });
    await expect(withRead.patchContent(note.id, { text: 'changed' })).resolves.toBeDefined();
  });

  // Withdrawing authority is authority: an app must not lift a revocation,
  // its own or a sibling's, however wide its delegation.
  test('it never reaches _revocation, which governs delegations themselves', async () => {
    const revocation = await stack.create('_revocation@1', { cid: 'zdpuSister' });
    const view = stack.asActor({
      subjectId: OWNER,
      principalId: APP,
      delegationChain: chainFor(everything(OWNER)),
    });
    expect((await view.query({ filter: { typeId: '_revocation@1' } })).records).toHaveLength(0);
    await expect(view.delete(revocation.id)).rejects.toThrow();
    await expect(view.create('_revocation@1', { cid: 'zdpuAnother' })).rejects.toThrow(
      StackPermissionError,
    );
  });

  test('it carries none of the verbs delegation never carries', async () => {
    const view = stack.asActor({
      subjectId: OWNER,
      principalId: APP,
      delegationChain: chainFor(everything(OWNER)),
    });
    await expect(
      view.defineType({ id: 'com.example.test/other@1', name: 'Other', schema: {} }),
    ).rejects.toThrow(StackPermissionError);
    await expect(
      view.create(
        COMMENT,
        { text: 'shared' },
        { permissions: [{ kind: 'anyone', label: 'read' }] },
      ),
    ).rejects.toThrow(StackPermissionError);
  });
});

// A delegation names its families, so a held snapshot needs no list of the
// stack's Types: one defined after the subscription began is reached as named.
test('a delegated subscription reaches a named family defined after it began', async () => {
  const seen: string[] = [];
  await stack
    .asActor({
      subjectId: OWNER,
      principalId: APP,
      delegationChain: chainFor(everything(OWNER, ['com.example.test/later'])),
    })
    .subscribe((change) => void seen.push(change.typeId));
  await stack.create(COMMENT, { text: 'before' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const LATER = 'com.example.test/later@1';
  await stack.defineType({ id: LATER, name: 'Later', schema: { text: { kind: 'text' } } });
  await stack.create(LATER, { text: 'new family' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(seen).toEqual([COMMENT, LATER]);
});

describe('Signed delegations — the session carries the chain', () => {
  // A view is had at once; the chain is validated when an operation reaches
  // Records, and every operation does so again.
  test('a chain from another subject, or to another principal, refuses every operation', async () => {
    for (const verified of [
      delegation(OWNER, [['read', fam(COMMENT)]]),
      delegation(MEMBER, [['read', fam(COMMENT)]], 'did:key:z6MkOther'),
    ]) {
      const view = stack.asActor({
        subjectId: MEMBER,
        principalId: APP,
        delegationChain: chainFor(verified),
      });
      await expect(view.query({ filter: { typeId: COMMENT } })).rejects.toThrow(
        DelegationRefusedError,
      );
    }
  });

  test('a chain that does not validate refuses every operation', async () => {
    const view = stack.asActor({
      subjectId: MEMBER,
      principalId: APP,
      delegationChain: [Uint8Array.of(0xff)],
    });
    await expect(view.create(COMMENT, { text: 'hi' })).rejects.toThrow(DelegationRefusedError);
  });

  // A stack that can't read a chain has no verifyDelegationChain() to
  // offer, and refuses a delegated session the way it refuses any chain.
  test('a stack opened without a verifier refuses every delegated operation', async () => {
    const plain = await Stack.open(await MemoryAdapter.open({ ownerEntityId: OWNER }));
    expect(plain.verifyDelegationChain).toBeUndefined();
    const view = plain.asActor({
      subjectId: MEMBER,
      principalId: APP,
      delegationChain: chainFor(delegation(MEMBER, [])),
    });
    await expect(view.query({})).rejects.toThrow(DelegationRefusedError);
  });

  test('an undelegated actor presenting a chain is refused', async () => {
    const view = stack.asActor({
      subjectId: MEMBER,
      principalId: MEMBER,
      delegationChain: chainFor(delegation(MEMBER, [], MEMBER)),
    });
    await expect(view.query({})).rejects.toThrow(DelegationRefusedError);
  });

  test('verifyDelegationChain() refuses a key delegating to itself', async () => {
    await expect(
      stack.verifyDelegationChain!(chainFor(delegation(APP, [])), { principalId: APP }),
    ).rejects.toThrow(DelegationRefusedError);
  });

  test('verifyDelegationChain() refuses a chain from a subject other than the one expected', async () => {
    const chain = chainFor(delegation(MEMBER, [['read', fam(NOTE)]]));
    await expect(
      stack.verifyDelegationChain!(chain, { principalId: APP, subjectId: MEMBER }),
    ).resolves.toBeDefined();
    await expect(
      stack.verifyDelegationChain!(chain, { principalId: APP, subjectId: OWNER }),
    ).rejects.toThrow(DelegationRefusedError);
  });

  // The verifier reads what a chain is; whether it holds now is core's, so
  // every verifier is held to the stack's own clock and revocations.
  test('a revoked link, or a chain outside its time bounds, is refused here', async () => {
    const now = Date.now();
    const at = (ms: number) => new Date(now + ms);
    const holds = (bounds: Partial<VerifiedRecordDelegation>) =>
      stack.verifyDelegationChain!(
        chainFor({ ...delegation(MEMBER, [['read', fam(NOTE)]]), ...bounds }),
        { principalId: APP },
      ).then(
        () => true,
        () => false,
      );
    // Sixty seconds of skew on each bound.
    expect(await holds({ expiresAt: at(-30_000) })).toBe(true);
    expect(await holds({ expiresAt: at(-90_000) })).toBe(false);
    expect(await holds({ notBefore: at(30_000) })).toBe(true);
    expect(await holds({ notBefore: at(90_000) })).toBe(false);
    expect(await refuses(stack, 'zdpuRevoked')).toBe(false);
    await stack.create('_revocation@1', { cid: 'zdpuRevoked' });
    expect(await refuses(stack, 'zdpuRevoked')).toBe(true);
  });

  // Within the skew after expiry the delegation still holds, and the
  // snapshot agrees: one operation reads the chain once.
  test('a delegation inside its skew is read once per operation', async () => {
    let reads = 0;
    const counting = await Stack.open(await MemoryAdapter.open({ ownerEntityId: OWNER }), {
      verifyDelegation: async (chain) => (reads++, fakeVerifier(chain)),
    });
    await counting.defineType({ id: NOTE, name: 'Note', schema: { text: { kind: 'text' } } });
    await counting.create(NOTE, { text: 'a' });
    await counting.create(NOTE, { text: 'b' });
    const view = counting.asActor({
      subjectId: OWNER,
      principalId: APP,
      delegationChain: chainFor({
        ...delegation(OWNER, [['read', fam(NOTE)]]),
        expiresAt: new Date(Date.now() - 30_000),
      }),
    });
    expect((await view.query({ filter: { typeId: NOTE } })).records).toHaveLength(2);
    expect(reads).toBe(1);
  });

  test('a refused delegation ends a subscription at its next delivery', async () => {
    const seen: string[] = [];
    const errors: unknown[] = [];
    const verified = everything(OWNER);
    await stack
      .asActor({ subjectId: OWNER, principalId: APP, delegationChain: chainFor(verified) })
      .subscribe((change) => void seen.push(change.typeId), {
        onError: (err) => void errors.push(err),
      });
    await stack.create(COMMENT, { text: 'before' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await stack.create('_revocation@1', { cid: verified.cids[0]! });
    await stack.create(COMMENT, { text: 'after' });
    await stack.create(COMMENT, { text: 'later' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toEqual([COMMENT]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(DelegationRefusedError);
  });
});

// A succession chain says who follows an identity, not what anyone may do,
// so it is no session's authority, even from the owner to the principal.
test('a succession chain is refused every record verb', async () => {
  const note = (await stack.create(NOTE, { text: 'x' })).id;
  const chain = chainFor({
    kind: 'succession',
    subjectId: OWNER,
    principalId: APP,
    notBefore: null,
    expiresAt: null,
    cids: ['zdpuCommitment', 'zdpuSuccession'],
    issuers: [OWNER, 'did:key:z6MkOffline'],
  });
  const view = stack.asActor({ subjectId: OWNER, principalId: APP, delegationChain: chain });
  const calls: Record<RecordVerb, () => Promise<unknown>> = {
    create: () => view.create(NOTE, { text: 'y' }),
    read: () => view.get(note),
    update: () => view.patchContent(note, { text: 'z' }),
    delete: () => view.delete(note),
  };
  for (const [verb, call] of Object.entries(calls)) {
    await expect(call(), verb).rejects.toThrow(DelegationRefusedError);
  }
  await expect(view.query({})).rejects.toThrow(DelegationRefusedError);
  await expect(stack.verifyDelegationChain!(chain, { principalId: APP })).rejects.toThrow(
    DelegationRefusedError,
  );
});

// One gate: a refused delegation earns the same 401 from every verb,
// before any standing is asked, rather than a 403 from verbs that ask
// standing first or an answer from verbs that ask nothing.
test('every scoped verb refuses a delegation that no longer holds', async () => {
  const verified = everything(OWNER);
  await stack.create('_revocation@1', { cid: verified.cids[0]! });
  const view = stack.asActor({
    subjectId: OWNER,
    principalId: APP,
    delegationChain: chainFor(verified),
  });
  const note = (await stack.create(NOTE, { text: 'x' })).id;
  const calls: [string, () => Promise<unknown>][] = [
    ['create', () => view.create(NOTE, { text: 'y' })],
    ['get', () => view.get(note)],
    ['getEntityByDid', () => view.getEntityByDid(OWNER)],
    ['getOwnerEntity', () => view.getOwnerEntity()],
    ['getStackRoster', () => view.getStackRoster()],
    ['succeed', () => view.succeed([])],
    ['getSuccession', () => view.getSuccession(OWNER)],
    ['query', () => view.query({})],
    ['patchContent', () => view.patchContent(note, { text: 'z' })],
    ['setParent', () => view.setParent(note, null)],
    ['setUnlisted', () => view.setUnlisted(note, true)],
    ['editAssociations', () => view.editAssociations(note, [])],
    ['setAssociations', () => view.setAssociations(note, [])],
    ['editAccess', () => view.editAccess(note, [])],
    ['setAccess', () => view.setAccess(note, [])],
    ['delete', () => view.delete(note)],
    ['undelete', () => view.undelete(note)],
    ['getVersions', () => view.getVersions(note)],
    ['getJournal', () => view.getJournal(note)],
    ['getGovernanceLog', () => view.getGovernanceLog()],
    ['getVersion', () => view.getVersion(note, 1)],
    ['restoreVersion', () => view.restoreVersion(note, 1)],
    ['commitMigration', () => view.commitMigration(note, NOTE, { text: 'z' })],
    ['putAttachment', () => view.putAttachment(Uint8Array.of(1), { mimeType: 'text/plain' })],
    ['getAttachment', () => view.getAttachment('0'.repeat(64))],
    ['deleteAttachment', () => view.deleteAttachment('0'.repeat(64))],
    ['collectAttachmentGarbage', () => view.collectAttachmentGarbage()],
    ['defineType', () => view.defineType({ id: 'com.example.test/x@1', name: 'X', schema: {} })],
    ['getType', () => view.getType(NOTE)],
    ['listTypes', () => view.listTypes()],
    ['typeIsCompatible', () => view.typeIsCompatible(NOTE, {})],
    [
      'answerInstall',
      () => view.answerInstall({ appId: 'com.example.test', name: 'T', types: [], requests: [] }),
    ],
    ['subscribe', () => view.subscribe(() => {})],
  ];
  if (view.listBlobs) calls.push(['listBlobs', () => view.listBlobs!()]);
  if (view.head) calls.push(['head', () => view.head!()]);
  for (const [name, call] of calls) {
    await expect(call(), name).rejects.toThrow(DelegationRefusedError);
  }
});

// Revoking is the owner's, so a withdrawal is never done unseen: the owner
// writes a `_revocation` naming a delegation, as they write a grant.
describe('_revocation — the owner refusing a delegation', () => {
  const REVOCATION = '_revocation@1';
  const ROOT = 'zdpuRoot';
  const LEAF = 'zdpuLeaf';

  test('a revocation refuses every chain with a link it names', async () => {
    const chain = chainFor(delegation(MEMBER, [['read', fam(NOTE)]], APP, [ROOT, LEAF]));
    const { cids } = await stack.verifyDelegationChain!(chain, { principalId: APP });
    expect(cids).toEqual([ROOT, LEAF]);
    await stack.create(REVOCATION, { cid: ROOT });
    await expect(stack.verifyDelegationChain!(chain, { principalId: APP })).rejects.toThrow(
      DelegationRefusedError,
    );
    expect(await refuses(stack, LEAF)).toBe(false);
  });

  test('no one but the owner acting alone writes or lifts one', async () => {
    const record = await stack.create(REVOCATION, { cid: LEAF });
    for (const view of [
      stack.asEntity(MEMBER),
      stack.asActor({ subjectId: OWNER, principalId: APP }),
    ]) {
      await expect(view.create(REVOCATION, { cid: ROOT })).rejects.toThrow(StackPermissionError);
      await expect(view.delete(record.id)).rejects.toThrow();
    }
    await expect(
      stack.grantType('_revocation', {
        actions: ['create', 'read-any'],
        grantee: { kind: 'entity', entityId: MEMBER },
      }),
    ).rejects.toThrow(StackValidationError);
    await stack.asEntity(OWNER).delete(record.id);
    expect(await refuses(stack, LEAF)).toBe(false);
    await stack.undelete(record.id);
    expect(await refuses(stack, LEAF)).toBe(true);
  });

  test('an unlisted revocation still refuses', async () => {
    const record = await stack.create(REVOCATION, { cid: LEAF });
    await stack.setUnlisted(record.id, true);
    expect(await refuses(stack, LEAF)).toBe(true);
  });

  // Owner-written like a grant, and editable by the owner as a grant is.
  test('its cid is required, and the owner may move it', async () => {
    await expect(stack.create(REVOCATION, {})).rejects.toThrow(StackValidationError);
    const record = await stack.create(REVOCATION, { cid: LEAF });
    await stack.patchContent(record.id, { cid: ROOT });
    expect(await refuses(stack, LEAF)).toBe(false);
    expect(await refuses(stack, ROOT)).toBe(true);
  });
});

// See docs/spec/access-control.md § Acting as the owner.
describe('the stack’s own roster bounds a delegation acting as the owner', () => {
  const KEEPER = 'did:key:z6MkKeeper';
  const rostered = (label: 'admin' | 'member', entityId = APP): DataAssociation => ({
    kind: 'relationship',
    label,
    target: { kind: 'entity', entityId },
  });
  /** A `_group` that keeps an admin of its own, whoever else is on it. */
  const makeGroup = async (...associations: DataAssociation[]): Promise<string> =>
    (
      await stack.create(
        '_group@1',
        { name: 'Group' },
        { associations: [rostered('admin', KEEPER), ...associations] },
      )
    ).id;
  const designate = (rosterId: string | null) => stack.patchContent('_config', { rosterId });
  const removeApp = (groupId: string) =>
    stack
      .asEntity(KEEPER)
      .editAssociations(groupId, [{ op: 'remove', association: rostered('admin') }]);

  /** One session for the whole test, asked both ways: a verb of the view, and the chain itself. */
  const session = (verified = everything(OWNER)) => {
    const { subjectId, principalId } = verified;
    const chain = chainFor(verified);
    const view = stack.asActor({ subjectId, principalId, delegationChain: chain });
    const asks = [() => view.query({}), () => stack.verifyDelegationChain!(chain, { principalId })];
    return {
      view,
      holds: async () => {
        for (const ask of asks) await expect(ask()).resolves.toBeDefined();
      },
      refused: async () => {
        for (const ask of asks) await expect(ask()).rejects.toThrow(DelegationRefusedError);
      },
    };
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  test('it holds for an admin, until they are removed', async () => {
    const roster = await makeGroup(rostered('admin'));
    await designate(roster);
    const { view, holds, refused } = session();
    await holds();
    await view.create(COMMENT, { text: 'as the owner' });
    await removeApp(roster);
    await refused();
    await expect(view.create(COMMENT, { text: 'too late' })).rejects.toThrow(
      DelegationRefusedError,
    );
  });

  test('a member, or an admin of another group, is refused', async () => {
    await makeGroup(rostered('admin'));
    const { refused } = session();
    await designate(await makeGroup());
    await refused();
    await designate(await makeGroup(rostered('member')));
    await refused();
  });

  test('designating another roster moves the condition to it', async () => {
    const { holds, refused } = session();
    await designate(await makeGroup(rostered('admin')));
    await holds();
    await designate(await makeGroup());
    await refused();
  });

  test('with no roster designated, no roster is asked', async () => {
    const { holds } = session();
    await holds();
    await designate(await makeGroup());
    await designate(null);
    await holds();
  });

  test('a delegation from any other subject is unaffected', async () => {
    await designate(await makeGroup());
    const { view, holds } = session(everything(MEMBER));
    await holds();
    await view.create(COMMENT, { text: 'hi' });
  });

  test('an unlisted roster counts, and one deleted under the stack names nobody', async () => {
    const adapter = await MemoryAdapter.open({ ownerEntityId: OWNER });
    stack = await Stack.open(adapter, { verifyDelegation: fakeVerifier });
    const roster = await makeGroup(rostered('admin'));
    await designate(roster);
    await stack.setUnlisted(roster, true);
    const { holds, refused } = session();
    await holds();
    await adapter.deleteRecord(roster, {});
    await refused();
  });

  test('a revocation refuses the chain of a roster admin', async () => {
    await designate(await makeGroup(rostered('admin')));
    const verified = everything(OWNER);
    const { holds, refused } = session(verified);
    await holds();
    await stack.create('_revocation@1', { cid: verified.cids[0]! });
    await refused();
  });

  test('being an admin confers nothing the chain does not', async () => {
    await designate(await makeGroup(rostered('admin')));
    const { view } = session(delegation(OWNER, [['read', fam(COMMENT)]]));
    await expect(view.create(COMMENT, { text: 'hi' })).rejects.toThrow(StackPermissionError);
    const unchained = stack.asActor({ subjectId: OWNER, principalId: APP });
    await expect(unchained.create(COMMENT, { text: 'hi' })).rejects.toThrow(StackPermissionError);
  });

  // Filtered to comments, the subscription is delivered neither the roster
  // edit nor the designation, and must act on them all the same.
  test.each([
    ['the principal is removed', (roster: string) => removeApp(roster)],
    ['another roster is designated', async () => designate(await makeGroup())],
  ])('a live subscription ends at the first delivery after %s', async (_name, change) => {
    const roster = await makeGroup(rostered('admin'));
    await designate(roster);
    const seen: string[] = [];
    const errors: unknown[] = [];
    await session().view.subscribe((event) => void seen.push(event.typeId), {
      filter: { baseId: fam(COMMENT) },
      onError: (err) => void errors.push(err),
    });
    await stack.create(COMMENT, { text: 'before' });
    await settle();
    expect(seen).toEqual([COMMENT]);
    await change(roster);
    await stack.create(COMMENT, { text: 'after' });
    await stack.create(COMMENT, { text: 'later' });
    await settle();
    expect(seen).toEqual([COMMENT]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(DelegationRefusedError);
  });
});
