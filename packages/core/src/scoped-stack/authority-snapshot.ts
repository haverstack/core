/**
 * Authority snapshot
 * -------------------------------------------------------
 * The authority one request acts with, read once: the `_grant` Records,
 * the roles the subject holds on rosters, the session's delegation, the
 * revoked CIDs and stack's own roster that can end it, the successions that
 * end it and move authorship, and the reach each verb builds from them — each
 * loaded on first use and shared after, so an operation reads each at most
 * once however many Records it decides. An operation takes its own and drops
 * it when done; a subscription holds one for its life. Events clear what
 * Record writes move. Whether the session's delegation still holds is asked of
 * delegationHolding() as each operation, and each delivery, begins. See
 * docs/spec/access-control.md § Reach.
 */

import { Lazy } from '../lazy.js';
import { assertDelegationHolds } from '../stack/delegations.js';
import type { DelegationConditions } from '../stack/delegations.js';
import { SYSTEM_TYPES } from '../types/index.js';
import type { RosterRoles } from '../access.js';
import type {
  DataAssociation,
  EntityId,
  Reach,
  RecordVerb,
  StackRecord,
  VerifiedRecordDelegation,
} from '../types/index.js';

export type AuthoritySources = DelegationConditions & {
  grants: () => Promise<StackRecord[]>;
  roles: RosterRoles;
  /** The session's delegation as its verifier reads it, or null without one. */
  delegation: () => Promise<VerifiedRecordDelegation | null>;
  reach: (verb: RecordVerb, snapshot: AuthoritySnapshot) => Promise<Reach>;
};

export class AuthoritySnapshot {
  private readonly grantSet: Lazy<StackRecord[]>;
  private readonly roleSet: Lazy<Awaited<ReturnType<RosterRoles>>>;
  private readonly delegationSet: Lazy<VerifiedRecordDelegation | null>;
  private readonly revokedSet: Lazy<ReadonlySet<string>>;
  private readonly successionMap: Lazy<ReadonlyMap<EntityId, EntityId>>;
  private readonly stackRosterSet: Lazy<DataAssociation[] | null>;
  private readonly reaches = new Map<RecordVerb, Lazy<Reach>>();

  constructor(private readonly sources: AuthoritySources) {
    this.grantSet = new Lazy(sources.grants);
    this.roleSet = new Lazy(sources.roles);
    this.delegationSet = new Lazy(sources.delegation);
    this.revokedSet = new Lazy(sources.revocations);
    this.successionMap = new Lazy(sources.successions);
    this.stackRosterSet = new Lazy(sources.stackRoster);
  }

  readonly grants = (): Promise<StackRecord[]> => this.grantSet.get();
  readonly roles: RosterRoles = () => this.roleSet.get();
  readonly successions = (): Promise<ReadonlyMap<EntityId, EntityId>> => this.successionMap.get();
  /** The session's delegation as read, or null without one — see delegationHolding(). */
  readonly delegation = (): Promise<VerifiedRecordDelegation | null> => this.delegationSet.get();

  /**
   * The session's delegation if it holds now, refused with
   * DelegationRefusedError if it doesn't, or null without one. Revocations,
   * successions and the stack's own roster are read only for a session that has one.
   */
  async delegationHolding(): Promise<VerifiedRecordDelegation | null> {
    const delegation = await this.delegationSet.get();
    if (!delegation) return null;
    await assertDelegationHolds(delegation, {
      ownerEntityId: this.sources.ownerEntityId,
      revocations: () => this.revokedSet.get(),
      successions: this.successions,
      stackRoster: () => this.stackRosterSet.get(),
    });
    return delegation;
  }

  reach(verb: RecordVerb): Promise<Reach> {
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
    else if (typeFamily === SYSTEM_TYPES.GROUP) {
      this.roleSet.clear();
      this.stackRosterSet.clear();
    } else if (typeFamily === SYSTEM_TYPES.CONFIG) this.stackRosterSet.clear();
    else if (typeFamily === SYSTEM_TYPES.REVOCATION) this.revokedSet.clear();
    else if (typeFamily === SYSTEM_TYPES.SUCCESSION) this.successionMap.clear();
    else return;
    this.reaches.clear();
  }
}
