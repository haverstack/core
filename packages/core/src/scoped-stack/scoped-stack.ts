/**
 * ScopedStack — the permission-enforcing view
 * -------------------------------------------------------
 * A `Stack` answers every question; a `ScopedStack` answers only the ones a
 * particular requester is entitled to. It wraps a Stack rather than an
 * adapter, so every invariant the Stack layer holds is already in force by
 * the time a check here runs, and the gates below only ever narrow.
 *
 * Two identities, one rule: **the principal governs authority, the subject
 * governs attribution.** Both are DIDs and both are often equal, which is
 * what makes them easy to confuse — so the split is stated on every gate
 * that depends on it. Grant lookup and the privilege-bearing gates no grant
 * reaches (resharing, group management, purge, widening access at create
 * time) key on the principal; authorship, `-own` matching, record-level
 * permissions and "files I uploaded" key on the subject. Unconditional
 * owner access splits the same way: an owner subject passes every
 * permission check, an owner principal is not bounded by grants, and under
 * delegation both halves apply. The questions those gates ask are
 * ScopeAuthority's, in authority.ts; this module turns their answers into
 * refusals.
 *
 * Also holds the feed side of the same rule: a subscription's deliveries
 * ask the same read reach a get() does, so a feed can never disagree with
 * a read about what a session sees.
 *
 * See docs/spec/access-control.md and docs/spec/events.md § Permission scoping.
 */

import { baseIdOf } from '../schema.js';
import { rosterWrite } from '../charters.js';
import type { GroupWrite } from '../charters.js';
import { createAssociations } from '../access.js';
import { validatePatchValues } from '../validate.js';
import { ChangeEmitter, assertSinceUsable } from '../stack/changes.js';
import { SYSTEM_TYPES } from '../types/index.js';
import type {
  Actor,
  ActorOptions,
  AppContent,
  AppId,
  Association,
  AssociationEdit,
  AttachmentContent,
  AuthorityAssociation,
  BlobInfo,
  BlobsQuery,
  DataAssociation,
  DeepReadonly,
  EntityId,
  FileId,
  GovernanceLogPage,
  GovernanceLogQuery,
  IfVersionOptions,
  JournalQuery,
  PutAttachmentOptions,
  QueryResult,
  Reach,
  RecordChange,
  RecordId,
  RecordJournalEntry,
  RecordVerb,
  RecordVersion,
  StackAdapter,
  StackCapabilities,
  StackQuery,
  StackRecord,
  StackType,
  SubscribeOptions,
  SuccessionContent,
  TypeId,
  TypeSchema,
  Unsubscribe,
  VerifiedRecordDelegation,
  VersionsQuery,
} from '../types/index.js';
import {
  DelegationRefusedError,
  StackNotFoundError,
  StackPermissionError,
  StackValidationError,
  softDeletedRefusal,
} from '../errors.js';
import { assertAssociationEdits } from '../associations/validation.js';
import { addsOf, applyAssociationEdits, associationEqual } from '../associations/identity.js';
import {
  assertQueryCapabilities,
  assertValidBaseIdFilter,
  splitQuery,
} from '../query-validation.js';
import type { SplitQuery } from '../query-validation.js';
import { checkFamily, storedVersionDiffers, EXPECTATION } from '../stack/expectation.js';
import type { ExpectationOptions } from '../stack/expectation.js';
import { WRITE_GATE } from '../stack/write-gate.js';
import { assertAttachmentSize } from '../stack/limits.js';
import { validateIdTimestampSkew, validateRecordId } from '../stack/record-id.js';
import {
  assertValidGovernanceLogQuery,
  loadGovernanceLog,
  membershipOf,
  noRosterRefusal,
  pageOf,
} from '../stack/governance-log.js';
import { findAppCardByDid, lookupEntityByDid } from '../stack/reads.js';
import { presentDeleted, withoutAuthorityChanges } from '../record-changes.js';
import type { ContentOf, TypeHandle } from '../type-handle.js';
import { createCollection } from '../collection.js';
import type { Collection } from '../collection.js';
import type { MigrationRegistry } from '../stack/migrations.js';
import { uploadContent } from '../stack/attachments.js';
import {
  assertAssociationSet,
  assertContentPatch,
  assertParentArgument,
  assertUnlistedArgument,
} from '../stack/arguments.js';
// Type-only: a ScopedStack never constructs a Stack, so nothing here
// closes a runtime cycle with stack.ts, which does construct a ScopedStack.
import type { Stack } from '../stack/stack.js';
import { isPlanEmpty } from '../install.js';
import type { AppManifest, InstallRequestResult } from '../install.js';
import { ScopeAuthority } from './authority.js';
import { familyPolicy, ownerFieldRefusal } from './family-policy.js';
import { ScopedSubscription } from './subscription.js';
import type { AuthoritySnapshot } from './authority-snapshot.js';
import type {
  BackdatableCreateRecordOptions,
  CollectAttachmentGarbageOptions,
  CollectAttachmentGarbageResult,
  DefineTypeOptions,
  DeleteRecordOptions,
  DeleteResult,
  GetRecordOptions,
  StackClient,
} from '../stack/client.js';

/**
 * Held by Stack alone: the index re-exports ScopedStack but not this, so
 * asEntity()/asActor() stay the only way to one, and the actor
 * normalization and open-check they run can't be skipped.
 */
export const scopeToken: unique symbol = Symbol('ScopedStack');

/** Everything a ScopedStack borrows from the Stack that scoped it. */
export type ScopedStackInit = {
  stack: Stack;
  principalId: EntityId | null;
  subjectId: EntityId | null;
  /** Reads the session's delegation chain, or null when it carries none — see Stack.asActor(). */
  delegation: (() => Promise<VerifiedRecordDelegation>) | null;
  idTimestampSkewMs: number | null;
  /**
   * Bytes-storage primitive for putAttachment(), which composes bytes with
   * its own create() so the record carries the subject and principal as
   * `createdBy` — neither of which the adapter-level atomic capability takes.
   */
  adapter: StackAdapter;
  /** The stack's own unfiltered stream, which subscribe() narrows. */
  changes: ChangeEmitter;
  assertOpen: () => void;
  /** The app's migrations, which collection() migrates records through. */
  migrations: MigrationRegistry;
  /** Stack.succeed() for the session presenting the chain. */
  succeed: (
    chain: DeepReadonly<Uint8Array[]>,
    holder: Actor,
  ) => Promise<StackRecord & { content: SuccessionContent }>;
  /** Stack.query() within a reach over type families — see query(). */
  queryReadable: (
    split: DeepReadonly<SplitQuery>,
    reach: DeepReadonly<Reach>,
  ) => Promise<QueryResult>;
};

/**
 * A permission-enforcing view of a Stack for one (principal, subject) pair,
 * obtained via `stack.asEntity()` or `stack.asActor()`. A record the request
 * cannot read answers exactly as a missing one does.
 * See docs/spec/disclosure.md § Which refusal a Record answers with.
 */
export class ScopedStack implements StackClient {
  readonly #authority: ScopeAuthority;
  private readonly stack: Stack;
  private readonly idTimestampSkewMs: number | null;
  private readonly adapter: StackAdapter;
  private readonly changes: ChangeEmitter;
  private readonly assertStackOpen: () => void;
  private readonly migrations: MigrationRegistry;
  private readonly succeedAs: ScopedStackInit['succeed'];
  private readonly queryReadable: ScopedStackInit['queryReadable'];
  // Assigned only when the Stack has the method, so its absence carries
  // through. See docs/spec/adapters.md § Adapter capabilities.
  declare readonly listBlobs?: (query?: DeepReadonly<BlobsQuery>) => Promise<BlobInfo[]>;
  declare readonly head?: () => Promise<string>;

  /** Not callable from outside the package — see ScopedStackInit. */
  constructor(token: typeof scopeToken, init: ScopedStackInit) {
    if (token !== scopeToken) {
      throw new TypeError('A ScopedStack is obtained through Stack.asEntity() or Stack.asActor()');
    }
    this.stack = init.stack;
    this.#authority = new ScopeAuthority(
      init.stack,
      init.principalId,
      init.subjectId,
      init.delegation,
      init.queryReadable,
    );
    this.idTimestampSkewMs = init.idTimestampSkewMs;
    this.adapter = init.adapter;
    this.changes = init.changes;
    this.assertStackOpen = init.assertOpen;
    this.migrations = init.migrations;
    this.succeedAs = init.succeed;
    this.queryReadable = init.queryReadable;
    if (init.stack.listBlobs) {
      this.listBlobs = async (query) => {
        await this.#begin();
        this.requireOwnerActingAlone('Only the stack owner can list blobs');
        return this.stack.listBlobs!(query);
      };
    }
    if (init.stack.head) {
      this.head = async () => {
        await this.#begin();
        this.requireOwnerActingAlone("Only the stack owner can read the stack's head");
        return this.stack.head!();
      };
    }
  }

  collection<S extends DeepReadonly<TypeSchema>>(handle: TypeHandle<S>): Collection<ContentOf<S>> {
    this.assertStackOpen();
    return createCollection(this, this.migrations, handle, () => this.stack.listTypes());
  }

  /**
   * The identity whose authority this view acts with; `null` when
   * anonymous. See docs/spec/access-control.md § Delegation: principal and subject.
   */
  get principalId(): EntityId | null {
    return this.#authority.principalId;
  }

  /**
   * The identity this view acts for and attributes writes to; `null` when
   * anonymous. Equal to `principalId` unless an app is acting for a user.
   */
  get subjectId(): EntityId | null {
    return this.#authority.subjectId;
  }

  /**
   * Whether this view is the stack owner acting as itself — core's answer,
   * for a server that must act on it, as in dropping a create body's clock
   * fields. See docs/spec/access-control.md § Serving requests.
   */
  get ownerActingAlone(): boolean {
    return this.#authority.ownerActingAlone;
  }

  get capabilities(): StackCapabilities {
    return this.stack.capabilities;
  }

  private get actor(): ActorOptions {
    // The key is always present, so spreading this last overrides anything
    // a caller passed: a scoped requester names itself by making the
    // request, never by describing itself in the options.
    return { actor: this.#authority.requester };
  }

  /** Refuse a create outside this request's reach — see ScopeAuthority.canCreate(). */
  private async requireCreateGrant(typeId: TypeId, snapshot: AuthoritySnapshot): Promise<void> {
    if (!(await this.#authority.canCreate(typeId, snapshot))) {
      throw new StackPermissionError(`No create grant for type "${typeId}"`);
    }
  }

  /**
   * The authority one operation acts with, taken as it begins. A delegated
   * session's chain is checked here, before any standing is asked, so every
   * verb refuses one that no longer holds with the same 401. See
   * docs/spec/access-control.md § Signed delegations.
   */
  async #begin(): Promise<AuthoritySnapshot> {
    this.assertStackOpen();
    const snapshot = this.#authority.snapshot();
    await snapshot.delegationHolding();
    return snapshot;
  }

  /** Refuse anything but a key acting as itself, and name it — see ScopeAuthority.actingAlone. */
  private requireActingAlone(message: string): EntityId {
    if (!this.#authority.actingAlone) throw new StackPermissionError(message);
    return this.#authority.principalId!;
  }

  /** Refuse anything but the owner acting as itself — see ScopeAuthority.ownerActingAlone. */
  private requireOwnerActingAlone(message: string): void {
    if (!this.#authority.ownerActingAlone) throw new StackPermissionError(message);
  }

  /**
   * Fetch a record the subject can reach and the principal holds `update` on
   * (via permissions or an update grant), or throw. `mutating: false` marks
   * the history readers, which borrow this gate without changing anything —
   * the one way through it a `_grant` Record stays open to.
   */
  private async requireUpdatable(
    id: string,
    opts: { mutating?: boolean; expect?: ExpectationOptions },
    snapshot: AuthoritySnapshot,
  ): Promise<StackRecord> {
    // The `_grant` write fence applies to mutating callers only: reading a
    // grant Record's history is not the escalation that fence exists to stop.
    return this.requireVerb(
      id,
      'update',
      { fenceGrantRecord: opts.mutating ?? true, expect: opts.expect },
      snapshot,
    );
  }

  /**
   * The write gate both requireUpdatable() and requireDeletable() are: the
   * subject can reach the record (record-level permission or a grant) and
   * the principal holds the same verb, intersected — or, for a `_group`, the
   * stricter management rule that no grant reaches.
   * See docs/spec/access-control.md § Delegation: principal and subject.
   */
  private async requireVerb(
    id: string,
    verb: RecordVerb,
    opts: { fenceGrantRecord: boolean; expect?: ExpectationOptions; groupWrite?: GroupWrite },
    snapshot: AuthoritySnapshot,
  ): Promise<StackRecord> {
    const record = await this.stack.get(id, { includeDeleted: true });
    if (!record) throw new StackNotFoundError(`Record not found: "${id}"`);
    // Ahead of the gate, so another family's record is not found whatever
    // this requester may do to it — the answer a collection's get() gives.
    checkFamily(record, opts.expect);
    await this.gateVerb(record, verb, opts.fenceGrantRecord, snapshot, opts.groupWrite);
    return record;
  }

  /**
   * requireVerb()'s gate, asked of a record already found in its family.
   * `groupWrite` is what the write does if the record is a `_group`, given
   * by the verbs a charter can put to a rule.
   */
  private async gateVerb(
    record: StackRecord,
    verb: RecordVerb,
    fenceGrantRecord: boolean,
    snapshot: AuthoritySnapshot,
    groupWrite?: GroupWrite,
  ): Promise<void> {
    const { id } = record;
    const { writers } = familyPolicy(record.typeId);
    if (writers === 'group-managers' && groupWrite) {
      const refusal = await this.#authority.groupWriteRefusal(record, groupWrite, snapshot);
      if (refusal) throw await this.#authority.denialFor(record, refusal, snapshot);
      return;
    }
    // The owner-alone fence is on writes only: reading how a grant came to
    // be is not the escalation it exists to stop.
    if (fenceGrantRecord || writers !== 'owner-alone') {
      await this.requireFamilyWriter(record, snapshot);
    }
    // Management replaces the write bit and grants for a Group.
    if (writers === 'group-managers') return;
    if (await this.#authority.may(verb, record, snapshot)) return;
    const what = `Cannot ${verb} "${id}" (${record.typeId})`;
    throw await this.#authority.denialFor(
      record,
      (await this.#authority.subjectMay(verb, record, snapshot))
        ? `${what}: the app acting for this entity holds no ${verb} grant`
        : `${what}: requires ${verb}-own or ${verb}-any`,
      snapshot,
    );
  }

  /**
   * Fetch a record the subject can reach and the principal holds `delete` on
   * (via permissions or a delete grant), or throw.
   */
  private requireDeletable(
    id: string,
    action: 'delete' | 'undelete',
    expect: ExpectationOptions,
    snapshot: AuthoritySnapshot,
  ): Promise<StackRecord> {
    const groupWrite = { changes: [{ action }], other: false };
    // No soft-delete refusal: undelete() shares this gate, and a tombstone
    // is exactly what it addresses.
    return this.requireVerb(id, 'delete', { fenceGrantRecord: true, expect, groupWrite }, snapshot);
  }

  /**
   * Gates file-ref content fields on file access, mirroring the
   * attachment-association gate — a file-ref field conveys attachment
   * access exactly like an `attachment` association. Only fields present
   * in `content` are checked (a content patch is a merge patch; untouched fields
   * carry no new reference).
   */
  private async requireFileRefAccess(
    typeId: TypeId,
    content: Record<string, unknown | null>,
    snapshot: AuthoritySnapshot,
  ): Promise<void> {
    for (const field of await this.#authority.fileRefFieldNames(typeId)) {
      const value = content[field];
      if (typeof value !== 'string') continue;
      if (!(await this.#authority.canAccessFile(value, snapshot))) {
        throw new StackPermissionError(
          `Cannot reference file "${value}" in field "${field}": it does not exist or you cannot read it`,
        );
      }
    }
  }

  /**
   * Reference-creation gate for one association: file access for an
   * `attachment`, read access for a `relationship` to a record in this
   * stack. Other targets convey nothing, and a `_group` roster has the
   * stricter management gate. See docs/spec/access-control.md
   * § Reference-creation gating.
   */
  private async requireAssociationAccess(
    typeId: TypeId,
    association: Association,
    snapshot: AuthoritySnapshot,
  ): Promise<void> {
    if (association.kind === 'attachment') {
      if (!(await this.#authority.canAccessFile(association.fileId, snapshot))) {
        throw new StackPermissionError(
          `Cannot reference file "${association.fileId}": it does not exist or you cannot read it`,
        );
      }
    } else if (association.kind === 'relationship' && !familyPolicy(typeId).rosterAssociations) {
      const { target } = association;
      // `stackUrl` is tested for a value, not for presence: absent and
      // empty are one target — storage, targetEqual() and the filter all
      // read them as this stack — so a check on presence alone would
      // leave one spelling of a local Record ungated.
      if (target.kind !== 'record' || target.stackUrl) return;
      if (!(await this.#authority.canReadReferent(target.recordId, snapshot))) {
        throw new StackPermissionError(
          `Cannot reference record "${target.recordId}": it does not exist or you cannot read it`,
        );
      }
    }
  }

  /**
   * Create a record on behalf of the subject, stamped with the requester as
   * `createdBy`. Every option that could widen reach or forge a position is
   * refused rather than dropped, so an app never believes it published
   * something it didn't. See docs/spec/data-model.md § Backdating on import.
   */
  async create<T extends Record<string, unknown> = Record<string, unknown>>(
    typeId: TypeId,
    content: DeepReadonly<T>,
    opts: DeepReadonly<BackdatableCreateRecordOptions> = {},
  ): Promise<StackRecord & { content: T }> {
    const snapshot = await this.#begin();
    const principal = this.#authority.principalId;
    if (!principal) throw new StackPermissionError('Anonymous requesters cannot create records');
    // A grantee is exactly the untrusted actor the `id` skew check below
    // exists to stop from forging a sort position, and a delegated app
    // acting for the owner inherits none of the owner's extra trust. Asked
    // value-wise, since an `undefined` carries no date and Stack.create()
    // reads it as absent.
    if (
      (opts.createdAt !== undefined || opts.updatedAt !== undefined) &&
      !this.#authority.ownerActingAlone
    ) {
      throw new StackPermissionError(
        'createdAt/updatedAt can only be set by the stack owner acting alone; a grantee or delegated create always stamps the current time.',
      );
    }
    await this.requireCreateGrant(typeId, snapshot);
    // The exemption is the owner's own, so delegation doesn't carry it: an
    // owner principal acting for someone else would otherwise let that
    // subject name any fileId and reach the bytes through the uploader
    // clause, which matches on the subject this create stamps.
    const namesFile = familyPolicy(typeId).createNamesFile;
    if (!this.#authority.ownerActingAlone && namesFile !== undefined) {
      const fileId = (content as Record<string, unknown>)[namesFile];
      if (
        typeof fileId !== 'string' ||
        !(await this.#authority.hasReadableReference(fileId, snapshot))
      ) {
        throw new StackPermissionError(
          `Cannot reference file "${String(fileId)}": it does not exist or you cannot read it`,
        );
      }
    }
    await this.requireAuthorityAtCreate(typeId, opts, snapshot);
    this.requireOwnerFields(typeId, undefined, content);
    await this.requireAppIdMatchesPrincipal(opts.appId);
    if (opts.id !== undefined) {
      validateRecordId(opts.id);
      // A backdated create — the owner's alone, checked above — has its id
      // checked against `createdAt` by Stack.create() instead of against now.
      // See docs/spec/data-model.md § Record IDs.
      if (opts.createdAt === undefined) {
        validateIdTimestampSkew(opts.id, this.idTimestampSkewMs, Date.now(), 'the current time');
      }
    }
    if (
      opts.parentId !== undefined &&
      !(await this.#authority.canReadReferent(opts.parentId, snapshot))
    ) {
      throw new StackPermissionError(
        `Cannot reference record "${opts.parentId}" as parent: it does not exist or you cannot read it`,
      );
    }
    for (const assoc of opts.associations ?? []) {
      await this.requireAssociationAccess(typeId, assoc, snapshot);
    }
    await this.requireFileRefAccess(typeId, content, snapshot);
    return this.stack.create(typeId, content, {
      ...opts,
      createdBy: this.#authority.requester,
    });
  }

  /**
   * How a Record reaches this requester: a soft-deleted one as its
   * tombstone, except to the owner acting alone, who holds the unscoped
   * Stack's standing. Every read, a soft delete's answer and the feed use
   * it. See docs/spec/versioning.md § The tombstone is literal.
   */
  private present(record: StackRecord): StackRecord {
    return this.#authority.ownerActingAlone ? record : presentDeleted(record);
  }

  /**
   * A record this request may read, or null. Never throws
   * StackPermissionError: an unreadable record answers exactly as a missing
   * one does, so a caller learns only what it may read.
   * See docs/spec/disclosure.md § Which refusal a Record answers with.
   */
  async get(id: RecordId, opts: DeepReadonly<GetRecordOptions> = {}): Promise<StackRecord | null> {
    const snapshot = await this.#begin();
    const record = await this.stack.get(id, opts);
    if (!record) return null;
    if (!(await this.#authority.canRead(record, snapshot))) return null;
    return this.present(record);
  }

  /**
   * The card is found as stored, then gated and presented as get() does:
   * matching it after presentation would look for a `did` in a tombstone's
   * emptied content. This answers a question the caller asks on its own
   * behalf, so unlisted cards count only for the owner acting alone. See
   * docs/spec/identity.md § DID bindings.
   */
  async getEntityByDid(did: EntityId): Promise<StackRecord | null> {
    const snapshot = await this.#begin();
    const card = await lookupEntityByDid(this.stack, did, this.#authority.ownerActingAlone);
    if (!card) return null;
    if (!(await this.#authority.canRead(card, snapshot))) return null;
    return this.present(card);
  }

  /** getEntityByDid() for the owner, gated by it. */
  async getOwnerEntity(): Promise<StackRecord | null> {
    return this.getEntityByDid(this.stack.ownerEntityId);
  }

  /**
   * The designation is read unscoped, since a requester has no business
   * reading `_config`; the Record it names is gated and presented as get()
   * does. See docs/spec/identity.md § Finding the roster.
   */
  async getStackRoster(): Promise<StackRecord | null> {
    const snapshot = await this.#begin();
    const roster = await this.stack.getStackRoster();
    if (!roster) return null;
    if (!(await this.#authority.canRead(roster, snapshot))) return null;
    return this.present(roster);
  }

  /**
   * Its holder's to present, as any chain is: the session's subject has to
   * be the chain's audience, and no other standing is asked, the owner's
   * included. See docs/spec/identity.md § Succession.
   */
  async succeed(
    chain: DeepReadonly<Uint8Array[]>,
  ): Promise<StackRecord & { content: SuccessionContent }> {
    await this.#begin();
    const holder = this.#authority.requester;
    if (!holder) {
      throw new DelegationRefusedError('A succession is presented by the identity it names.');
    }
    return this.succeedAs(chain, holder);
  }

  /**
   * Read by whoever may read the old DID's card: `_succession` can't be
   * granted, and who follows an identity is part of what the card says of it.
   * See docs/spec/identity.md § Following an old DID.
   */
  async getSuccession(did: EntityId): Promise<{ from: EntityId; to: EntityId } | null> {
    return (await this.getEntityByDid(did)) ? this.stack.getSuccession(did) : null;
  }

  /**
   * Query records, among those this request can read: the adapter matches
   * the request's read reach as one more condition of the query, so a page,
   * its cursor and whether one comes back are decided among readable
   * Records alone. See docs/spec/disclosure.md § What a query reveals.
   */
  async query(query: DeepReadonly<StackQuery> = {}): Promise<QueryResult> {
    const snapshot = await this.#begin();
    const split = splitQuery(query);
    assertQueryCapabilities(split.query, this.stack.capabilities);
    if (query.filter?.includeUnlisted && !this.#authority.ownerActingAlone) {
      throw new StackPermissionError('includeUnlisted is owner-only');
    }
    const reach = await snapshot.reach('read');
    const page = await this.queryReadable(split, reach);
    // Presented here as well as in get(), or `includeDeleted` would be a
    // strictly better read channel than the fetch-by-ID it is supposed to
    // match.
    return { records: page.records.map((r) => this.present(r)), cursor: page.cursor };
  }

  /**
   * Patch content on behalf of the subject, on the write gate, plus the
   * gates a content value can carry: a card's binding fields and the files
   * a `file-ref` field names. See docs/spec/access-control.md § Per-verb gates.
   */
  async patchContent(
    id: RecordId,
    patch: DeepReadonly<Record<string, unknown | null>>,
    opts: DeepReadonly<IfVersionOptions & ExpectationOptions> = {},
  ): Promise<StackRecord> {
    const snapshot = await this.#begin();
    // Every argument check sits ahead of the gate, here and in each write
    // verb below, so a malformed call earns one refusal from every requester.
    assertContentPatch(patch);
    const patchErrors = validatePatchValues(patch);
    if (patchErrors.length > 0) throw new StackValidationError(patchErrors);
    const record = await this.requireUpdatable(id, { expect: opts }, snapshot);

    // A patch for another version is refused by `Stack`, which owes the
    // tombstone and `ifVersion` refusals first; the content gates would read
    // a stored Type it was not written for. Pinned to this read, `Stack`
    // cannot find a record the patch lands on.
    const mismatched = storedVersionDiffers(record, opts, true);
    if (!mismatched) {
      // Value-wise, not presence-wise: a client that reads a card, edits
      // its `name` and sends the whole content object back is not setting
      // the binding it round-trips, and `name` is writable by record-level
      // permission.
      const content = record.content as Record<string, unknown>;
      this.requireOwnerFields(record.typeId, content, { ...content, ...patch });
      await this.requireFileRefAccess(record.typeId, patch, snapshot);
    }

    const ifVersion = mismatched ? (opts.ifVersion ?? record.version) : opts.ifVersion;
    return this.stack.patchContent(id, patch, { ...opts, ifVersion, ...this.actor });
  }

  /**
   * The write gate, plus read access to the destination: a container is a
   * reference the requester has to be allowed to create.
   */
  async setParent(
    id: RecordId,
    parentId: RecordId | null,
    opts: DeepReadonly<IfVersionOptions & ExpectationOptions> = {},
  ): Promise<StackRecord> {
    const snapshot = await this.#begin();
    assertParentArgument(parentId);
    const record = await this.requireUpdatable(id, { expect: opts }, snapshot);
    if (
      typeof parentId === 'string' &&
      parentId !== (record.parentId ?? null) &&
      !(await this.#authority.canReadReferent(parentId, snapshot))
    ) {
      throw new StackPermissionError(
        `Cannot reference record "${parentId}" as parent: it does not exist or you cannot read it`,
      );
    }
    return this.stack.setParent(id, parentId, { ...opts, ...this.actor });
  }

  /**
   * Listing decides who can enumerate a record, so it carries the reshare
   * gate rather than the write bit. See docs/spec/unlisted.md.
   */
  async setUnlisted(
    id: RecordId,
    unlisted: boolean,
    opts: DeepReadonly<IfVersionOptions & ExpectationOptions> = {},
  ): Promise<StackRecord> {
    const snapshot = await this.#begin();
    assertUnlistedArgument(unlisted);
    await this.requireReshareable(id, opts, snapshot);
    return this.stack.setUnlisted(id, unlisted, { ...opts, ...this.actor });
  }

  /**
   * The write gate, plus the reference gate on each add new to the record:
   * a remove, or an add of an identity already held, names a reference the
   * record carries, so it is gated by the write bit alone.
   */
  async editAssociations(
    id: RecordId,
    edits: DeepReadonly<AssociationEdit[]>,
    opts: DeepReadonly<IfVersionOptions & ExpectationOptions> = {},
  ): Promise<StackRecord> {
    const snapshot = await this.#begin();
    assertAssociationEdits(edits, 'editAssociations()', 'data');
    return this.stack.editAssociations(id, edits, {
      ...opts,
      ...this.actor,
      [WRITE_GATE]: (record) => {
        const next = applyAssociationEdits(record.associations ?? [], edits) as DataAssociation[];
        return this.gateAssociationWrite(record, addsOf(edits), next, snapshot);
      },
    });
  }

  /** editAssociations()'s gates, with every element new to the set an add. */
  async setAssociations(
    id: RecordId,
    associations: DeepReadonly<DataAssociation[]>,
    opts: DeepReadonly<IfVersionOptions & ExpectationOptions> = {},
  ): Promise<StackRecord> {
    const snapshot = await this.#begin();
    assertAssociationSet(associations, 'associations');
    return this.stack.setAssociations(id, associations, {
      ...opts,
      ...this.actor,
      [WRITE_GATE]: (record) =>
        this.gateAssociationWrite(record, associations, associations, snapshot),
    });
  }

  /**
   * The write gate, then the reference gate over the elements a write adds,
   * asked against the stored set so an association the record already
   * carries is not re-gated. `Stack` asks it of each read it writes from,
   * so a retried write is gated on the set it lands on.
   */
  private async gateAssociationWrite(
    record: StackRecord,
    added: DeepReadonly<Association[]>,
    next: DeepReadonly<DataAssociation[]>,
    snapshot: AuthoritySnapshot,
  ): Promise<void> {
    const groupWrite = rosterWrite(record.associations ?? [], next);
    await this.gateVerb(record, 'update', true, snapshot, groupWrite);
    for (const association of added) {
      if ((record.associations ?? []).some((a) => associationEqual(a, association))) continue;
      await this.requireAssociationAccess(record.typeId, association, snapshot);
    }
  }

  /**
   * Extend or withdraw who reaches a record, on the reshare gate. The write
   * bit does not confer it, or a write-holder could decide who else reaches
   * the record. See docs/spec/access-control.md § Record-level permissions.
   */
  async editAccess(
    id: RecordId,
    edits: DeepReadonly<AssociationEdit[]>,
    opts: DeepReadonly<IfVersionOptions & ExpectationOptions> = {},
  ): Promise<StackRecord> {
    const snapshot = await this.#begin();
    assertAssociationEdits(edits, 'editAccess()', 'authority');
    return this.stack.editAccess(id, edits, {
      ...opts,
      ...this.actor,
      [WRITE_GATE]: (record) => this.gateReshare(record, snapshot),
    });
  }

  /** See editAccess() — the same gate. */
  async setAccess(
    id: RecordId,
    permissions: DeepReadonly<AuthorityAssociation[]>,
    opts: DeepReadonly<IfVersionOptions & ExpectationOptions> = {},
  ): Promise<StackRecord> {
    const snapshot = await this.#begin();
    assertAssociationSet(permissions, 'permissions');
    return this.stack.setAccess(id, permissions, {
      ...opts,
      ...this.actor,
      [WRITE_GATE]: (record) => this.gateReshare(record, snapshot),
    });
  }

  /**
   * The record, having established that this request may decide who else
   * reaches it — the owner-or-creator rule, asked of both sides of a
   * delegation, or a Group's admin rule for a `_group`. The gate the access
   * and listing verbs carry, which the write bit deliberately does not confer.
   */
  private async requireReshareable(
    id: string,
    expect: ExpectationOptions,
    snapshot: AuthoritySnapshot,
  ): Promise<StackRecord> {
    const record = await this.stack.get(id, { includeDeleted: true });
    if (!record) throw new StackNotFoundError(`Record not found: "${id}"`);
    checkFamily(record, expect);
    await this.gateReshare(record, snapshot);
    return record;
  }

  /**
   * Authority a create writes — a Group's roster, the Record's permissions
   * and listing — gated as a later write of it would be, asked of the
   * Record the create would make. That Record carries none of the authority
   * being written, so no call can satisfy its own gate.
   * See docs/spec/access-control.md § Write implies read.
   */
  private async requireAuthorityAtCreate(
    typeId: TypeId,
    opts: DeepReadonly<Pick<BackdatableCreateRecordOptions, 'permissions' | 'unlisted'>>,
    snapshot: AuthoritySnapshot,
  ): Promise<void> {
    const createdBy = this.#authority.requester;
    const record = {
      typeId,
      createdBy,
      associations: createAssociations(typeId, undefined, createdBy, this.stack.ownerEntityId),
    };
    if (!(await this.#authority.passesWriterFence(record, snapshot))) {
      throw new StackPermissionError(writerFenceRefusal(typeId));
    }
    if (
      (opts.permissions?.length || opts.unlisted) &&
      !(await this.#authority.canReshare(record, snapshot))
    ) {
      throw new StackPermissionError(
        `Cannot set permissions or listing on a new ${typeId} record: only its author or the stack owner can decide who else reaches it`,
      );
    }
  }

  /** requireReshareable()'s gate, asked of a record already found in its family. */
  private async gateReshare(record: StackRecord, snapshot: AuthoritySnapshot): Promise<void> {
    await this.requireFamilyWriter(record, snapshot);
    if (!(await this.#authority.canReshare(record, snapshot))) {
      throw await this.#authority.denialFor(
        record,
        `Cannot change permissions on "${record.id}": only its author or the stack owner can reshare it`,
        snapshot,
      );
    }
  }

  /**
   * Refuse a write moving content its family reserves to the owner acting
   * alone — an `_app` card's bindings, the owner's own DID on an `_entity`,
   * or its `successor`, which the DID it names may set too — whichever verb
   * carries it. See docs/spec/identity.md § DID bindings.
   */
  private requireOwnerFields(
    typeId: TypeId,
    before: Record<string, unknown> | undefined,
    after: Record<string, unknown>,
  ): void {
    if (this.#authority.ownerActingAlone) return;
    const actingAs = this.#authority.actingAlone ? this.#authority.principalId : null;
    const refusal = ownerFieldRefusal(typeId, before, after, this.stack.ownerEntityId, actingAs);
    if (refusal) throw new StackPermissionError(refusal);
  }

  /**
   * A delegated write's `appId` must match the `_app` card the owner
   * registered for the principal's DID, if there is one: a verified
   * principal may not claim a name the owner gave other software.
   * See docs/spec/identity.md § Attribution and what can be trusted.
   */
  private async requireAppIdMatchesPrincipal(appId: AppId | undefined): Promise<void> {
    const principal = this.#authority.principalId;
    if (appId === undefined || !this.#authority.delegated || !principal) return;
    const card = await findAppCardByDid(this.stack, principal);
    if (card && (card.content as AppContent).appId !== appId) {
      throw new StackPermissionError(
        `appId "${appId}" is not the appId registered for this principal`,
      );
    }
  }

  /**
   * Refuse a write its family fences off — see
   * ScopeAuthority.passesWriterFence() — with the refusal an unreadable
   * Record answers with.
   */
  private async requireFamilyWriter(
    record: StackRecord,
    snapshot: AuthoritySnapshot,
  ): Promise<void> {
    if (await this.#authority.passesWriterFence(record, snapshot)) return;
    throw await this.#authority.denialFor(
      record,
      writerFenceRefusal(record.typeId, record.id),
      snapshot,
    );
  }

  /**
   * Purge is owner-only: it is irreversible and destroys version
   * history, so neither the write bit nor delete-own/delete-any grants
   * reach it, and delegation doesn't carry it either. Everyone else is
   * limited to soft delete.
   */
  async delete(
    id: RecordId,
    opts: DeepReadonly<DeleteRecordOptions & ExpectationOptions> = {},
  ): Promise<DeleteResult> {
    const snapshot = await this.#begin();
    const record = await this.requireDeletable(id, 'delete', opts, snapshot);
    if (opts.purge && !this.#authority.ownerActingAlone) {
      throw new StackPermissionError('Purge is owner-only');
    }
    // Checked against the read above, which the delete is pinned to.
    // Forwarded, it would cost a purge the read `Stack` otherwise skips.
    const { [EXPECTATION]: expectation, ...rest } = opts;
    const result = await this.stack.delete(id, {
      ...rest,
      ...(expectation && { ifVersion: opts.ifVersion ?? record.version }),
      ...this.actor,
    });
    // A soft delete's record reaches the caller as every scoped read
    // presents one; a purge is the owner's, and reports what it destroyed.
    // See docs/spec/versioning.md § The tombstone is literal.
    return opts.purge || !result.record
      ? result
      : { ...result, record: this.present(result.record) };
  }

  /**
   * Reverse a soft delete. Gated the same as delete() — undelete is the
   * inverse of soft delete, so granting one direction without the other
   * would be backwards. Idempotent, per Stack.undelete().
   */
  async undelete(
    id: RecordId,
    opts: DeepReadonly<IfVersionOptions & ExpectationOptions> = {},
  ): Promise<StackRecord> {
    const snapshot = await this.#begin();
    await this.requireDeletable(id, 'undelete', opts, snapshot);
    return this.stack.undelete(id, { ...opts, ...this.actor });
  }

  /**
   * History is the mutation/recovery surface, not a read surface — gated
   * like patchContent(). Reading it changes nothing, so it is the one path
   * the `_grant` write fence leaves alone: seeing how a Record you can
   * already read got that way is not the escalation that fence exists to
   * stop. See docs/spec/versioning.md § History access.
   */
  async getVersions(
    id: RecordId,
    query: DeepReadonly<VersionsQuery> = {},
    opts: DeepReadonly<ExpectationOptions> = {},
  ): Promise<RecordVersion[]> {
    const snapshot = await this.#begin();
    await this.requireUpdatable(id, { mutating: false, expect: opts }, snapshot);
    return this.stack.getVersions(id, query);
  }

  /**
   * See getVersions() — the same gate. A requester who may not reshare the
   * record is served each `reshare` op without the elements beneath it.
   * See docs/spec/journal.md § Reading it.
   */
  async getJournal(
    id: RecordId,
    query: DeepReadonly<JournalQuery> = {},
    opts: DeepReadonly<ExpectationOptions> = {},
  ): Promise<RecordJournalEntry[]> {
    const snapshot = await this.#begin();
    const record = await this.requireUpdatable(id, { mutating: false, expect: opts }, snapshot);
    const entries = await this.stack.getJournal(id, query);
    return (await this.#authority.canReshare(record, snapshot))
      ? entries
      : entries.map(withoutAuthorityChanges);
  }

  /**
   * Asked of both identities: the principal must be the subject or the
   * owner, since a roster entry never counts on its side, and the subject
   * sees what its own membership covers. Someone who was never a member is
   * told there is a roster only if they can read it.
   * See docs/spec/journal.md § Who sees which entries.
   */
  async getGovernanceLog(query: DeepReadonly<GovernanceLogQuery> = {}): Promise<GovernanceLogPage> {
    const snapshot = await this.#begin();
    assertValidGovernanceLogQuery(query);
    const { principalUnbounded, subjectId } = this.#authority;
    if (!principalUnbounded) {
      throw new StackPermissionError(
        'The governance log is read by a member acting as itself, never by an app acting for one',
      );
    }
    if (subjectId === this.stack.ownerEntityId) return this.stack.getGovernanceLog(query);

    const roster = await this.stack.getStackRoster();
    if (!roster) throw noRosterRefusal();
    const journal = await this.stack.getJournal(roster.id);
    const covers = subjectId === null ? null : membershipOf(subjectId, roster, journal);
    if (!covers) {
      throw (await this.#authority.canRead(roster, snapshot))
        ? new StackPermissionError(
            "Only a member of the stack's roster can read its governance log",
          )
        : noRosterRefusal();
    }
    const entries = await loadGovernanceLog(this.stack, roster.id, journal);
    return pageOf(entries.filter(covers), query);
  }

  /** See getVersions() — the same mutate-surface gate. */
  async getVersion(
    id: RecordId,
    version: number,
    opts: DeepReadonly<ExpectationOptions> = {},
  ): Promise<RecordVersion | null> {
    const snapshot = await this.#begin();
    await this.requireUpdatable(id, { mutating: false, expect: opts }, snapshot);
    return this.stack.getVersion(id, version);
  }

  /**
   * The write gate, then every check the snapshot's content owes: the
   * migration gate when it comes from another family, the family's owner
   * fields, and the file-reference gate, so a restore cannot re-convey a
   * file the subject no longer reaches. See docs/spec/versioning.md
   * § Restore semantics.
   */
  async restoreVersion(
    id: RecordId,
    version: number,
    opts: DeepReadonly<IfVersionOptions & ExpectationOptions> = {},
  ): Promise<StackRecord> {
    const snapshot = await this.#begin();
    const record = await this.requireUpdatable(id, { expect: opts }, snapshot);
    const target = await this.stack.getVersion(id, version);
    if (target) {
      if (baseIdOf(target.typeId) !== baseIdOf(record.typeId)) {
        await this.requireMigration(record, target.typeId, snapshot);
      }
      this.requireOwnerFields(
        target.typeId,
        record.content as Record<string, unknown>,
        target.content as Record<string, unknown>,
      );
      // File refs are the only reference a snapshot carries: containment
      // and associations are not on one at all.
      await this.requireFileRefAccess(target.typeId, target.content, snapshot);
    }
    return this.stack.restoreVersion(id, version, { ...opts, ...this.actor });
  }

  /**
   * The write gate, then the migration gate, then the checks the new
   * content owes, as a create would. See docs/spec/access-control.md
   * § What a grant covers.
   */
  async commitMigration(
    id: RecordId,
    toTypeId: TypeId,
    content: DeepReadonly<Record<string, unknown>>,
    opts: DeepReadonly<IfVersionOptions> = {},
  ): Promise<StackRecord> {
    const snapshot = await this.#begin();
    const record = await this.requireUpdatable(id, {}, snapshot);
    await this.requireMigration(record, toTypeId, snapshot);
    this.requireOwnerFields(toTypeId, record.content, content);
    // The new content is a fresh set of file references, held to the gate
    // create() applies.
    await this.requireFileRefAccess(toTypeId, content, snapshot);
    return this.stack.commitMigration(id, toTypeId, content, { ...opts, ...this.actor });
  }

  /**
   * Refuse migrating `record` to `toTypeId` unless this request is the owner
   * acting alone, or an installed app moving a live record of its own
   * families — see ScopeAuthority.installMayMigrate(). commitMigration()
   * and a cross-family restore ask it after the write gate.
   * See docs/spec/access-control.md § What a grant covers.
   */
  private async requireMigration(
    record: StackRecord,
    toTypeId: TypeId,
    snapshot: AuthoritySnapshot,
  ): Promise<void> {
    if (this.#authority.ownerActingAlone) return;
    if (!(await this.#authority.installMayMigrate(record, toTypeId, snapshot))) {
      throw new StackPermissionError(
        `Only the stack owner, or an installed app the owner approved for it, may migrate a record from ${baseIdOf(record.typeId)} to ${toTypeId}`,
      );
    }
    // The install arm's own condition, asked once authority is settled: an
    // app reads a soft-deleted record as a tombstone, with nothing to migrate.
    if (record.deletedAt) throw softDeletedRefusal(record.id);
  }

  /**
   * Store bytes and create an _attachment@1 metadata record (create grant
   * on `_attachment@1` required; anonymous denied), returning that record.
   * Authorship and principal are stamped exactly as create() does.
   */
  async putAttachment(
    data: Uint8Array,
    opts: DeepReadonly<PutAttachmentOptions>,
  ): Promise<StackRecord & { content: AttachmentContent }> {
    const snapshot = await this.#begin();
    const { appId } = opts;
    // The one ScopedStack path that reaches the adapter without going
    // through Stack first — without this, a closed stack would still write
    // bytes before the delegated create() refused.
    this.assertStackOpen();
    const principal = this.#authority.principalId;
    if (!principal) {
      throw new StackPermissionError('Anonymous requesters cannot upload attachments');
    }
    await this.requireCreateGrant(`${SYSTEM_TYPES.ATTACHMENT}@1`, snapshot);
    await this.requireAppIdMatchesPrincipal(appId);
    assertAttachmentSize(data.byteLength, this.capabilities.limits.attachmentBytes);
    const fileId = await this.adapter.putBlob(data);
    return this.stack.create<AttachmentContent>(
      `${SYSTEM_TYPES.ATTACHMENT}@1`,
      uploadContent(fileId, data, opts),
      { createdBy: this.#authority.requester, appId },
    );
  }

  /**
   * Download attachment bytes. Accessible to the owner, a reader of any
   * referencing record, or the uploader pre-association — the same
   * predicate as the reference-creation gate (canAccessFile).
   */
  async getAttachment(fileId: FileId): Promise<Uint8Array> {
    const snapshot = await this.#begin();
    if (!(await this.#authority.canAccessFile(fileId, snapshot))) {
      throw new StackPermissionError(
        `Cannot read file "${fileId}": it does not exist or you cannot read it`,
      );
    }
    return this.stack.getAttachment(fileId);
  }

  /**
   * Delete an attachment. Only the stack owner may delete attachments.
   * Delegates to Stack.deleteAttachment(), which enforces the "not referenced" check.
   */
  async deleteAttachment(fileId: FileId): Promise<void> {
    await this.#begin();
    this.requireOwnerActingAlone('Only the stack owner can delete attachments');
    return this.stack.deleteAttachment(fileId, this.actor);
  }

  /**
   * Sweep for unreferenced attachment bytes and delete them. Only the stack
   * owner may run this. Delegates to Stack.collectAttachmentGarbage().
   */
  async collectAttachmentGarbage(
    opts?: DeepReadonly<CollectAttachmentGarbageOptions>,
  ): Promise<CollectAttachmentGarbageResult> {
    await this.#begin();
    this.requireOwnerActingAlone('Only the stack owner can collect attachment garbage');
    return this.stack.collectAttachmentGarbage({ ...opts, ...this.actor });
  }

  /**
   * Define a Type. Only the stack owner acting alone may: a Type is
   * stack-wide and no grant names it. Delegates to Stack.defineType().
   */
  async defineType(opts: DeepReadonly<DefineTypeOptions>): Promise<StackType> {
    await this.#begin();
    this.requireOwnerActingAlone('Only the stack owner can define types');
    return this.stack.defineType(opts);
  }

  /** Open to every requester: a client needs a schema to read what it reaches. */
  async getType(id: TypeId): Promise<StackType | null> {
    await this.#begin();
    return this.stack.getType(id);
  }

  /** Open to every requester, as getType() is. */
  async listTypes(): Promise<StackType[]> {
    await this.#begin();
    return this.stack.listTypes();
  }

  /** Open to every requester, as getType() is. */
  async typeIsCompatible(
    typeId: TypeId,
    requiredSchema: DeepReadonly<TypeSchema>,
  ): Promise<boolean> {
    await this.#begin();
    return this.stack.typeIsCompatible(typeId, requiredSchema);
  }

  /**
   * Answer this request's own key asking to install `manifest`: `installed`
   * once applying it would change nothing, `pending` for the server to queue
   * for the owner. Writes nothing. See docs/spec/wire-format.md § Installs.
   */
  async answerInstall(manifest: DeepReadonly<AppManifest>): Promise<InstallRequestResult> {
    await this.#begin();
    const did = this.requireActingAlone('An install is requested by the key acting as itself');
    const plan = await this.stack.planInstall(manifest, { did });
    return isPlanEmpty(plan)
      ? { status: 'installed', install: plan.existing! }
      : { status: 'pending' };
  }

  /**
   * Observe the changes this request may read, decided per event by the
   * same read reach that get() and query() ask. An unreadable record yields
   * no event at all, since a change's existence is itself a disclosure.
   * See docs/spec/events.md § Permission scoping.
   */
  async subscribe(
    handler: (change: RecordChange) => void,
    opts: DeepReadonly<SubscribeOptions> = {},
  ): Promise<Unsubscribe> {
    const snapshot = await this.#begin();
    // A scoped view exists only over a stack that relays nothing, so
    // `since` never has a cursor to mean anything by.
    assertSinceUsable(opts.since, false);
    assertValidBaseIdFilter(opts.filter);
    if (opts.filter?.includeUnlisted && !this.#authority.ownerActingAlone) {
      throw new StackPermissionError('includeUnlisted is owner-only');
    }
    return this.changes.add(
      new ScopedSubscription(
        snapshot,
        (record, snapshot) => this.#authority.canRead(record, snapshot),
        (record) => this.present(record),
        handler,
        opts,
      ),
    );
  }
}

/** Why a family fence refused a write: to `id`, or to a new Record when absent. */
function writerFenceRefusal(typeId: TypeId, id?: RecordId): string {
  if (familyPolicy(typeId).writers === 'group-managers') {
    return `Cannot ${id ? `change group "${id}"` : 'create this group'}: only its admins can manage it`;
  }
  return `Only the stack owner may write a ${baseIdOf(typeId)} record`;
}
