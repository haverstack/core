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
import type { VerifiedDelegation } from '../types/index.js';

/** Clock drift tolerated on each bound, as UCAN recommends. */
const CLOCK_SKEW_MS = 60_000;

/** The last moment, in ms, the delegation holds, or null if it never expires. */
export const delegationLiveUntil = (delegation: VerifiedDelegation): number | null =>
  delegation.expiresAt === null ? null : delegation.expiresAt.getTime() + CLOCK_SKEW_MS;

/** Refuse a delegation outside its time bounds or with a revoked link. */
export function assertDelegationHolds(
  delegation: VerifiedDelegation,
  revoked: ReadonlySet<string>,
  now: number,
): void {
  if (delegation.notBefore && now < delegation.notBefore.getTime() - CLOCK_SKEW_MS) {
    throw new DelegationRefusedError('The delegation chain is not valid yet.');
  }
  const until = delegationLiveUntil(delegation);
  if (until !== null && now > until) {
    throw new DelegationRefusedError('The delegation chain has expired.');
  }
  if (delegation.links.some((link) => revoked.has(link.cid))) {
    throw new DelegationRefusedError('The delegation chain has been revoked.');
  }
}
