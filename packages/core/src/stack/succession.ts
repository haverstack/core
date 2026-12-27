/**
 * Recording a succession
 * -------------------------------------------------------
 * The body of Stack.succeed(): the one writer of `_succession` Records. A
 * succession is a delegation chain like any other, so it is read by the
 * stack's verifier and held to the same bounds and revocations; what is
 * asked here besides is whether this stack recorded the commitment it
 * starts from, and that each identity is succeeded once. The Record is
 * written first, then the new card, then ownership if the old DID holds it,
 * then the authority naming the old DID, one Record per write. Each step
 * skips what is already done, so a retry finds the Record and finishes. See
 * docs/spec/identity.md § Succession.
 */

import { DelegationRefusedError, StackConflictError } from '../errors.js';
import { matchesGrantTarget, sameActions } from '../grants.js';
import { SYSTEM_TYPES } from '../types/index.js';
import { base64urlDecode } from '../wire/auth.js';
import { assertChainHolds } from './delegations.js';
import { isUnset } from './field-rules.js';
import { findSuccession, loadGrantRecords, loadRevokedCids, queryAllPages } from './reads.js';
import type {
  Actor,
  Association,
  AssociationEdit,
  AuthorityAssociation,
  DeepReadonly,
  EntityContent,
  EntityId,
  PlainQuery,
  QueryResult,
  Reach,
  StackRecord,
  SuccessionContent,
  VerifiedDelegation,
} from '../types/index.js';
import type { Stack } from './stack.js';

/** What succeed() borrows from the Stack beyond its public verbs. */
export type SuccessionAccess = {
  /** Reads a chain through the stack's verifier, refusing one it can't. */
  read: (chain: DeepReadonly<Uint8Array[]>) => Promise<VerifiedDelegation>;
  /** The only write of the family; Stack.create() refuses it. */
  write: (content: SuccessionContent) => Promise<StackRecord & { content: SuccessionContent }>;
  /** The only change of `_config.ownerEntityId`, which is immutable to every verb. */
  setOwner: (to: EntityId, actor: Actor | undefined) => Promise<void>;
  /** A query within a reach, or among every Record where the adapter has no queryReadable(). */
  queryWithin: (query: PlainQuery, reach: Reach) => Promise<QueryResult>;
};

/**
 * `holder` is the session presenting the chain, or undefined on an unscoped
 * Stack, which takes the chain as given.
 */
export async function succeed(
  stack: Stack,
  chain: DeepReadonly<Uint8Array[]>,
  holder: Actor | undefined,
  { read, write, setOwner, queryWithin }: SuccessionAccess,
): Promise<StackRecord & { content: SuccessionContent }> {
  const verified = await read(chain);
  // A commitment alone reads as a succession to the offline successor key.
  // It is no secret, so taking it would let anyone holding a card's
  // `successor` end that identity's delegations.
  if (verified.kind !== 'succession' || verified.cids.length < 2) {
    throw new DelegationRefusedError('The delegation chain does not name a new identity.');
  }
  const { subjectId: from, principalId: to } = verified;
  if (holder && holder.subjectId !== to) {
    throw new DelegationRefusedError('The delegation chain is not to the session presenting it.');
  }
  const claim: SuccessionContent = { from, to, commitment: verified.cids[0]! };

  const card = await stack.getEntityByDid(from);
  const held = await findSuccession(stack, 'from', from);
  const finishing =
    held &&
    !held.deletedAt &&
    held.content.to === to &&
    held.content.commitment === claim.commitment;
  // What a recorded succession was held to was asked when it was recorded.
  if (!finishing) {
    await assertChainHolds(verified, { revocations: () => loadRevokedCids((q) => stack.query(q)) });
    if (held) throw refuse(from, 'another identity has already succeeded it');
    await assertMaySucceed(stack, claim, card, read);
  }
  const record = finishing ? held : await write(claim);
  // Before ownership, so an owner always has a card: a reopen with
  // `ownerProfile` after a failure here would otherwise mint one.
  if (card) await ensureCard(stack, to, card, holder);
  if (from === stack.ownerEntityId) await setOwner(to, holder);
  await moveGrants(stack, from, to, holder);
  await moveAccess(stack, from, to, holder, queryWithin);
  await moveRosters(stack, from, to, holder);
  return record;
}

const refuse = (from: EntityId, why: string) =>
  new StackConflictError(`Cannot record a succession of "${from}": ${why}.`);

/** Everything a first succession of `from` owes stored state. */
async function assertMaySucceed(
  stack: Stack,
  { from, to, commitment }: SuccessionContent,
  card: StackRecord | null,
  read: SuccessionAccess['read'],
): Promise<void> {
  if (to === from) throw refuse(from, 'an identity cannot succeed itself');
  const successor = (card?.content as EntityContent | undefined)?.successor;
  if (isUnset(successor)) {
    throw refuse(from, 'no _entity card in this stack records its successor commitment');
  }
  const recorded = await read([base64urlDecode(successor!)]);
  if (recorded.cids[0] !== commitment) {
    throw refuse(from, 'the chain does not start from the commitment its card records');
  }
  if (await findSuccession(stack, 'from', to)) {
    throw refuse(from, `another identity has already succeeded "${to}"`);
  }
  const next = await stack.getEntityByDid(to);
  if (next && !isUnset((next.content as EntityContent).successor)) {
    throw refuse(from, `"${to}" has a successor commitment of its own, and succession is one-shot`);
  }
}

/** A grant `to` already holds the like of is withdrawn instead, as revokeType() withdraws one. */
async function moveGrants(
  stack: Stack,
  from: EntityId,
  to: EntityId,
  actor: Actor | undefined,
): Promise<void> {
  const grants = await loadGrantRecords((q) => stack.query(q));
  const naming = (entityId: EntityId) =>
    grants.filter((g) => matchesGrantTarget(g.content, { kind: 'entity', entityId }));
  const held = naming(to);
  for (const grant of naming(from)) {
    const { baseId, actions } = grant.content;
    if (held.some((h) => h.content.baseId === baseId && sameActions(h.content.actions, actions))) {
      await stack.delete(grant.id, { actor });
    } else {
      await stack.patchContent(grant.id, { grantee: { kind: 'entity', entityId: to } }, { actor });
      held.push(grant);
    }
  }
}

/** How many Records moveAccess() reads per page. */
const MOVE_BATCH = 100;

async function moveAccess(
  stack: Stack,
  from: EntityId,
  to: EntityId,
  actor: Actor | undefined,
  queryWithin: SuccessionAccess['queryWithin'],
): Promise<void> {
  const move = async (record: StackRecord) => {
    const edits = renames(record.permissions, (p) =>
      p.kind === 'permission' && p.grantee.kind === 'entity' && p.grantee.entityId === from
        ? { ...p, grantee: { kind: 'entity', entityId: to } }
        : null,
    );
    if (edits.length > 0) await stack.editAccess(record.id, edits, { actor });
  };

  // No query returns `_config`, though it can be shared like any Record.
  const config = await stack.get(SYSTEM_TYPES.CONFIG);
  if (config) await move(config);

  const naming = (label: 'read' | 'write'): AuthorityAssociation[] => [
    { kind: 'permission', label, grantee: { kind: 'entity', entityId: from } },
  ];
  const reach: Reach = { within: { baseIds: [], permissions: [naming('read'), naming('write')] } };
  let cursor: string | undefined;
  do {
    const page = await queryWithin(
      { filter: { includeUnlisted: true }, limit: MOVE_BATCH, cursor },
      reach,
    );
    for (const record of page.records) await move(record);
    cursor = page.cursor ?? undefined;
  } while (cursor);
}

async function moveRosters(
  stack: Stack,
  from: EntityId,
  to: EntityId,
  actor: Actor | undefined,
): Promise<void> {
  const groups = await queryAllPages((q) => stack.query(q), {
    filter: {
      baseId: SYSTEM_TYPES.GROUP,
      relatedTo: { target: { kind: 'entity', entityId: from } },
      includeUnlisted: true,
    },
  });
  for (const group of groups) {
    const edits = renames(group.associations, (a) =>
      a.kind === 'relationship' &&
      (a.label === 'member' || a.label === 'admin') &&
      a.target.kind === 'entity' &&
      a.target.entityId === from
        ? { ...a, target: { kind: 'entity', entityId: to } }
        : null,
    );
    if (edits.length > 0) await stack.editAssociations(group.id, edits, { actor });
  }
}

/**
 * The edits replacing each element `rename` answers for. One list, so a
 * roster never passes through having no admin, and an add of an element
 * already held leaves the one.
 */
function renames<T extends Association>(
  elements: T[] | undefined,
  rename: (element: T) => Association | null,
): AssociationEdit[] {
  return (elements ?? []).flatMap((element): AssociationEdit[] => {
    const association = rename(element);
    return association
      ? [
          { op: 'remove', association: element },
          { op: 'add', association },
        ]
      : [];
  });
}

/** Card `to` under the name the owner gave `from`, unless a card claims it already. */
async function ensureCard(
  stack: Stack,
  to: EntityId,
  old: StackRecord,
  holder: Actor | undefined,
): Promise<void> {
  if (await stack.getEntityByDid(to)) return;
  const { name, handle } = old.content as EntityContent;
  await stack.create<EntityContent>(
    `${SYSTEM_TYPES.ENTITY}@1`,
    { did: to, name, ...(handle !== undefined && { handle }) },
    // Listed, the copy would enumerate a name the owner withheld.
    { createdBy: holder, unlisted: old.unlistedAt !== undefined },
  );
}
