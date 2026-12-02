/**
 * Whether a verified delegation holds now
 * -------------------------------------------------------
 * A verifier answers what a chain is: who signed it, for whom, what it
 * names. Whether it holds on this stack at this moment is core's: its
 * time bounds against one clock, and its links against this stack's
 * revocations. Both the snapshot and Stack.verifyDelegationChain() ask here,
 * so they never disagree about when a delegation ends.
 * See docs/spec/access-control.md § Signed delegations.
 */

import { DelegationRefusedError } from '../errors.js';
import { baseIdOf } from '../schema.js';
import { SYSTEM_TYPES } from '../types/index.js';
import type { TypeId, VerifiedDelegation } from '../types/index.js';
import type { ValidationError } from '../validate.js';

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

/** A delegation's CID: CIDv1, DAG-CBOR, SHA-256, in base58btc. */
const DELEGATION_CID = /^zdpu[1-9A-HJ-NP-Za-km-z]+$/;

/**
 * A `_revocation`'s `cid` must be a delegation's CID, checked where it is
 * written: one that isn't would refuse nothing, silently. Read as data
 * like a grant's `baseId`. See docs/spec/access-control.md
 * § Revoking a delegation.
 */
export function validateRevocationCid(typeId: TypeId, content: unknown): ValidationError[] {
  if (baseIdOf(typeId) !== SYSTEM_TYPES.REVOCATION) return [];
  const cid = (content as { cid?: unknown } | null)?.cid;
  // A missing or non-string cid is the schema's to refuse.
  if (typeof cid !== 'string' || DELEGATION_CID.test(cid)) return [];
  return [{ path: 'cid', message: 'cid must be a delegation CID: base58btc, beginning "zdpu"' }];
}
