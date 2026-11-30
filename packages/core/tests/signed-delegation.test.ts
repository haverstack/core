import { describe, test, expect, beforeEach } from 'vitest';
import { Stack } from '../src/stack/stack.js';
import {
  DelegationRefusedError,
  StackBadRequestError,
  StackPermissionError,
  StackValidationError,
} from '../src/errors.js';
import { IncapableMemoryAdapter, MemoryAdapter } from '../src/testing.js';
import type { DelegationVerifier, RecordVerb, VerifiedDelegation } from '../src/types/index.js';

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
  links = [{ cid: `zdpu${subjectId}`, issuerId: subjectId }],
): VerifiedDelegation => ({
  subjectId,
  principalId,
  notBefore: null,
  expiresAt: null,
  families: [...new Set(allowed.map(([, baseId]) => baseId))],
  verbs: [...new Set(allowed.map(([verb]) => verb))],
  links,
});

/** Whether `s` refuses a chain whose one link is `cid`, as revoked. */
const refuses = async (s: Stack, cid: string): Promise<boolean> => {
  const chain = chainFor(
    delegation(MEMBER, [['read', fam(NOTE)]], APP, [{ cid, issuerId: MEMBER }]),
  );
  return s.verifyDelegationChain(chain, { principalId: APP }).then(
    () => false,
    (err: unknown) => {
      if (err instanceof DelegationRefusedError) return true;
      throw err;
    },
  );
};

const VERBS: RecordVerb[] = ['create', 'read', 'update', 'delete'];
/** Every verb on each family named, system families included. */
const everything = (subjectId: string, families: string[] = []): VerifiedDelegation =>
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
  test('a delegated family naming a version is no family, as in a grant', async () => {
    await stack.create(COMMENT, { text: 'seen' });
    const view = stack.asActor({
      subjectId: OWNER,
      principalId: APP,
      delegationChain: chainFor(delegation(OWNER, [['read', COMMENT]])),
    });
    expect((await view.query({ filter: { typeId: COMMENT } })).records).toHaveLength(0);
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
    await expect(updateOnly.patchContent(note.id, { text: 'changed' })).rejects.toThrow();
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
    const revocation = await stack.create('_revocation@1', { cid: 'zdpuSibling' });
    const view = stack.asActor({
      subjectId: OWNER,
      principalId: APP,
      delegationChain: chainFor(everything(OWNER)),
    });
    expect((await view.query({ filter: { typeId: '_revocation@1' } })).records).toHaveLength(0);
    await expect(view.delete(revocation.id)).rejects.toThrow();
    await expect(view.create('_revocation@1', { cid: 'zdpuOther' })).rejects.toThrow(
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

  // Every chain check is verifyDelegationChain()'s, so each failure is one
  // refusal from one place, a server's missing verifier included.
  test('a stack opened without a verifier refuses every delegated operation', async () => {
    const plain = await Stack.open(await MemoryAdapter.open({ ownerEntityId: OWNER }));
    const view = plain.asActor({
      subjectId: MEMBER,
      principalId: APP,
      delegationChain: chainFor(delegation(MEMBER, [])),
    });
    await expect(view.query({})).rejects.toThrow(DelegationRefusedError);
    await expect(
      plain.verifyDelegationChain([Uint8Array.of(1)], { principalId: APP }),
    ).rejects.toThrow(DelegationRefusedError);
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
      stack.verifyDelegationChain(chainFor(delegation(APP, [])), { principalId: APP }),
    ).rejects.toThrow(DelegationRefusedError);
  });

  test('verifyDelegationChain() refuses a chain from a subject other than the one expected', async () => {
    const chain = chainFor(delegation(MEMBER, []));
    await expect(
      stack.verifyDelegationChain(chain, { principalId: APP, subjectId: MEMBER }),
    ).resolves.toBeDefined();
    await expect(
      stack.verifyDelegationChain(chain, { principalId: APP, subjectId: OWNER }),
    ).rejects.toThrow(DelegationRefusedError);
  });

  // The verifier reads what a chain is; whether it holds now is core's, so
  // every verifier is held to the stack's own clock and revocations.
  test('a revoked link, or a chain outside its time bounds, is refused here', async () => {
    const now = Date.now();
    const at = (ms: number) => new Date(now + ms);
    const holds = (bounds: Partial<VerifiedDelegation>) =>
      stack
        .verifyDelegationChain(
          chainFor({ ...delegation(MEMBER, [['read', fam(NOTE)]]), ...bounds }),
          { principalId: APP },
        )
        .then(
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

  test('a chain that does not name its families is refused to act on', async () => {
    const view = stack.asActor({
      subjectId: OWNER,
      principalId: APP,
      delegationChain: chainFor({ ...delegation(OWNER, [['read', fam(NOTE)]]), families: null }),
    });
    await expect(view.query({})).rejects.toThrow(DelegationRefusedError);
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
    await stack.revokeDelegation!(chainFor(verified));
    await stack.create(COMMENT, { text: 'after' });
    await stack.create(COMMENT, { text: 'later' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toEqual([COMMENT]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(DelegationRefusedError);
  });
});

// Whoever grants authority can withdraw it: the owner, or an identity that
// issued the delegation or one upstream of it, each acting as itself. The
// rule is checked as the revocation is written, so every one stored counts.
describe('revokeDelegation() — refusing a delegation', () => {
  const REVOCATION = '_revocation@1';
  const ROOT = 'zdpuRoot';
  const LEAF = 'zdpuLeaf';
  const OTHER = 'did:key:z6MkOther';
  const twoLinks = () =>
    chainFor(
      delegation(MEMBER, [], 'did:key:z6MkLeaf', [
        { cid: ROOT, issuerId: MEMBER },
        { cid: LEAF, issuerId: APP },
      ]),
    );
  const revocations = async (s: Stack = stack) =>
    (await s.query({ filter: { typeId: REVOCATION, includeUnlisted: true } })).records;

  test('the owner revokes the delegation a chain ends at, and only that one', async () => {
    expect(await refuses(stack, LEAF)).toBe(false);
    const record = await stack.revokeDelegation!(twoLinks());
    expect(record.content).toEqual({ cid: LEAF });
    expect(await refuses(stack, LEAF)).toBe(true);
    expect(await refuses(stack, ROOT)).toBe(false);
  });

  // A scoped revoker can't read the family it writes, so it is told nothing.
  test('every issuer in the chain may revoke it, acting as itself, and is answered with nothing', async () => {
    expect(await stack.asEntity(MEMBER).revokeDelegation!(twoLinks())).toBeUndefined();
    expect((await revocations()).map((r) => r.createdBy)).toEqual([{ subjectId: MEMBER }]);
    await stack.delete((await revocations())[0]!.id);
    await stack.asEntity(APP).revokeDelegation!(twoLinks());
    await stack.asEntity(OWNER).revokeDelegation!(twoLinks());
    expect(await refuses(stack, LEAF)).toBe(true);
  });

  // One revocation per CID, so lifting it is deleting one Record.
  test('revoking a revoked delegation again writes nothing', async () => {
    const first = await stack.revokeDelegation!(twoLinks());
    await stack.asEntity(MEMBER).revokeDelegation!(twoLinks());
    expect((await stack.revokeDelegation!(twoLinks())).id).toBe(first.id);
    expect(await revocations()).toHaveLength(1);
  });

  test('no one else may, nor anyone acting for an issuer', async () => {
    await expect(stack.asEntity(OTHER).revokeDelegation!(twoLinks())).rejects.toThrow(
      StackPermissionError,
    );
    const delegated = stack.asActor({ subjectId: MEMBER, principalId: OTHER });
    await expect(delegated.revokeDelegation!(twoLinks())).rejects.toThrow(StackPermissionError);
    expect(await refuses(stack, LEAF)).toBe(false);
  });

  // A revoker never names a chain it could not have signed, but what the
  // delegation allows and when it is valid don't bear on withdrawing it.
  test('a chain is revoked whatever it names and whenever it holds', async () => {
    await expect(stack.revokeDelegation!([Uint8Array.of(0xff)])).rejects.toThrow(
      StackBadRequestError,
    );
    const lapsed = chainFor({
      ...delegation(MEMBER, [], APP, [{ cid: 'zdpuLapsed', issuerId: MEMBER }]),
      families: null,
      expiresAt: new Date(0),
    });
    expect((await stack.revokeDelegation!(lapsed)).content).toEqual({ cid: 'zdpuLapsed' });
  });

  test('revoking needs a verifier, so a stack without one has no such verb', async () => {
    const plain = await Stack.open(await MemoryAdapter.open({ ownerEntityId: OWNER }));
    expect(plain.revokeDelegation).toBeUndefined();
    expect(plain.asEntity(MEMBER).revokeDelegation).toBeUndefined();
  });

  test('only the owner may write or lift one through the ordinary verbs', async () => {
    await stack.asEntity(MEMBER).revokeDelegation!(twoLinks());
    const [record] = await revocations();
    await expect(stack.asEntity(MEMBER).delete(record!.id)).rejects.toThrow();
    await expect(stack.asEntity(MEMBER).create(REVOCATION, { cid: ROOT })).rejects.toThrow(
      StackPermissionError,
    );
    await expect(
      stack.grantType('_revocation', {
        actions: ['create', 'read-any'],
        grantee: { kind: 'entity', entityId: MEMBER },
      }),
    ).rejects.toThrow(StackValidationError);
    await stack.delete(record!.id);
    expect(await refuses(stack, LEAF)).toBe(false);
    await stack.undelete(record!.id);
    expect(await refuses(stack, LEAF)).toBe(true);
  });

  test('an unlisted revocation still refuses', async () => {
    const record = await stack.create(REVOCATION, { cid: LEAF });
    await stack.setUnlisted(record.id, true);
    expect(await refuses(stack, LEAF)).toBe(true);
  });

  test('the same answer on an adapter that cannot filter by content', async () => {
    const plain = await Stack.open(await IncapableMemoryAdapter.open({ ownerEntityId: OWNER }), {
      verifyDelegation: fakeVerifier,
    });
    await plain.create(REVOCATION, { cid: 'zdpuFirst' });
    const first = await plain.revokeDelegation!(twoLinks());
    expect((await plain.revokeDelegation!(twoLinks())).id).toBe(first.id);
    expect(await refuses(plain, LEAF)).toBe(true);
    expect(await refuses(plain, 'zdpuAbsent')).toBe(false);
  });

  // Owner-written like a grant, and editable by the owner as a grant is.
  test('its cid is required, and the owner may move it', async () => {
    await expect(stack.create(REVOCATION, {})).rejects.toThrow(StackValidationError);
    const record = await stack.create(REVOCATION, { cid: LEAF });
    await stack.patchContent(record.id, { cid: ROOT });
    expect(await refuses(stack, LEAF)).toBe(false);
    expect(await refuses(stack, ROOT)).toBe(true);
  });

  // The rule lives in Stack, where every non-owner revocation is written.
  test('an unscoped revocation for an actor is held to the same rule', async () => {
    await expect(
      stack.revokeDelegation!(twoLinks(), { actor: { subjectId: OTHER } }),
    ).rejects.toThrow(StackPermissionError);
    await expect(
      stack.revokeDelegation!(twoLinks(), { actor: { subjectId: MEMBER, principalId: OTHER } }),
    ).rejects.toThrow(StackPermissionError);
    const record = await stack.revokeDelegation!(twoLinks(), { actor: { subjectId: APP } });
    expect(record.createdBy).toEqual({ subjectId: APP });
  });
});
