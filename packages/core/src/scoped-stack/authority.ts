/**
 * Scope authority
 * -------------------------------------------------------
 * What one (principal, subject) pair may do, as questions with yes-or-no
 * answers: may this request read the record, create this type, reshare,
 * reach this file. ScopedStack turns the answers into refusals and
 * forwards what passes to its Stack; nothing here throws a refusal or
 * writes. See docs/spec/access-control.md § Delegation: principal and
 * subject.
 */

import { groupRoleFromAssociations, readCompanions, roleSatisfies } from '../access.js';
import { inReach } from '../adapter/reach.js';
import type { ReachedRecord } from '../adapter/reach.js';
import { StackError, StackNotFoundError, StackPermissionError } from '../errors.js';
import { ACTION_FOR_VERB, familyConveying, grantCoversGrantee } from '../grants.js';
import { familiesDelegated } from '../stack/delegations.js';
import { filtersContent, splitQuery } from '../query-validation.js';
import type { SplitQuery } from '../query-validation.js';
import { baseIdOf, fileRefFields } from '../schema.js';
import { copy } from '../copy.js';
import { familyPolicy } from './family-policy.js';
import { claimedFamilies, familyStanding, INSTALL_APP_LABEL, linkedIds } from '../install.js';
import {
  findFirstMatch,
  loadGrantRecords,
  loadRevokedCids,
  loadSuccessions,
  loadInstallRecords,
  queryAllPages,
} from '../stack/reads.js';
import { loadCharters, loadRosterRoles, loadStackRoster, rosterInForce } from '../stack/rosters.js';
import { isApproved } from '../stack/approvals.js';
import type { GroupWrite } from '../charters.js';
import { AuthoritySnapshot } from './authority-snapshot.js';
import { SYSTEM_TYPES } from '../types/index.js';
import type {
  Actor,
  AppContent,
  AttachmentContent,
  AuthorityAssociation,
  BaseId,
  DeepReadonly,
  EntityId,
  GrantAction,
  GrantContent,
  Grantee,
  InstallContent,
  QueryResult,
  Reach,
  RecordVerb,
  StackRecord,
  TypeId,
  VerifiedRecordDelegation,
} from '../types/index.js';
import type { Stack } from '../stack/stack.js';

/**
 * What a fence or reshare decision reads: reach, plus a `_group`'s roster.
 * A Record a create would make has no id, and so no charter yet.
 */
export type GatedRecord = ReachedRecord &
  DeepReadonly<Pick<StackRecord, 'associations'>> &
  Partial<Pick<StackRecord, 'id' | 'createdAt'>>;

/**
 * How each side of a request reads a grant. The subject is the entity a
 * grant is written about, so every tier counts; on the principal's side
 * only a grant naming it directly counts. See
 * docs/spec/access-control.md § Delegation: principal and subject.
 */
const SUBJECT_SIDE = { allowDefault: true, allowGroup: true } as const;
const PRINCIPAL_SIDE = { allowDefault: false, allowGroup: false } as const;
type GrantSide = typeof SUBJECT_SIDE | typeof PRINCIPAL_SIDE;

/**
 * What each verb is granted by: the grant action reaching a family whole,
 * the one reaching the subject's own Records in it, and the permission bit
 * reaching one Record. See docs/spec/access-control.md § Reach.
 */
const VERBS: Record<RecordVerb, { any: GrantAction; own?: GrantAction; bit?: 'read' | 'write' }> = {
  create: { any: ACTION_FOR_VERB.create },
  read: { any: ACTION_FOR_VERB.read, own: 'read-own', bit: 'read' },
  update: { any: ACTION_FOR_VERB.update, own: 'update-own', bit: 'write' },
  delete: { any: ACTION_FOR_VERB.delete, own: 'delete-own', bit: 'write' },
};

const ANYONE: AuthorityAssociation = { kind: 'anyone', label: 'read' };

export class ScopeAuthority {
  constructor(
    private readonly stack: Stack,
    /** Whose grants bound what this request may do — see ScopedStack.principalId. */
    readonly principalId: EntityId | null,
    /** Whom this request acts for and attributes writes to — see ScopedStack.subjectId. */
    readonly subjectId: EntityId | null,
    /** Reads the session's delegation chain, or null when it carries none. */
    private readonly delegation: (() => Promise<VerifiedRecordDelegation>) | null,
    /** Stack.query() within a reach — see ScopedStack.query(). */
    private readonly queryReadable: (
      split: DeepReadonly<SplitQuery>,
      reach: DeepReadonly<Reach>,
    ) => Promise<QueryResult>,
  ) {}

  /**
   * The authority this request acts with, for one operation: pass it to
   * each check the operation makes, so the grants, the rosters and each
   * verb's reach are read at most once. An anonymous request is named by no
   * grant and held by no roster, so it reads neither.
   */
  snapshot(): AuthoritySnapshot {
    const subject = this.subjectId;
    return new AuthoritySnapshot({
      grants: () =>
        this.identified ? loadGrantRecords((q) => this.stack.query(q)) : Promise.resolve([]),
      charters: () => loadCharters(this.stack),
      roles: (charters) =>
        subject === null
          ? Promise.resolve({ value: new Map(), until: Infinity })
          : loadRosterRoles(this.stack, subject, charters),
      delegation: () => (this.delegation ? this.delegation() : Promise.resolve(null)),
      ownerEntityId: () => this.stack.ownerEntityId,
      revocations: () => loadRevokedCids((q) => this.stack.query(q)),
      successions: () => loadSuccessions((q) => this.stack.query(q)),
      stackRoster: (charters) => loadStackRoster(this.stack, charters),
      reach: (verb, snapshot) => this.buildReach(verb, snapshot),
    });
  }

  /** Whether a delegated app is acting for someone other than itself. */
  get delegated(): boolean {
    return this.subjectId !== this.principalId;
  }

  /**
   * Whether any grant could name this request — the one question every
   * prefetch asks before scanning the `_grant` family, since an anonymous
   * requester is reached by none. Both identities are read: `asEntity()`
   * refuses an anonymous principal acting for a subject, so they are null
   * together, and saying so costs nothing.
   */
  get identified(): boolean {
    return this.principalId !== null || this.subjectId !== null;
  }

  /**
   * Who this request is, for stamping onto whatever it mutates. Attribution
   * follows record-level authorship: the subject is the actor, and the
   * principal is named beside it only when the two differ.
   * See docs/spec/data-model.md § Authorship and attribution.
   */
  get requester(): Actor | undefined {
    if (this.subjectId === null) return undefined;
    return this.delegated && this.principalId !== null
      ? { subjectId: this.subjectId, principalId: this.principalId }
      : { subjectId: this.subjectId };
  }

  /**
   * Whether unconditional owner authority applies — the owner acting as
   * itself. The verbs resting on it are irreversible or disclose the sharing
   * graph, so delegation never carries it, whichever side the owner is on.
   * See docs/spec/access-control.md § Delegation: principal and subject.
   */
  get ownerActingAlone(): boolean {
    return this.actingAlone && this.principalId === this.stack.ownerEntityId;
  }

  /**
   * Whether a key is acting as itself: identified and undelegated. The
   * standing for what concerns the requester's own key, and the base of
   * ownerActingAlone. See docs/spec/access-control.md § Serving requests.
   */
  get actingAlone(): boolean {
    return this.principalId !== null && !this.delegated;
  }

  /**
   * Whether no grant bounds the principal: undelegated, it is the subject
   * itself, and the owner as principal is the owner's own software.
   * See docs/spec/access-control.md § Delegation: principal and subject.
   */
  get principalUnbounded(): boolean {
    return !this.delegated || this.principalId === this.stack.ownerEntityId;
  }

  /**
   * The families `grantee`'s grants convey one of `actions` on, read the way
   * `side` reads a grant. Only the subject's side counts a group, so the
   * rosters read are always the subject's.
   * See docs/spec/access-control.md § Who a grant reaches.
   */
  private async familiesConveying(
    grantee: EntityId | null,
    side: GrantSide,
    actions: DeepReadonly<GrantAction[]>,
    snapshot: AuthoritySnapshot,
  ): Promise<BaseId[]> {
    if (!grantee) return [];
    const families = new Set<BaseId>();
    for (const r of await snapshot.grants()) {
      const c = r.content as GrantContent;
      const family = familyConveying(c, actions);
      if (family === null || families.has(family)) continue;
      if (await grantCoversGrantee(c, grantee, { ...side, roles: snapshot.roles })) {
        families.add(family);
      }
    }
    return [...families];
  }

  /** The families the session's delegation lets the principal `verb` — see familiesDelegated(). */
  private async familiesDelegated(
    verb: RecordVerb,
    snapshot: AuthoritySnapshot,
  ): Promise<BaseId[]> {
    const delegation = await snapshot.delegation();
    return delegation ? familiesDelegated(delegation, verb) : [];
  }

  /**
   * What this request may do with `verb` — that verb's rules, built whole
   * even where a Record's own permissions would settle it, since every gate
   * asks one value at a flat cost. The principal's grants fence it; within,
   * the subject reaches what grants and permissions give it, an owner
   * subject everything. See docs/spec/access-control.md § Reach.
   */
  private async buildReach(verb: RecordVerb, snapshot: AuthoritySnapshot): Promise<Reach> {
    const { any, own, bit } = VERBS[verb];
    const reach: Reach = this.principalUnbounded
      ? {}
      : {
          fence: [
            ...new Set([
              ...(await this.familiesConveying(
                this.principalId,
                PRINCIPAL_SIDE,
                own ? [any, own] : [any],
                snapshot,
              )),
              ...(await this.familiesDelegated(verb, snapshot)),
            ]),
          ],
        };
    const subject = this.subjectId;
    if (subject === this.stack.ownerEntityId) return reach;

    const families = (action: GrantAction) =>
      this.familiesConveying(subject, SUBJECT_SIDE, [action], snapshot);
    const ownFamilies = own ? await families(own) : [];
    reach.within = {
      baseIds: await families(any),
      ...(subject !== null &&
        ownFamilies.length > 0 && {
          authored: { subjectIds: await this.authorsFor(subject, snapshot), baseIds: ownFamilies },
        }),
      permissions: bit ? await this.elementSets(bit, snapshot) : [],
    };
    return reach;
  }

  /**
   * The DIDs whose Records count as authored by `entityId` for an access
   * decision: its own and any it has succeeded, or none once it has itself
   * been succeeded. See docs/spec/access-control.md § Authorship follows a
   * succession.
   */
  private async authorsFor(entityId: EntityId, snapshot: AuthoritySnapshot): Promise<EntityId[]> {
    const successions = await snapshot.successions();
    if (successions.has(entityId)) return [];
    const succeeded = [...successions].filter(([, to]) => to === entityId).map(([from]) => from);
    return [entityId, ...succeeded];
  }

  /**
   * The permission elements carrying `bit` to the subject, as the sets a
   * Record must hold whole. A `read` stands alone, as does `anyone`; a
   * `write` stands beside one of its readCompanions().
   */
  private async elementSets(
    bit: 'read' | 'write',
    snapshot: AuthoritySnapshot,
  ): Promise<AuthorityAssociation[][]> {
    const grantees: Grantee[] = [];
    const subject = this.subjectId;
    if (subject !== null) {
      grantees.push({ kind: 'entity', entityId: subject });
      for (const [groupId, held] of await snapshot.roles()) {
        for (const role of ['member', 'admin'] as const) {
          if (roleSatisfies(held, role)) grantees.push({ kind: 'group', groupId, role });
        }
      }
    }
    const element = (label: 'read' | 'write', grantee: Grantee): AuthorityAssociation => ({
      kind: 'permission',
      label,
      grantee,
    });
    if (bit === 'read') return [[ANYONE], ...grantees.map((g) => [element('read', g)])];
    return grantees.flatMap((g) => readCompanions(g).map((c) => [element('write', g), c]));
  }

  /** Whether this request may `verb` the Record: its reach, asked of one Record. */
  async may(
    verb: RecordVerb,
    record: ReachedRecord,
    snapshot: AuthoritySnapshot,
  ): Promise<boolean> {
    return inReach(record, await snapshot.reach(verb));
  }

  /**
   * may() with the principal's fence set aside — whether the subject alone
   * reaches the Record, for a refusal that says which side lacked the verb.
   */
  async subjectMay(
    verb: RecordVerb,
    record: ReachedRecord,
    snapshot: AuthoritySnapshot,
  ): Promise<boolean> {
    const { within } = await snapshot.reach(verb);
    return inReach(record, within ? { within } : {});
  }

  canRead(record: ReachedRecord, snapshot: AuthoritySnapshot): Promise<boolean> {
    return this.may('read', record, snapshot);
  }

  /** Whether this request may create a Record of the type, asked of the Record it would make. */
  canCreate(typeId: TypeId, snapshot: AuthoritySnapshot): Promise<boolean> {
    return this.may('create', { typeId, createdBy: this.requester }, snapshot);
  }

  /**
   * How to refuse a record this request addressed by ID: a permission error
   * to a requester who can read it, the not-found answer to anyone else, so
   * `message` only reaches someone holding the record already. `_config` is
   * in every stack, so refusing it as forbidden confirms nothing.
   * See docs/spec/disclosure.md § Which refusal a Record answers with.
   */
  async denialFor(
    record: StackRecord,
    message: string,
    snapshot: AuthoritySnapshot,
  ): Promise<StackError> {
    if (record.id === SYSTEM_TYPES.CONFIG || (await this.canRead(record, snapshot))) {
      return new StackPermissionError(message);
    }
    return new StackNotFoundError(`Record not found: "${record.id}"`);
  }

  /**
   * `_group` records are managed, not merely written: only the owner or an
   * `admin` roster holder may mutate them — ordinary write permissions and
   * grants don't apply. Under delegation the subject must manage the Group
   * and the principal must be the owner: a roster entry, like a group
   * grant, never counts on the principal's side.
   * See docs/spec/access-control.md § Delegation: principal and subject.
   */
  async isGroupManager(record: GatedRecord, snapshot: AuthoritySnapshot): Promise<boolean> {
    if (!this.principalUnbounded || !this.subjectId) return false;
    if (this.subjectId === this.stack.ownerEntityId) return true;
    if (groupRoleFromAssociations(record.associations, this.subjectId) !== 'admin') return false;
    const { id, createdAt, associations } = record;
    if (id === undefined || createdAt === undefined) return true;
    const charter = (await snapshot.charters()).get(id);
    const roster = await rosterInForce(this.stack, copy({ id, createdAt, associations }), charter);
    return groupRoleFromAssociations(roster.value, this.subjectId) === 'admin';
  }

  /**
   * Why this request may not make `write` to a Group, or null when it may.
   * Whatever the Group's charter has a rule for takes that rule's approval,
   * which may let a member who is no admin through; everything else takes
   * isGroupManager(). The owner is held to neither.
   * See docs/spec/charters.md § Rules.
   */
  async groupWriteRefusal(
    record: StackRecord,
    { changes, other }: GroupWrite,
    snapshot: AuthoritySnapshot,
  ): Promise<string | null> {
    const subject = this.subjectId;
    const what = `Cannot change group "${record.id}"`;
    if (!this.principalUnbounded || !subject) return `${what}: only its admins can manage it`;
    if (subject === this.stack.ownerEntityId) return null;

    const charter = (await snapshot.charters()).get(record.id);
    const ruled = changes.filter((c) => charter?.content.rules.some((r) => r.action === c.action));
    const needsManager = other || changes.length === 0 || ruled.length < changes.length;
    if (needsManager && !(await this.isGroupManager(record, snapshot))) {
      return `${what}: only its admins can manage it`;
    }
    for (const change of ruled) {
      if (await isApproved(this.stack, record, charter!, change, subject)) continue;
      const whom = change.entityId === undefined ? '' : ` "${change.entityId}"`;
      return `${what}: its charter does not allow ${change.action}${whom} without more approval`;
    }
    return null;
  }

  /**
   * Whether this request passes `record`'s family fence: none for an
   * ordinary family, the owner acting alone for an `owner-alone` one, the
   * Group's managers for `_group`. Asked of the Record a create would make
   * as of a stored one. See docs/spec/access-control.md § Per-verb gates.
   */
  async passesWriterFence(record: GatedRecord, snapshot: AuthoritySnapshot): Promise<boolean> {
    switch (familyPolicy(record.typeId).writers) {
      case 'owner-alone':
        return this.ownerActingAlone;
      case 'group-managers':
        return this.isGroupManager(record, snapshot);
      case 'ordinary':
        return true;
    }
  }

  /**
   * Whether this request may reference `recordId` as a parent or target.
   * Missing and unreadable are both false, so this probes nothing. The
   * owner acting alone skips the lookup and leaves absence to `Stack`.
   * See docs/spec/access-control.md § Reference-creation gating.
   */
  async canReadReferent(recordId: string, snapshot: AuthoritySnapshot): Promise<boolean> {
    if (this.ownerActingAlone) return true;
    const record = await this.stack.get(recordId, { includeDeleted: true });
    if (!record) return false;
    return this.canRead(record, snapshot);
  }

  /**
   * Whether this request can read some record referencing `fileId`, other
   * than an `_attachment@1` record — otherwise one correct guess would
   * unlock unlimited further metadata records for the file.
   * See docs/spec/attachments.md § Creating `_attachment@1` records directly.
   */
  async hasReadableReference(fileId: string, snapshot: AuthoritySnapshot): Promise<boolean> {
    const reach = await snapshot.reach('read');
    const match = await findFirstMatch(
      (q) => this.queryReadable(splitQuery(q), reach),
      // Reach, not enumeration: a record readable by ID conveys the file it
      // references. See docs/spec/unlisted.md.
      { filter: { referencesFileId: fileId, includeUnlisted: true } },
      (record) => baseIdOf(record.typeId) !== SYSTEM_TYPES.ATTACHMENT,
    );
    return match !== undefined;
  }

  /**
   * Whether this request may reference or download `fileId` — the dual of
   * getAttachment()'s access rule. Nonexistent and inaccessible are
   * indistinguishable (both false), so no confirmation oracle for guessed
   * hashes. See docs/spec/access-control.md § Reference-creation gating.
   */
  async canAccessFile(fileId: string, snapshot: AuthoritySnapshot): Promise<boolean> {
    if (this.ownerActingAlone) return true;

    // Reaching a file through a record this request can read is already
    // fully intersected — the reach fences that record's own type, which
    // is the type the reference lives on.
    if (await this.hasReadableReference(fileId, snapshot)) return true;

    if (!this.subjectId) return false;

    // The remaining paths are authorship facts about the subject, so they
    // decide *which* files match — they are not themselves a grant, and the
    // principal still needs one of its own on the attachment type.
    const { fence } = await snapshot.reach('read');
    if (fence && !fence.includes(SYSTEM_TYPES.ATTACHMENT)) return false;

    if (this.subjectId === this.stack.ownerEntityId) return true;

    const uploaders = await this.authorsFor(this.subjectId, snapshot);
    if (uploaders.length === 0) return false;

    // `includeUnlisted`, as hasReadableReference() above: withholding a
    // record from enumeration decides nothing about what it conveys, and
    // the uploader clause does not lapse. See docs/spec/unlisted.md.
    return filtersContent(this.stack.capabilities)
      ? (
          await this.stack.query({
            filter: {
              typeId: `${SYSTEM_TYPES.ATTACHMENT}@1`,
              createdBy: { subjectId: uploaders },
              content: { fileId },
              includeUnlisted: true,
            },
            limit: 1,
          })
        ).records.length > 0
      : (
          await queryAllPages((q) => this.stack.query(q), {
            filter: {
              typeId: `${SYSTEM_TYPES.ATTACHMENT}@1`,
              createdBy: { subjectId: uploaders },
              includeUnlisted: true,
            },
          })
        ).some((r) => (r.content as AttachmentContent).fileId === fileId);
  }

  /**
   * Whether this request is an installed app, acting as itself, migrating
   * `record` within families its one live install claims, to a version the
   * owner approved, holding `update-any` on each directly.
   * See docs/spec/apps.md § Migrating an installed app's types.
   */
  async installMayMigrate(
    record: StackRecord,
    toTypeId: TypeId,
    snapshot: AuthoritySnapshot,
  ): Promise<boolean> {
    const principal = this.principalId;
    if (!principal || this.delegated) return false;
    const families = new Set([baseIdOf(record.typeId), baseIdOf(toTypeId)]);

    const installs = await loadInstallRecords(this.stack);
    let install: (StackRecord & { content: InstallContent }) | undefined;
    for (const family of families) {
      const claimants = installs.filter((r) => claimedFamilies(r.content).has(family));
      if (claimants.length !== 1) return false;
      if (familyStanding(family, claimants[0]!.content.appId) !== 'own') return false;
      if (install && install.id !== claimants[0]!.id) return false;
      install = claimants[0];
    }
    if (!install || install.deletedAt) return false;
    if (!Array.isArray(install.content.defines) || !install.content.defines.includes(toTypeId)) {
      return false;
    }

    let linked = false;
    for (const cardId of linkedIds(install, INSTALL_APP_LABEL)) {
      const card = await this.stack.get(cardId);
      if (card && baseIdOf(card.typeId) === SYSTEM_TYPES.APP) {
        if ((card.content as AppContent).did === principal) linked = true;
      }
    }
    if (!linked) return false;

    // Grants naming the app itself: an install reaches only families the
    // owner named it to, whoever else holds them.
    const held = await this.familiesConveying(principal, PRINCIPAL_SIDE, ['update-any'], snapshot);
    return [...families].every((family) => held.includes(family));
  }

  /** Names of the type's top-level file-ref fields — the content-reference half of referencesFileId matching. */
  async fileRefFieldNames(typeId: TypeId): Promise<string[]> {
    const type = await this.stack.getType(typeId);
    return type ? fileRefFields(type.schema) : [];
  }

  /**
   * Whether one identity, on its own, may decide who else reaches `record`
   * — the owner-or-creator rule a reshare enforces, asked of one
   * side at a time. See
   * docs/spec/access-control.md § Delegation: principal and subject.
   */
  private async mayReshare(
    entityId: EntityId | null,
    record: ReachedRecord,
    snapshot: AuthoritySnapshot,
  ): Promise<boolean> {
    if (!entityId) return false;
    if (entityId === this.stack.ownerEntityId) return true;
    const author = record.createdBy?.subjectId;
    return author !== undefined && (await this.authorsFor(entityId, snapshot)).includes(author);
  }

  /**
   * Whether this request may decide who else reaches `record`: management
   * for a `_group`, so a demoted creator keeps no side door; otherwise the
   * owner-or-author rule, asked of both sides of a delegation, of a record
   * the request can read. Asked of a create's Record before it exists too.
   * See docs/spec/access-control.md § Write implies read.
   */
  async canReshare(record: GatedRecord, snapshot: AuthoritySnapshot): Promise<boolean> {
    if (familyPolicy(record.typeId).writers === 'group-managers') {
      return this.isGroupManager(record, snapshot);
    }
    if (!(await this.mayReshare(this.principalId, record, snapshot))) return false;
    if (this.delegated && !(await this.mayReshare(this.subjectId, record, snapshot))) return false;
    return this.canRead(record, snapshot);
  }
}
