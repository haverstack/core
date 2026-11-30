/**
 * Authority snapshot
 * -------------------------------------------------------
 * The authority one request acts with, read once: the `_grant` Records,
 * the roles the subject holds on rosters, the session's delegation, the
 * revoked CIDs, and the reach each verb builds from them — each loaded on
 * first use and shared after, so an operation reads each at most once
 * however many Records it decides. An operation takes its own and drops it
 * when done; a subscription holds one for its life. Events clear what
 * Record writes move; the one input no event carries, the clock, is
 * checked on each use. See docs/spec/access-control.md § Reach.
 */

import { Lazy } from '../lazy.js';
import { assertDelegationHolds, delegationLiveUntil } from '../stack/delegations.js';
import { SYSTEM_TYPES } from '../types/index.js';
import type { RosterRoles } from '../access.js';
import type { Reach, RecordVerb, StackRecord, VerifiedDelegation } from '../types/index.js';

export type AuthoritySources = {
  grants: () => Promise<StackRecord[]>;
  roles: RosterRoles;
  /** The session's delegation as its verifier reads it, or null without one. */
  delegation: () => Promise<VerifiedDelegation | null>;
  revocations: () => Promise<ReadonlySet<string>>;
  reach: (verb: RecordVerb, snapshot: AuthoritySnapshot) => Promise<Reach>;
};

export class AuthoritySnapshot {
  private readonly grantSet: Lazy<StackRecord[]>;
  private readonly roleSet: Lazy<Awaited<ReturnType<RosterRoles>>>;
  private readonly delegationSet: Lazy<VerifiedDelegation | null>;
  private readonly revokedSet: Lazy<ReadonlySet<string>>;
  /** When the loaded delegation stops holding, so no reach built on it outlives it. */
  private liveUntil: number | null = null;
  private readonly reaches = new Map<RecordVerb, Lazy<Reach>>();

  constructor(private readonly sources: AuthoritySources) {
    this.grantSet = new Lazy(sources.grants);
    this.roleSet = new Lazy(sources.roles);
    this.delegationSet = new Lazy(async () => {
      const delegation = await sources.delegation();
      this.liveUntil = delegation && delegationLiveUntil(delegation);
      return delegation;
    });
    this.revokedSet = new Lazy(sources.revocations);
  }

  readonly grants = (): Promise<StackRecord[]> => this.grantSet.get();
  readonly roles: RosterRoles = () => this.roleSet.get();

  /**
   * The session's delegation if it holds now, refused with
   * DelegationRefusedError if it doesn't, or null without one. Revocations
   * are read only for a session that has one.
   */
  async delegationHolding(): Promise<VerifiedDelegation | null> {
    const delegation = await this.delegationSet.get();
    if (!delegation) return null;
    assertDelegationHolds(delegation, await this.revokedSet.get(), Date.now());
    return delegation;
  }

  reach(verb: RecordVerb): Promise<Reach> {
    if (this.liveUntil !== null && Date.now() > this.liveUntil) this.reaches.clear();
    let reach = this.reaches.get(verb);
    if (!reach) {
      reach = new Lazy(() => this.sources.reach(verb, this));
      this.reaches.set(verb, reach);
    }
    return reach.get();
  }

  /**
   * Drop whatever a change to `typeFamily` can move, and every reach built
   * from it. A load already in flight still answers the event that started
   * it, which precedes the write; the next question loads afresh.
   */
  invalidateFor(typeFamily: string): void {
    if (typeFamily === SYSTEM_TYPES.GRANT) this.grantSet.clear();
    else if (typeFamily === SYSTEM_TYPES.GROUP) this.roleSet.clear();
    else if (typeFamily === SYSTEM_TYPES.REVOCATION) this.revokedSet.clear();
    else return;
    this.reaches.clear();
  }
}
