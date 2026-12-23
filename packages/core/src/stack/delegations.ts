/**
 * Whether a verified delegation holds now
 * -------------------------------------------------------
 * A verifier answers what a chain is: who signed it, for whom, what it
 * names. What that conveys, and whether it holds on this stack at this
 * moment, are core's: its families read as grants, its time bounds
 * against one clock, and its links against this stack's revocations. Both the snapshot and Stack.verifyDelegationChain() ask here,
 * so they never disagree about when a delegation ends.
 * See docs/spec/access-control.md § Signed delegations.
 */

import { DelegationRefusedError } from '../errors.js';
import { ACTION_FOR_VERB, familyConveying } from '../grants.js';
import type {
  BaseId,
  RecordVerb,
  VerifiedDelegation,
  VerifiedRecordDelegation,
} from '../types/index.js';

/** Clock drift tolerated on each bound, as UCAN recommends. */
const CLOCK_SKEW_MS = 60_000;

/** Refuse a delegation outside its time bounds or with a revoked link. */
export function assertDelegationHolds(
  delegation: VerifiedDelegation,
  revoked: ReadonlySet<string>,
  now: number,
): void {
  if (delegation.notBefore && now < delegation.notBefore.getTime() - CLOCK_SKEW_MS) {
    throw new DelegationRefusedError('The delegation chain is not valid yet.');
  }
  if (delegation.expiresAt && now > delegation.expiresAt.getTime() + CLOCK_SKEW_MS) {
    throw new DelegationRefusedError('The delegation chain has expired.');
  }
  if (delegation.cids.some((cid) => revoked.has(cid))) {
    throw new DelegationRefusedError('The delegation chain has been revoked.');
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
