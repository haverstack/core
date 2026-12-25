/**
 * Recording a succession
 * -------------------------------------------------------
 * The body of Stack.succeed(): the one writer of `_succession` Records. A
 * succession is a delegation chain like any other, so it is read by the
 * stack's verifier and held to the same bounds and revocations; what is
 * asked here besides is whether this stack recorded the commitment it
 * starts from, and that each identity is succeeded once. The Record is
 * written first and the new card after it, so a retry finds the Record and
 * finishes. See docs/spec/identity.md § Succession.
 */

import { DelegationRefusedError, StackConflictError } from '../errors.js';
import { SYSTEM_TYPES } from '../types/index.js';
import { base64urlDecode } from '../wire/auth.js';
import { assertChainHolds } from './delegations.js';
import { isUnset } from './field-rules.js';
import { findSuccession, loadRevokedCids } from './reads.js';
import type {
  Actor,
  DeepReadonly,
  EntityContent,
  EntityId,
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
};

/**
 * `holder` is the session presenting the chain, or undefined on an unscoped
 * Stack, which takes the chain as given.
 */
export async function succeed(
  stack: Stack,
  chain: DeepReadonly<Uint8Array[]>,
  holder: Actor | undefined,
  { read, write }: SuccessionAccess,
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
  if (card) await ensureCard(stack, to, card, holder);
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
