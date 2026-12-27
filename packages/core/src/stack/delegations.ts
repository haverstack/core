/**
 * Whether a verified delegation holds now
 * -------------------------------------------------------
 * A verifier answers what a chain is: who signed it, for whom, what it
 * names. What that conveys, and whether it holds on this stack at this
 * moment, are core's: its families read as grants, its time bounds
 * against one clock, its links against this stack's revocations and
 * successions, and one acting as the owner against the stack's own roster.
 * Both the snapshot and Stack.verifyDelegationChain() ask here, so they
 * never disagree about when a delegation ends. Stack.succeed() holds a
 * succession chain to the bounds and revocations by the same function.
 * See docs/spec/access-control.md § Signed delegations.
 */

import { groupRoleFromAssociations } from '../access.js';
import { DelegationRefusedError } from '../errors.js';
import { ACTION_FOR_VERB, familyConveying } from '../grants.js';
import type {
  BaseId,
  DataAssociation,
  EntityId,
  RecordVerb,
  VerifiedDelegation,
  VerifiedRecordDelegation,
} from '../types/index.js';

/** Clock drift tolerated on each bound, as UCAN recommends. */
const CLOCK_SKEW_MS = 60_000;

/** What this stack holds that can end a delegation, each read when first asked. */
export type DelegationConditions = {
  ownerEntityId: () => EntityId;
  /** See loadRevokedCids(). */
  revocations: () => Promise<ReadonlySet<string>>;
  /** See loadSuccessions(). */
  successions: () => Promise<ReadonlyMap<EntityId, EntityId>>;
  /** See loadStackRoster(). */
  stackRoster: () => Promise<DataAssociation[] | null>;
};

/**
 * Refuse a chain of either kind outside its time bounds or with a revoked
 * link. See docs/spec/access-control.md § Revoking a delegation.
 */
export async function assertChainHolds(
  delegation: VerifiedDelegation,
  { revocations }: Pick<DelegationConditions, 'revocations'>,
): Promise<void> {
  const now = Date.now();
  if (delegation.notBefore && now < delegation.notBefore.getTime() - CLOCK_SKEW_MS) {
    throw new DelegationRefusedError('The delegation chain is not valid yet.');
  }
  if (delegation.expiresAt && now > delegation.expiresAt.getTime() + CLOCK_SKEW_MS) {
    throw new DelegationRefusedError('The delegation chain has expired.');
  }
  const revoked = await revocations();
  if (delegation.cids.some((cid) => revoked.has(cid))) {
    throw new DelegationRefusedError('The delegation chain has been revoked.');
  }
}

/**
 * Refuse a delegation whose chain doesn't hold, with a link issued by an
 * identity another has succeeded, or acting as the owner for a principal
 * the stack's own roster doesn't name an admin. Every condition only
 * refuses; none confers anything.
 * See docs/spec/access-control.md § Acting as the owner.
 */
export async function assertDelegationHolds(
  delegation: VerifiedRecordDelegation,
  conditions: DelegationConditions,
): Promise<void> {
  await assertChainHolds(delegation, conditions);
  const successions = await conditions.successions();
  if (delegation.issuers.some((issuer) => successions.has(issuer))) {
    throw new DelegationRefusedError(
      'The delegation chain has a link issued by an identity that another has succeeded.',
    );
  }
  if (delegation.subjectId !== conditions.ownerEntityId()) return;
  const roster = await conditions.stackRoster();
  if (roster && groupRoleFromAssociations(roster, delegation.principalId) !== 'admin') {
    throw new DelegationRefusedError(
      "The delegation chain acts as the owner for a key that is not an admin on the stack's roster.",
    );
  }
}

const RECORD_VERBS = Object.keys(ACTION_FOR_VERB) as RecordVerb[];

/**
 * The families a delegation lets its principal `verb`: each family it
 * names read as a grant naming the principal, its verbs as their `-any`
 * actions, through the same familyConveying() a stored grant goes through.
 * See docs/spec/access-control.md § Signed delegations.
 */
export function familiesDelegated(
  delegation: VerifiedRecordDelegation,
  verb: RecordVerb,
): BaseId[] {
  const actions = delegation.verbs.map((v) => ACTION_FOR_VERB[v]);
  return delegation.families.flatMap((baseId) => {
    const family = familyConveying({ baseId, actions }, [ACTION_FOR_VERB[verb]]);
    return family === null ? [] : [family];
  });
}

/**
 * Refuse a delegation that conveys nothing by that reading: one a grant of
 * the same families and verbs would be refused as, at the write.
 */
export function assertDelegationConveys(delegation: VerifiedRecordDelegation): void {
  if (RECORD_VERBS.every((verb) => familiesDelegated(delegation, verb).length === 0)) {
    throw new DelegationRefusedError(
      'The delegation chain conveys nothing: no family and verb it names would be granted.',
    );
  }
}
