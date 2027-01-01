/**
 * Stack — Core Stack Class
 * -------------------------------------------------------
 * The Stack class is the primary interface for apps. It sits
 * on top of a StackAdapter and adds:
 *
 *  - ID generation, and validation of every caller-supplied field
 *  - Type definition, schema hashing and drift detection
 *  - Content validation on write, and the integrity rules in integrity.ts
 *  - Migrations: the registry, commitMigration() and owner-driven migrateAll()
 *  - Version snapshots, the change journal, soft delete and purge
 *  - Association and permission edits, and the change feed
 *  - Attachments, type-level grants and app installs, whose bodies live
 *    beside this file
 *  - asEntity()/asActor(), the scoped views that enforce access control
 *
 * Apps should never talk to a StackAdapter directly.
 */

import { generateId, generateIdForTimestamp } from '../id.js';
import {
  hashSchema,
  isCompatible,
  parseTypeId,
  baseIdOf,
  diffSchemas,
  fileRefFields,
  lineageProblem,
} from '../schema.js';
import {
  dropAbsentFields,
  validateContent,
  validateContentKeys,
  validatePatchValues,
  validateReservedKeys,
  validateSchemaFieldNames,
  validateSchemaReservedNames,
  validateSchemaShape,
} from '../validate.js';
import { applyMergePatch } from '../merge.js';
import { copy } from '../copy.js';
import { compareRecordedAttachments } from '../attachment-records.js';
import { createAssociations, isGroupRecord, validatePermissions } from '../access.js';
import { ChangeEmitter, RelayDelivery, PendingChange, assertSinceUsable } from './changes.js';
import { EVERY_RECORD, SYSTEM_TYPES } from '../types/index.js';
import type { ValidationError } from '../validate.js';
import type {
  Actor,
  ActorOptions,
  AdapterQuery,
  AppId,
  AspectWriteOptions,
  AssociationEdit,
  AttachmentContent,
  AuthorityAssociation,
  BaseId,
  BlobInfo,
  BlobsQuery,
  ChangeActor,
  ConfigContent,
  DataAssociation,
  DeepReadonly,
  DelegationVerifier,
  ElementWriteOptions,
  EntityContent,
  EntityId,
  FileId,
  GovernanceLogPage,
  GovernanceLogQuery,
  GrantContent,
  IfVersionOptions,
  InstallContent,
  JournalQuery,
  PutAttachmentOptions,
  QueryResult,
  Reach,
  RecordChange,
  RecordId,
  RecordJournalEntry,
  RecordVersion,
  Session,
  StackAdapter,
  StackCapabilities,
  StackQuery,
  StackRecord,
  StackType,
  SubscribeOptions,
  SuccessionContent,
  TypeGrant,
  TypeId,
  TypeSchema,
  Unsubscribe,
  VerifiedDelegation,
  VerifiedRecordDelegation,
  VersionsQuery,
} from '../types/index.js';

import {
  ElementSetMovedError,
  UseAfterCloseError,
  ScopeUnavailableError,
  DelegationRefusedError,
  InvalidAdapterError,
  StackConflictError,
  StackMigrationError,
  StackNotFoundError,
  StackBadRequestError,
  StackSchemaDriftError,
  StackValidationError,
  StackVersionConflictError,
  ARGUMENTS_INVALID,
  SCHEMA_INVALID,
  softDeletedRefusal,
  unbridgedRefusal,
} from '../errors.js';
import {
  assertQueryCapabilities,
  assertValidBaseIdFilter,
  assertValidJournalQuery,
  assertValidVersionsQuery,
  resolveQuery,
  splitQuery,
  filtersContent,
  assertFamilyId,
} from '../query-validation.js';
import type { SplitQuery } from '../query-validation.js';
import {
  assertAssociationEdits,
  assertAuthorityAssociations,
  assertDataAssociations,
  validateAssociations,
} from '../associations/validation.js';
import {
  assertGovernanceLogLimit,
  assertValidGovernanceLogQuery,
  loadGovernanceLog,
  noRosterRefusal,
  pageOf,
} from './governance-log.js';
import { validateCharter } from '../charters.js';
import { loadCharters, loadStackRoster } from './rosters.js';
import { applyAssociationEdits, associationDelta } from '../associations/identity.js';
import { validateGrantActions, validateGrantee, validateGrantBaseId } from '../grants.js';
import type { GrantQuery } from '../grants.js';
import { validateInstall } from '../install.js';
import type { AppManifest, InstallAppOptions, InstallPlan } from '../install.js';
import { assertAttachmentSize, assertContentSize } from './limits.js';
import {
  validateRecordId,
  validateClockField,
  validateIdTimestampSkew,
  DEFAULT_ID_TIMESTAMP_SKEW_MS,
} from './record-id.js';
import {
  findSuccession,
  queryAllPages,
  loadRevokedCids,
  loadSuccessions,
  lookupEntityByDid,
} from './reads.js';
import { succeed } from './succession.js';
import { assertDelegationConveys, assertDelegationHolds } from './delegations.js';
import { contentEqual } from '../record-changes.js';
import {
  assertAssociationSet,
  assertContentPatch,
  assertParentArgument,
  assertUnlistedArgument,
} from './arguments.js';
import { ScopedStack, scopeToken } from '../scoped-stack/scoped-stack.js';
import { MigrationRegistry, locateMigration } from './migrations.js';
import * as apps from './install-app.js';
import * as typeGrants from './type-grants.js';
import * as attachments from './attachments.js';
import {
  assertGroupAdminRemains,
  assertNoParentCycle,
  assertNotStackRoster,
  assertNotSuccession,
  assertNotSuccessionId,
  assertParentExists,
  checkAttachmentAssociationPointers,
  checkContentWrite,
  validateRosterId,
} from './integrity.js';
import { systemTypeDefinitions } from './system-types.js';
import type {
  BackdatableCreateRecordOptions,
  CollectAttachmentGarbageOptions,
  CollectAttachmentGarbageResult,
  DefineTypeOptions,
  DeleteRecordOptions,
  DeleteResult,
  GetRecordOptions,
  MigrateAllOptions,
  StackClient,
  StackOptions,
} from './client.js';
import {
  checkFamily,
  checkSnapshotFamily,
  checkStoredVersion,
  EXPECTATION,
} from './expectation.js';
import type { ExpectationOptions } from './expectation.js';
import { WRITE_GATE } from './write-gate.js';
import type { GateOptions } from './write-gate.js';
import type { ContentOf, TypeHandle } from '../type-handle.js';
import { createCollection } from '../collection.js';
import type { Collection } from '../collection.js';

// -------------------------------------------------------
// Supporting definitions
// -------------------------------------------------------

/**
 * An Actor in the one form `Stack` stores: a `principalId` equal to the
 * subject is dropped, so "acted as itself" has a single spelling, and an
 * empty id is refused rather than stored as a name for nobody.
 * See docs/spec/data-model.md § Actor.
 */
function normalizeActor(actor: Actor | undefined): Actor | undefined {
  if (!actor) return undefined;
  for (const field of ['subjectId', 'principalId'] as const) {
    if (actor[field] === '') {
      throw new StackBadRequestError(`Invalid ${field}: the empty string is not an id.`);
    }
  }
  const { subjectId, principalId } = actor;
  return principalId === undefined || principalId === subjectId
    ? { subjectId }
    : { subjectId, principalId };
}

/** How many Records migrateAll() reads and migrates per page. */
const MIGRATE_ALL_BATCH = 100;

/**
 * One refusal for every problem a call carries, content and arguments alike,
 * so a caller fixes them in one round trip. Content is itself an argument,
 * so a mixed set reads "Invalid arguments"; content alone keeps its header.
 */
function throwValidation(
  contentErrors: ValidationError[],
  argumentErrors: ValidationError[],
): void {
  if (argumentErrors.length > 0) {
    throw new StackValidationError([...argumentErrors, ...contentErrors], ARGUMENTS_INVALID);
  }
  if (contentErrors.length > 0) throw new StackValidationError(contentErrors);
}

/**
 * Every problem `content` has as a record of `typeId`: its schema, plus the
 * rules the `_grant`, `_install`, `_config` and `_charter` families hold
 * their content to on top of one. Owed by every write that sets content,
 * whatever shape it takes.
 */
function typedContentErrors(
  typeId: TypeId,
  content: Record<string, unknown>,
  schema: TypeSchema,
): ValidationError[] {
  return [
    ...validateContent(content, schema),
    ...validateGrantee(typeId, content),
    ...validateGrantBaseId(typeId, content),
    ...validateGrantActions(typeId, content),
    ...validateInstall(typeId, content),
    ...validateRosterId(typeId, content),
    ...validateCharter(typeId, content),
  ];
}

// -------------------------------------------------------
// Stack class
// -------------------------------------------------------

export class Stack implements StackClient {
  /**
   * Types this instance has fetched or defined, keyed by versioned id. A
   * Type's schema is immutable once defined, so entries are never
   * invalidated, only added; listTypes() refreshes wholesale. See
   * docs/spec/data-model.md § Type cache.
   */
  private readonly typeCache = new Map<TypeId, StackType>();

  /** Set by close(). See docs/spec/adapters.md § Lifecycle. */
  private closed = false;

  /**
   * Every change made through this Stack. `ScopedStack` filters this same
   * stream rather than opening its own, so no scoped view can observe a
   * change the stack did not emit. See docs/spec/events.md.
   */
  private readonly changes = new ChangeEmitter();

  // Assigned only when the adapter has the method, so its absence carries
  // through. See docs/spec/adapters.md § Adapter capabilities.
  declare readonly listBlobs?: (query?: DeepReadonly<BlobsQuery>) => Promise<BlobInfo[]>;
  declare readonly head?: () => Promise<string>;

  /**
   * Validate a delegation chain presented by the key that authenticated as
   * `principalId`, and, given `subjectId`, for that subject: what a server
   * runs at `/auth/token` before issuing a delegated token. It holds when
   * the verifier reads it as a record delegation, it names its families,
   * now falls within its time bounds with no link revoked here or issued by
   * an identity since succeeded, and, when it acts as the owner, the
   * stack's own roster allows it; each refusal is DelegationRefusedError. Present exactly when the stack was opened with
   * `verifyDelegation`. See docs/spec/access-control.md § Signed delegations.
   */
  declare readonly verifyDelegationChain?: (
    chain: DeepReadonly<Uint8Array[]>,
    expect: DeepReadonly<{ principalId: EntityId; subjectId?: EntityId }>,
  ) => Promise<VerifiedRecordDelegation>;

  private constructor(
    private readonly adapter: StackAdapter,
    private readonly idTimestampSkewMsValue: number | null,
    private readonly migrations: MigrationRegistry,
    private readonly delegationVerifier: DelegationVerifier | undefined,
  ) {
    if (adapter.listBlobs) {
      this.listBlobs = async (query) => {
        this.assertOpen();
        return this.adapter.listBlobs!(query);
      };
    }
    if (adapter.head) {
      this.head = async () => {
        this.assertOpen();
        return this.adapter.head!();
      };
    }
    if (delegationVerifier) {
      this.verifyDelegationChain = async (chain, expect) => {
        const verified = await this.readDelegationChain(chain, expect);
        await assertDelegationHolds(verified, {
          ownerEntityId: () => this.ownerEntityId,
          revocations: () => loadRevokedCids((q) => this.query(q)),
          successions: () => loadSuccessions((q) => this.query(q)),
          stackRoster: async () => (await loadStackRoster(this, () => loadCharters(this))).value,
        });
        return verified;
      };
    }
  }

  /**
   * Announce a mutation that has already been persisted. Called after the
   * adapter write resolves and before the mutating method settles, so
   * `await stack.patchContent(...)` guarantees subscribers have been notified —
   * and nothing about work they deferred. A handler cannot fail the write:
   * there is nothing left to fail. See docs/spec/events.md § Handlers.
   */
  private announce(change: PendingChange, record: StackRecord, at?: Date): void {
    this.changes.emit(change.emission(record, at));
  }

  /**
   * The actor for a `create` journal entry, read off the record as just
   * built. Create is the one journaled write that stamps the requester
   * onto the row itself, so the record in hand is authoritative — and it
   * carries `appId`, which ActorOptions has no field for.
   */
  private static createActor(record: DeepReadonly<StackRecord>): ChangeActor | undefined {
    if (!record.updatedBy) return undefined;
    return { ...record.updatedBy, ...(record.appId !== undefined && { appId: record.appId }) };
  }

  private async getTypeCached(id: TypeId): Promise<StackType | null> {
    const cached = this.typeCache.get(id);
    if (cached) return cached;
    const type = await this.adapter.getType(id);
    if (type) this.typeCache.set(id, type);
    return type;
  }

  /**
   * Open a Stack over an adapter. Reads ownerEntityId from the adapter.
   */
  static async open(adapter: StackAdapter, opts: DeepReadonly<StackOptions> = {}): Promise<Stack> {
    if (!adapter.ownerEntityId) {
      throw new InvalidAdapterError(
        'Invalid adapter: adapter has no ownerEntityId. ' +
          'Initialize the adapter with an ownerEntityId before calling Stack.open().',
      );
    }
    const stack = new Stack(
      adapter,
      opts.idTimestampSkewMs === undefined ? DEFAULT_ID_TIMESTAMP_SKEW_MS : opts.idTimestampSkewMs,
      new MigrationRegistry(opts.migrations ?? []),
      opts.verifyDelegation,
    );
    for (const type of systemTypeDefinitions()) await stack.defineType(type);
    if (opts.ownerProfile) {
      await stack.ensureOwnerEntity(opts.ownerProfile);
    }
    return stack;
  }

  /**
   * Idempotent bootstrap for StackOptions.ownerProfile. Its probe sees every
   * card the binding rules do, deleted and migrated ones included, or it
   * would mint one they then refuse and the stack would not reopen.
   * See docs/spec/identity.md § Entity.
   */
  private async ensureOwnerEntity(
    profile: DeepReadonly<NonNullable<StackOptions['ownerProfile']>>,
  ): Promise<void> {
    const entityTypeId = `${SYSTEM_TYPES.ENTITY}@1`;
    const existing = await this.getEntityByDid(this.ownerEntityId);
    if (existing) return;

    await this.create<EntityContent>(entityTypeId, {
      did: this.ownerEntityId,
      name: profile.name,
      ...(profile.handle && { handle: profile.handle }),
      ...(profile.successor && { successor: profile.successor }),
    });
  }

  get ownerEntityId(): EntityId {
    return this.adapter.ownerEntityId;
  }

  async getEntityByDid(did: EntityId): Promise<StackRecord | null> {
    return lookupEntityByDid(this, did, true);
  }

  async getOwnerEntity(): Promise<StackRecord | null> {
    return this.getEntityByDid(this.ownerEntityId);
  }

  /**
   * Asks the adapter when it can answer: a server-backed one connects as a
   * requester who may not read `_config`, so reading the designation here
   * would find none. See docs/spec/identity.md § Finding the roster.
   */
  async getStackRoster(): Promise<StackRecord | null> {
    this.assertOpen();
    if (this.adapter.getStackRoster) return this.adapter.getStackRoster();
    const config = await this.get(SYSTEM_TYPES.CONFIG);
    const rosterId = (config?.content as ConfigContent | undefined)?.rosterId;
    return rosterId === undefined ? null : this.get(rosterId, { includeDeleted: true });
  }

  /**
   * Full trust, as every unscoped verb is: the chain is taken as given,
   * whoever hands it over. See docs/spec/identity.md § Succession.
   */
  async succeed(
    chain: DeepReadonly<Uint8Array[]>,
  ): Promise<StackRecord & { content: SuccessionContent }> {
    return this.recordSuccession(chain);
  }

  /** succeed() for a session, which must be the chain's audience, or for none. */
  private recordSuccession(
    chain: DeepReadonly<Uint8Array[]>,
    holder?: Actor,
  ): Promise<StackRecord & { content: SuccessionContent }> {
    this.assertOpen();
    return succeed(this, chain, holder, {
      read: (links) => this.readChain(links),
      write: (content) =>
        this.createChecked(`${SYSTEM_TYPES.SUCCESSION}@1`, content, { createdBy: holder }),
      setOwner: (to, actor) => this.setOwner(to, actor),
      queryWithin: (query, reach) => {
        const resolved = resolveQuery(query);
        return this.adapter.queryReadable
          ? this.adapter.queryReadable(resolved, reach)
          : this.adapter.queryRecords(resolved);
      },
    });
  }

  /**
   * patchContent() past the one field it refuses on `_config`, which only
   * succeed() changes. See docs/spec/identity.md § Succeeding the owner.
   */
  private async setOwner(to: EntityId, actor: Actor | undefined): Promise<void> {
    const config = await this.requireRecord(SYSTEM_TYPES.CONFIG);
    await this.writePatch(config, { ownerEntityId: to }, { actor });
  }

  async getSuccession(did: EntityId): Promise<{ from: EntityId; to: EntityId } | null> {
    const record = await findSuccession(this, 'from', did);
    if (!record || record.deletedAt) return null;
    return { from: record.content.from, to: record.content.to };
  }

  get capabilities(): StackCapabilities {
    return this.adapter.capabilities;
  }

  /**
   * Get a permission-scoped view of this Stack, as if requests came from
   * the given entity acting as itself (null = anonymous). Plain Stack
   * methods are unscoped; use asEntity() when one Stack serves multiple,
   * possibly untrusted, entities. See
   * docs/spec/access-control.md § Enforcement: Stack.asEntity().
   */
  asEntity(entityId: EntityId | null): ScopedStack {
    return entityId === null ? this.scope(null, null) : this.asActor({ subjectId: entityId });
  }

  /**
   * Scope to the requester a Session names — see Session for how it
   * relates to Actor — such as a TokenSession as lookupToken() returns
   * it, which is what a server should pass at its request boundary. A chain is validated on
   * every operation of the view, as verifyDelegationChain() does, not here.
   * See docs/spec/access-control.md § Signed delegations.
   */
  asActor(session: DeepReadonly<Session>): ScopedStack {
    const { subjectId, principalId = subjectId } = normalizeActor(session)!;
    const chain = session.delegationChain && copy(session.delegationChain);
    return this.scope(
      principalId,
      subjectId,
      chain ? () => this.readDelegationChain(chain, { principalId, subjectId }) : null,
    );
  }

  /**
   * verifyDelegationChain() but for what moves after a chain is read —
   * time, revocation, succession and the stack's roster — which a held authority
   * snapshot checks itself. A delegated session on a stack with no verifier
   * is refused here, at the first operation, like any chain that can't be
   * read.
   */
  private async readDelegationChain(
    chain: DeepReadonly<Uint8Array[]>,
    expect: { principalId: EntityId; subjectId?: EntityId },
  ): Promise<VerifiedRecordDelegation> {
    const verified = await this.readChain(chain);
    if (verified.kind !== 'record') {
      throw new DelegationRefusedError('The delegation chain does not delegate record verbs.');
    }
    if (verified.principalId !== expect.principalId) {
      throw new DelegationRefusedError(
        'The delegation chain is not to the key that authenticated.',
      );
    }
    if (verified.subjectId === expect.principalId) {
      throw new DelegationRefusedError('A key needs no delegation to act as itself.');
    }
    if (expect.subjectId !== undefined && verified.subjectId !== expect.subjectId) {
      throw new DelegationRefusedError('The delegation chain is from a different subject.');
    }
    assertDelegationConveys(verified);
    return verified;
  }

  /** What the stack's verifier reads a chain as, of either kind. */
  private async readChain(chain: DeepReadonly<Uint8Array[]>): Promise<VerifiedDelegation> {
    this.assertOpen();
    if (!this.delegationVerifier) {
      throw new DelegationRefusedError('This stack was opened without `verifyDelegation`.');
    }
    try {
      return await this.delegationVerifier(chain);
    } catch (cause) {
      throw new DelegationRefusedError('The delegation chain does not validate.', { cause });
    }
  }

  /**
   * A scoped view needs a stack that owns its storage: one whose adapter
   * queries within a reach and is its store's only writer. A server-backed
   * stack is scoped by the session that opened it instead.
   * See docs/spec/access-control.md § Enforcement: Stack.asEntity().
   */
  private scope(
    principalId: EntityId | null,
    subjectId: EntityId | null,
    delegation: (() => Promise<VerifiedRecordDelegation>) | null = null,
  ): ScopedStack {
    this.assertOpen();
    const queryReadable = this.adapter.queryReadable?.bind(this.adapter);
    if (!queryReadable) {
      throw new ScopeUnavailableError(
        'This stack cannot be scoped: its adapter does not implement queryReadable(), so a ' +
          "query could not be kept to the requester's reach. Every local adapter must; a " +
          'server-backed stack is scoped by opening it with the session you mean.',
      );
    }
    if (this.adapter.writers === 'shared') {
      throw new ScopeUnavailableError(
        'This stack cannot be scoped: others write its store, and their changes reach it ' +
          'scoped by the session that opened the feed, if at all. Open it with the session ' +
          'you mean.',
      );
    }
    return new ScopedStack(scopeToken, {
      stack: this,
      principalId,
      subjectId,
      delegation,
      idTimestampSkewMs: this.idTimestampSkewMsValue,
      adapter: this.adapter,
      changes: this.changes,
      assertOpen: () => this.assertOpen(),
      migrations: this.migrations,
      succeed: (chain, holder) => this.recordSuccession(chain, holder),
      queryReadable: (split: DeepReadonly<SplitQuery>, reach: DeepReadonly<Reach>) =>
        this.dispatchQuery(split, (resolved) => queryReadable(resolved, reach)),
    });
  }

  collection<S extends DeepReadonly<TypeSchema>>(handle: TypeHandle<S>): Collection<ContentOf<S>> {
    this.assertOpen();
    return createCollection(this, this.migrations, handle, () => this.listTypes());
  }

  // -------------------------------------------------------
  // Types
  // -------------------------------------------------------

  /**
   * Define and persist a Type; call at app startup before creating records
   * of the type. Redefining an existing typeId is checked against the
   * stored schema: identical is a no-op, a name-only change persists, and
   * anything beyond additive evolution throws StackSchemaDriftError. See
   * docs/spec/data-model.md § Schema drift detection.
   */
  async defineType({
    id,
    name,
    schema: declared,
    migratesFrom,
  }: DeepReadonly<DefineTypeOptions>): Promise<StackType> {
    this.assertOpen();
    const schema = declared;
    const parsed = parseTypeId(id);
    if (!parsed) {
      throw new StackBadRequestError(
        `Invalid TypeId format: "${id}". Expected "namespace/name@version", e.g. "com.example.myapp/note@1".`,
      );
    }

    // Even on the idempotent-no-op path below — see noteDefined().
    this.migrations.noteDefined(parsed.baseId, parsed.version);

    // Shape first: the name checks and hashSchema() below both read the
    // schema as a well-formed one, and a schema off the wire is parsed
    // JSON that no compiler has seen.
    const shapeErrors = validateSchemaShape(schema);
    if (shapeErrors.length > 0) {
      throw new StackValidationError(shapeErrors, SCHEMA_INVALID);
    }

    const nameErrors = [
      ...validateSchemaReservedNames(schema),
      ...validateSchemaFieldNames(schema),
    ];
    if (nameErrors.length > 0) {
      throw new StackValidationError(nameErrors, SCHEMA_INVALID);
    }

    const lineage = lineageProblem(id, migratesFrom);
    if (lineage) throw new StackBadRequestError(lineage);

    const schemaHash = await hashSchema(schema);
    const existing = await this.getTypeCached(id);

    if (existing) {
      if (existing.schemaHash === schemaHash) {
        if (existing.name === name) return existing;
        // else: name-only change — falls through to the write below,
        // schema/hash/createdAt all carried over unchanged.
      } else {
        const violations = diffSchemas(existing.schema, schema);
        if (violations.length > 0) {
          throw new StackSchemaDriftError(id, violations);
        }
      }
    }

    const type: DeepReadonly<StackType> = {
      id,
      baseId: parsed.baseId,
      version: parsed.version,
      name,
      schema,
      schemaHash,
      createdAt: existing?.createdAt ?? new Date(),
      ...(migratesFrom && { migratesFrom }),
    };

    await this.adapter.saveType(type);
    this.typeCache.set(id, copy(type));
    return copy(type);
  }

  async getType(id: TypeId): Promise<StackType | null> {
    this.assertOpen();
    const type = await this.getTypeCached(id);
    return type && copy(type);
  }

  /** Refreshes typeCache wholesale — the explicit way to see a rename made by another writer. */
  async listTypes(): Promise<StackType[]> {
    this.assertOpen();
    const types = await this.adapter.listTypes();
    for (const type of types) this.typeCache.set(type.id, copy(type));
    return types;
  }

  /**
   * Check whether a record's type is compatible with a required schema.
   * Useful for duck-typed consumption across types.
   */
  async typeIsCompatible(
    typeId: TypeId,
    requiredSchema: DeepReadonly<TypeSchema>,
  ): Promise<boolean> {
    this.assertOpen();
    const type = await this.getTypeCached(typeId);
    if (!type) return false;
    return isCompatible(type.schema, requiredSchema);
  }

  /**
   * Migrate every record of a family, deleted ones included, to the latest
   * version, aborting on the first that fails validation. `sweep: 'listed'`
   * is for a contained app that cannot see unlisted or deleted content.
   * See docs/spec/data-model.md § Type migrations.
   */
  async migrateAll(
    baseId: BaseId,
    opts: DeepReadonly<MigrateAllOptions> = {},
  ): Promise<{ migrated: number; skipped: number }> {
    this.assertOpen();
    assertFamilyId(baseId, 'migrateAll');
    const familyTypeIds = typeIdsOfFamilies(await this.adapter.listTypes(), [baseId]);

    if (familyTypeIds.length === 0) {
      throw new StackMigrationError(`migrateAll: no registered types found for baseId "${baseId}"`);
    }

    const listedOnly = opts.sweep === 'listed';
    let migrated = 0;
    let skipped = 0;

    const aim = this.migrations.aim(baseId);
    if (!aim) return { migrated, skipped };
    const { target } = aim;
    if (!(await this.getTypeCached(target))) {
      throw new StackMigrationError(`migrateAll: target type "${target}" is not defined.`);
    }

    for (const typeId of familyTypeIds) {
      // Nothing to sweep at the target, nor past the ceiling: nothing runs backwards.
      const standing = this.migrations.standing(typeId, aim);
      if (standing === 'at-target' || standing === 'newer') continue;

      let cursor: string | undefined;
      do {
        const result: QueryResult = await this.adapter.queryRecords(
          resolveQuery({
            filter: { typeId, includeDeleted: true, includeUnlisted: !listedOnly },
            limit: MIGRATE_ALL_BATCH,
            cursor,
          }),
        );

        for (const record of result.records) {
          if (listedOnly && record.deletedAt) {
            skipped++;
            continue;
          }
          const carried = this.migrations.carry(record, aim);
          if (typeof carried === 'string') throw unbridgedRefusal(record, target);
          // Same checked path commitMigration() takes — a migration
          // function is no more entitled to move a DID binding or repoint
          // an attachment than a request body is. No ifVersion: a batch
          // pass doesn't know each record's version going in.
          await locateMigration(record, target, () =>
            this.commitMigrationChecked(record, target, carried.content),
          );
          migrated++;
        }

        cursor = result.cursor ?? undefined;
      } while (cursor);
    }

    return { migrated, skipped };
  }

  // -------------------------------------------------------
  // Records
  // -------------------------------------------------------

  /**
   * Create a record, validated against its type's schema. The one site that
   * stamps a `_group`'s author as its first `admin`, for scoped creates too.
   * Backdating is accepted unconditionally here; ScopedStack decides who may.
   * See docs/spec/data-model.md § Backdating on import.
   */
  async create<T extends Record<string, unknown> = Record<string, unknown>>(
    typeId: TypeId,
    input: DeepReadonly<T>,
    opts: DeepReadonly<BackdatableCreateRecordOptions> = {},
  ): Promise<StackRecord & { content: T }> {
    this.assertOpen();
    assertNotSuccession(typeId);
    return this.createChecked(typeId, input, opts);
  }

  /** create() past the one family it refuses, which succeed() writes through here. */
  private async createChecked<T extends Record<string, unknown>>(
    typeId: TypeId,
    input: DeepReadonly<T>,
    opts: DeepReadonly<BackdatableCreateRecordOptions>,
  ): Promise<StackRecord & { content: T }> {
    const type = await this.getTypeCached(typeId);
    if (!type) {
      throw new StackBadRequestError(`Unknown type: "${typeId}". Call defineType() first.`);
    }
    const content = dropAbsentFields(input, type.schema);

    // Copied, never aliased: an import loop reusing one Date would otherwise
    // retro-edit every record it had written. `instanceof`, so a non-Date
    // off the wire reaches validateClockField() below rather than throwing
    // here; the fallback never reaches storage.
    const createdAt =
      opts.createdAt instanceof Date ? new Date(opts.createdAt.getTime()) : new Date();
    const updatedAt =
      opts.updatedAt instanceof Date ? new Date(opts.updatedAt.getTime()) : createdAt;

    // Ahead of every other check on these two lists: a caller that named
    // the wrong surface asked for something this layer does not offer, and
    // reporting its grantee as a malformed relationship target would
    // describe the mistake as the wrong kind of problem.
    assertDataAssociations(opts.associations ?? [], 'associations');
    assertAuthorityAssociations(opts.permissions ?? [], 'permissions');

    const argumentErrors = [
      ...validateAssociations(opts.permissions, 'permissions'),
      ...validatePermissions(opts.permissions),
      ...validateAssociations(opts.associations),
      ...validateClockField(opts.createdAt, 'createdAt'),
      ...validateClockField(opts.updatedAt, 'updatedAt'),
    ];
    // Compared against the *effective* createdAt, so an updatedAt supplied
    // on its own is caught too: defaulted-createdAt is now, which a
    // backdated updatedAt alone would still precede.
    if (opts.updatedAt !== undefined && updatedAt.getTime() < createdAt.getTime()) {
      argumentErrors.push({ path: 'updatedAt', message: 'updatedAt cannot precede createdAt.' });
    }
    const contentErrors = [
      ...validateReservedKeys(content),
      ...validateContentKeys(content),
      ...typedContentErrors(typeId, content, type.schema),
    ];
    throwValidation(contentErrors, argumentErrors);

    assertContentSize(content, this.capabilities.limits.contentBytes, 'Content');

    await checkContentWrite(
      this,
      this.delegationVerifier,
      typeId,
      content as Record<string, unknown>,
    );

    await checkAttachmentAssociationPointers(this.readRecord, opts.associations);

    if (opts.id !== undefined) {
      validateRecordId(opts.id);
      // Only when both are explicit: an `id` alone is a pure position
      // choice, with no second timestamp to agree with.
      if (opts.createdAt !== undefined) {
        validateIdTimestampSkew(
          opts.id,
          this.idTimestampSkewMsValue,
          opts.createdAt.getTime(),
          'createdAt',
        );
      }
      // A generated id names nothing, so a create under a parent cannot
      // close a loop. A caller-supplied one can: existing records may
      // already point at it, and the chain above the parent can lead back
      // to it — so the walk is asked only for that combination.
      // See docs/spec/data-model.md § Reparenting.
      if (opts.parentId !== undefined)
        await assertNoParentCycle(this.readRecord, opts.id, opts.parentId);
    }

    const createdBy = normalizeActor(opts.createdBy);
    const associations = createAssociations(
      typeId,
      opts.associations,
      createdBy,
      this.ownerEntityId,
    );

    // createdAt drives the id, so the two agree by construction rather than
    // by coincidence. An explicit one mints via generateIdForTimestamp(),
    // which never clamps to "now": generateId()'s monotonic floor would
    // otherwise pull a deliberately historical id forward once this process
    // has minted any live id past it.
    const id =
      opts.id ??
      (opts.createdAt !== undefined
        ? generateIdForTimestamp(createdAt.getTime())
        : generateId(createdAt.getTime()));

    // An id field a caller supplies is a value or it is absent — never the
    // empty string, which names nobody. Refused rather than dropped, so the
    // caller is never silently ignored.
    if (opts.appId === '') {
      throw new StackBadRequestError('Invalid appId: the empty string is not an id.');
    }

    // Every create naming a parent owes the reference check, whether or not
    // it supplied an id: a destination a caller names has to exist.
    if (opts.parentId !== undefined) await assertParentExists(this.readRecord, id, opts.parentId);

    const record: DeepReadonly<StackRecord> = {
      id,
      typeId,
      createdAt,
      updatedAt,
      content,
      version: 1,
      // Presence, not truthiness: '' is refused above, so absence is the
      // only thing a falsy value could mean here.
      ...(opts.parentId !== undefined && { parentId: opts.parentId }),
      ...(opts.appId !== undefined && { appId: opts.appId }),
      // A create's actor is its author, so `updatedBy` is derived rather
      // than taken: stamping it here keeps "absent means an unscoped write"
      // true of version 1 as it is of every later version.
      ...(createdBy && { createdBy, updatedBy: createdBy }),
      ...(opts.permissions?.length && { permissions: opts.permissions }),
      ...(associations?.length && { associations }),
      ...(opts.unlisted && { unlistedAt: createdAt }),
    };

    const change = new PendingChange('create', { actor: Stack.createActor(record) });
    const created = await this.adapter.createRecord(record, { journal: change.journal });
    this.announce(change, created);
    return created as StackRecord & { content: T };
  }

  /**
   * Get a record by ID, exactly as stored — no implicit migration. Pass
   * { presentAt: 'latest' } to migrate in memory; only migrateAll()
   * commits migrations to disk. A soft-deleted record answers `null` unless
   * { includeDeleted: true } is passed.
   */
  async get(id: RecordId, opts: DeepReadonly<GetRecordOptions> = {}): Promise<StackRecord | null> {
    this.assertOpen();
    const record = await this.adapter.getRecord(id);
    if (!record) return null;
    if (record.deletedAt && !opts.includeDeleted) return null;
    return opts.presentAt === 'latest' ? this.migrations.presentAtLatest(record) : record;
  }

  /**
   * Merge a patch into a record's content, checked against its current
   * stored type. A patch the content already satisfies writes nothing.
   * See docs/spec/data-model.md § Mutations.
   */
  async patchContent(
    id: RecordId,
    patch: DeepReadonly<Record<string, unknown | null>>,
    opts: DeepReadonly<IfVersionOptions & ActorOptions & ExpectationOptions> = {},
  ): Promise<StackRecord> {
    this.assertOpen();
    assertContentPatch(patch);
    const existing = await this.requireWritable(id, opts, true);
    const merged = await this.validatePatch(existing, patch);
    if (contentEqual(existing.content, merged)) return existing;
    return this.writePatch(existing, patch, opts);
  }

  /** Land a content patch already checked. */
  private async writePatch(
    existing: StackRecord,
    patch: DeepReadonly<Record<string, unknown | null>>,
    opts: IfVersionOptions & ActorOptions,
  ): Promise<StackRecord> {
    const change = new PendingChange('patch', { actor: normalizeActor(opts.actor) });
    const updated = await this.adapter.patchContent(existing.id, patch, {
      ...this.writeOptions(existing, opts),
      journal: change.journal,
    });
    this.announce(change, updated);
    return updated;
  }

  /**
   * Every check a content patch owes, all before anything is written.
   * Returns the merged content, which the caller compares to decide whether
   * content moved.
   */
  private async validatePatch(
    existing: StackRecord,
    patch: DeepReadonly<Record<string, unknown | null>>,
  ): Promise<Record<string, unknown>> {
    const patchErrors = [
      ...validateReservedKeys(patch),
      ...validatePatchValues(patch),
      ...validateContentKeys(patch),
    ];
    if (patchErrors.length > 0) throw new StackValidationError(patchErrors);

    const type = await this.getTypeCached(existing.typeId);
    if (!type) {
      throw new StackBadRequestError(`Unknown type: "${existing.typeId}"`);
    }
    const merged = applyMergePatch(existing.content, patch);

    const contentErrors = typedContentErrors(existing.typeId, merged, type.schema);
    if (contentErrors.length > 0) throw new StackValidationError(contentErrors);

    // The patch is what travels, so the patch is what's measured — a
    // small patch against a large record is not an oversized request.
    assertContentSize(patch, this.capabilities.limits.contentBytes, 'Patch');

    await checkContentWrite(this, this.delegationVerifier, existing.typeId, merged, existing);
    return merged;
  }

  /**
   * Move a record under another, or to the root with `null`. The
   * destination is checked only when it changes: it has to exist, and the
   * move must not make the record its own ancestor.
   * See docs/spec/data-model.md § Reparenting.
   */
  async setParent(
    id: RecordId,
    parentId: RecordId | null,
    opts: DeepReadonly<IfVersionOptions & ActorOptions & ExpectationOptions> = {},
  ): Promise<StackRecord> {
    this.assertOpen();
    assertParentArgument(parentId);
    const existing = await this.requireWritable(id, opts);
    const previousParentId = existing.parentId ?? null;
    if (parentId === previousParentId) return existing;
    if (parentId !== null) {
      await assertParentExists(this.readRecord, id, parentId);
      await assertNoParentCycle(this.readRecord, id, parentId);
    }

    const change = new PendingChange('reparent', {
      actor: normalizeActor(opts.actor),
      previousParentId,
    });
    return this.writeAspect(change, opts, (o) => this.adapter.setParent(id, parentId, o));
  }

  /**
   * Withhold a record from enumeration, or restore it. Restating the
   * current state writes nothing, so `unlistedAt` is never dragged forward.
   * See docs/spec/unlisted.md.
   */
  async setUnlisted(
    id: RecordId,
    unlisted: boolean,
    opts: DeepReadonly<IfVersionOptions & ActorOptions & ExpectationOptions> = {},
  ): Promise<StackRecord> {
    this.assertOpen();
    assertUnlistedArgument(unlisted);
    const existing = await this.requireWritable(id, opts);
    if (Boolean(existing.unlistedAt) === unlisted) return existing;

    const change = new PendingChange(unlisted ? 'unlist' : 'list', {
      actor: normalizeActor(opts.actor),
    });
    return this.writeAspect(change, opts, (o) => this.adapter.setUnlisted(id, unlisted, o));
  }

  /**
   * Apply adds and removes to a record's data associations: one adapter
   * write, one journal entry carrying each element in full, so the entry is
   * as undoable as a single-element one. An add naming a held identity with
   * a new `attachmentRecordId` re-points it — see docs/spec/attachments.md
   * § Naming the upload a reference came from.
   */
  async editAssociations(
    id: RecordId,
    edits: DeepReadonly<AssociationEdit[]>,
    opts: DeepReadonly<IfVersionOptions & ActorOptions & ExpectationOptions & GateOptions> = {},
  ): Promise<StackRecord> {
    this.assertOpen();
    assertAssociationEdits(edits, 'editAssociations()', 'data');
    return this.untilSetHolds(async () => {
      const existing = await this.requireWritable(id, opts);
      const next = applyAssociationEdits(existing.associations ?? [], edits) as DataAssociation[];
      return this.writeAssociations(existing, next, opts, (o) =>
        this.adapter.editAssociations(id, edits, o),
      );
    });
  }

  /**
   * Make a record's data associations exactly `associations`. Its
   * permissions are another aspect, which this never reads or writes.
   */
  async setAssociations(
    id: RecordId,
    associations: DeepReadonly<DataAssociation[]>,
    opts: DeepReadonly<IfVersionOptions & ActorOptions & ExpectationOptions & GateOptions> = {},
  ): Promise<StackRecord> {
    this.assertOpen();
    assertAssociationSet(associations, 'associations');
    return this.untilSetHolds(async () => {
      const existing = await this.requireWritable(id, opts);
      return this.writeAssociations(existing, associations, opts, (o) =>
        this.adapter.setAssociations(id, associations, o),
      );
    });
  }

  /**
   * The shared half of the two data-association writes, from the set the
   * write would leave: nothing moved writes nothing, a roster keeps an
   * admin, and every new attachment pointer names its own upload.
   */
  private async writeAssociations(
    existing: StackRecord,
    next: DeepReadonly<DataAssociation[]>,
    opts: IfVersionOptions & ActorOptions,
    write: (o: ElementWriteOptions<DataAssociation>) => Promise<StackRecord>,
  ): Promise<StackRecord> {
    const current = existing.associations ?? [];
    const delta = associationDelta(current, next);
    if (delta.length === 0) return existing;
    assertGroupAdminRemains(existing, next);
    await checkAttachmentAssociationPointers(this.readRecord, next, current);

    const change = new PendingChange(
      [
        ...(delta.some((c) => c.op !== 'remove') ? (['associate'] as const) : []),
        ...(delta.some((c) => c.op === 'remove') ? (['dissociate'] as const) : []),
      ],
      { actor: normalizeActor(opts.actor), associations: delta },
    );
    return this.writeAspect(change, opts, (o) => write({ ...o, expectSet: current }));
  }

  /**
   * Apply adds and removes to who reaches a record. The write-implies-read
   * invariant is asked once, of the set the whole list produces, so a
   * downgrade is one call. See docs/spec/access-control.md § Write implies read.
   */
  async editAccess(
    id: RecordId,
    edits: DeepReadonly<AssociationEdit[]>,
    opts: DeepReadonly<IfVersionOptions & ActorOptions & ExpectationOptions & GateOptions> = {},
  ): Promise<StackRecord> {
    this.assertOpen();
    assertAssociationEdits(edits, 'editAccess()', 'authority');
    return this.untilSetHolds(async () => {
      const existing = await this.requireWritable(id, opts);
      const next = applyAssociationEdits(
        existing.permissions ?? [],
        edits,
      ) as AuthorityAssociation[];
      return this.writeAccess(existing, next, opts, (o) => this.adapter.editAccess(id, edits, o));
    });
  }

  /** Make who reaches a record exactly `permissions`; `[]` is private. */
  async setAccess(
    id: RecordId,
    permissions: DeepReadonly<AuthorityAssociation[]>,
    opts: DeepReadonly<IfVersionOptions & ActorOptions & ExpectationOptions & GateOptions> = {},
  ): Promise<StackRecord> {
    this.assertOpen();
    assertAssociationSet(permissions, 'permissions');
    return this.untilSetHolds(async () => {
      const existing = await this.requireWritable(id, opts);
      return this.writeAccess(existing, permissions, opts, (o) =>
        this.adapter.setAccess(id, permissions, o),
      );
    });
  }

  private async writeAccess(
    existing: StackRecord,
    next: DeepReadonly<AuthorityAssociation[]>,
    opts: IfVersionOptions & ActorOptions,
    write: (o: ElementWriteOptions<AuthorityAssociation>) => Promise<StackRecord>,
  ): Promise<StackRecord> {
    const current = existing.permissions ?? [];
    const delta = associationDelta(current, next);
    if (delta.length === 0) return existing;
    // After the no-op check: a call that moves nothing is not refused for
    // a stored set it did not write.
    this.assertPermissionSet(next);
    const change = new PendingChange('reshare', {
      actor: normalizeActor(opts.actor),
      associations: delta,
    });
    return this.writeAspect(change, opts, (o) => write({ ...o, expectSet: current }));
  }

  /**
   * Run an element-set write from its read onward, again from a fresh read
   * each time the adapter finds the set moved since the last one, so the
   * rules over the resulting set are asked of the set the write lands on.
   * Unbounded: each refusal means another write landed.
   * See docs/spec/versioning.md § Element-set writes compare the set they read.
   */
  private async untilSetHolds(attempt: () => Promise<StackRecord>): Promise<StackRecord> {
    for (;;) {
      try {
        return await attempt();
      } catch (err) {
        if (!(err instanceof ElementSetMovedError)) throw err;
      }
    }
  }

  /**
   * Land a write that never bumps. Its precondition and journal entry
   * travel together here, so no aspect verb can drop either.
   */
  private async writeAspect(
    change: PendingChange,
    opts: IfVersionOptions,
    write: (o: AspectWriteOptions) => Promise<StackRecord>,
  ): Promise<StackRecord> {
    const updated = await write({ ifVersion: opts.ifVersion, journal: change.journal });
    this.announce(change, updated);
    return updated;
  }

  /**
   * Hold a permission set to the cross-element invariant — see
   * validatePermissions() in access.ts for why it reads the post-state.
   */
  private assertPermissionSet(next: DeepReadonly<AuthorityAssociation[]>): void {
    const errors = validatePermissions(next);
    if (errors.length > 0) throw new StackValidationError(errors, ARGUMENTS_INVALID);
  }

  /**
   * A soft-deleted record has no current state to edit, so the verbs that
   * edit one refuse it; undelete() and commitMigration() do not call this.
   * Asked after the record is found and, under ScopedStack, after the
   * authority decision. See docs/spec/versioning.md § Mutations are refused,
   * not applied to a tombstone.
   */
  private refuseIfDeleted(record: StackRecord): void {
    if (record.deletedAt) throw softDeletedRefusal(record.id);
  }

  /**
   * The record a write addresses, past every refusal owed before
   * validation: missing, another family, a caller's gate, soft-deleted,
   * then a stale `ifVersion` — before validation, so a caller that lost the
   * race hears that first, and before any no-op, so a write that moved
   * nothing never satisfies a precondition.
   */
  private async requireWritable(
    id: RecordId,
    opts: IfVersionOptions & ExpectationOptions & GateOptions,
    patchesContent = false,
  ): Promise<StackRecord> {
    const existing = await this.requireRecord(id);
    checkFamily(existing, opts);
    await opts[WRITE_GATE]?.(existing);
    assertNotSuccession(existing.typeId);
    this.refuseIfDeleted(existing);
    this.checkIfVersion(existing, opts.ifVersion);
    checkStoredVersion(existing, opts, patchesContent);
    return existing;
  }

  /**
   * A by-id read straight from the adapter, for the integrity checks a write
   * runs once it is under way: they read past the open-check, as the write
   * they belong to was admitted before any close() began.
   */
  private readonly readRecord = (id: RecordId): Promise<StackRecord | null> =>
    this.adapter.getRecord(id);

  /** The record, or the not-found refusal every mutating verb owes. */
  private async requireRecord(id: string): Promise<StackRecord> {
    const record = await this.adapter.getRecord(id);
    if (!record) throw new StackNotFoundError(`Record not found: "${id}"`);
    return record;
  }

  /**
   * Soft-delete a record, or purge it with its history, reporting the
   * record as the write left it — or as a purge destroyed it — captured in
   * the same write, so nothing lands unseen between a read and the delete.
   * See docs/spec/versioning.md § Deletion and docs/spec/attachments.md
   * § A purge strands the bytes it referenced.
   */
  async delete(
    id: RecordId,
    opts: DeepReadonly<DeleteRecordOptions & ActorOptions & ExpectationOptions> = {},
  ): Promise<DeleteResult> {
    this.assertOpen();
    if (id === SYSTEM_TYPES.CONFIG) {
      throw new StackConflictError(
        "Cannot delete the _config record: it holds the stack's identity and is required for every permission check.",
      );
    }
    if (opts.purge) {
      // A purge otherwise never reads the record first, so an expectation
      // costs it one read, and the purge is pinned to that read: a write in between
      // is a conflict, never a purge of a record that was not checked.
      let ifVersion = opts.ifVersion;
      if (opts[EXPECTATION]) {
        const current = await this.adapter.getRecord(id);
        if (!current) return { record: null, referencedFileIds: [] };
        checkFamily(current, opts);
        ifVersion ??= current.version;
      }
      await assertNotSuccessionId(this, id);
      await assertNotStackRoster(this.readRecord, id, 'delete');
      // The adapter hands back what it destroyed, captured inside the same
      // write: a read here instead would race the delete, and afterwards
      // there is nothing left to read. Null means there was no record, so
      // nothing was purged and nothing is announced.
      const change = new PendingChange('purge', { actor: normalizeActor(opts.actor) });
      const purged = await this.adapter.deleteRecord(id, {
        purge: true,
        ifVersion,
        journal: change.journal,
      });
      if (!purged) return { record: null, referencedFileIds: [] };
      this.announce(change, purged);
      return { record: purged, referencedFileIds: await this.referencedFileIds(purged) };
    }

    const existing = await this.requireRecord(id);
    checkFamily(existing, opts);
    assertNotSuccession(existing.typeId);
    this.checkIfVersion(existing, opts.ifVersion);
    // A tombstone's references stand — undelete() must find its
    // attachments intact — so nothing is stranded and nothing is reported.
    if (existing.deletedAt) return { record: existing, referencedFileIds: [] };
    if (isGroupRecord(existing)) await assertNotStackRoster(this.readRecord, id, 'delete');

    const change = new PendingChange('delete', { actor: normalizeActor(opts.actor) });
    const deleted = await this.adapter.deleteRecord(id, {
      ...this.writeOptions(existing, opts),
      journal: change.journal,
    });
    if (deleted) this.announce(change, deleted);
    return { record: deleted ?? existing, referencedFileIds: [] };
  }

  /**
   * The files a record references, by the same definition
   * deleteAttachment() and the garbage sweep use: attachment associations
   * and top-level `file-ref` content fields. An `_attachment` record's own
   * `fileId` is a plain string by design and is not one, which is why
   * purging a metadata record reports nothing — see systemTypeDefinitions().
   */
  private async referencedFileIds(record: StackRecord): Promise<FileId[]> {
    const fromAssociations = (record.associations ?? []).flatMap((a) =>
      a.kind === 'attachment' ? [a.fileId] : [],
    );
    const type = await this.getType(record.typeId);
    const content = record.content as Record<string, unknown>;
    const fromContent = fileRefFields(type?.schema ?? {}).flatMap((field) =>
      typeof content[field] === 'string' ? [content[field]] : [],
    );
    return [...new Set([...fromAssociations, ...fromContent])];
  }

  /**
   * Reverse a soft delete. Idempotent — undeleting a record that isn't
   * deleted returns it unchanged. Purged records are gone, so this
   * throws StackNotFoundError for them just like any other missing record.
   * Snapshots and bumps version, same as delete().
   */
  async undelete(
    id: RecordId,
    opts: DeepReadonly<IfVersionOptions & ActorOptions & ExpectationOptions> = {},
  ): Promise<StackRecord> {
    this.assertOpen();
    const existing = await this.requireRecord(id);
    checkFamily(existing, opts);
    assertNotSuccession(existing.typeId);
    this.checkIfVersion(existing, opts.ifVersion);
    if (!existing.deletedAt) return existing;

    const change = new PendingChange('undelete', { actor: normalizeActor(opts.actor) });
    const undeleted = await this.adapter.undeleteRecord(id, {
      ...this.writeOptions(existing, opts),
      journal: change.journal,
    });
    this.announce(change, undeleted);
    return undeleted;
  }

  /**
   * Query records. filter.baseId matches every version of a type family.
   * Results come back exactly as stored; pass presentAt: 'latest' to
   * migrate in memory. See docs/spec/data-model.md § Queries.
   */
  async query(query: DeepReadonly<StackQuery> = {}): Promise<QueryResult> {
    this.assertOpen();
    const split = splitQuery(query);
    assertQueryCapabilities(split.query, this.adapter.capabilities);
    return this.dispatchQuery(split, (q) => this.adapter.queryRecords(q));
  }

  /**
   * Everything query() does around the adapter call once the query is
   * split and checked: the migration on the way out. `read` is the call,
   * so a scoped query within a reach gets the same treatment as any other.
   */
  private async dispatchQuery(
    { query, presentAt }: DeepReadonly<SplitQuery>,
    read: (resolved: DeepReadonly<AdapterQuery>) => Promise<QueryResult>,
  ): Promise<QueryResult> {
    this.assertOpen();
    const result = await read(query);
    if (presentAt !== 'latest') return result;
    return { ...result, records: result.records.map((r) => this.migrations.presentAtLatest(r)) };
  }

  // -------------------------------------------------------
  // Versions
  // -------------------------------------------------------

  async getVersions(
    id: RecordId,
    query: DeepReadonly<VersionsQuery> = {},
    opts: DeepReadonly<ExpectationOptions> = {},
  ): Promise<RecordVersion[]> {
    this.assertOpen();
    assertValidVersionsQuery(query);
    await this.checkHistoryFamily(id, opts);
    return this.adapter.getVersions(id, query);
  }

  /**
   * A record's change journal, oldest first, ungated. A missing or purged
   * record is StackNotFoundError, since a destroyed log and an empty one
   * are not the same answer. See docs/spec/journal.md § Reading it.
   */
  async getJournal(
    id: RecordId,
    query: DeepReadonly<JournalQuery> = {},
    opts: DeepReadonly<ExpectationOptions> = {},
  ): Promise<RecordJournalEntry[]> {
    this.assertOpen();
    assertValidJournalQuery(query);
    await this.checkHistoryFamily(id, opts);
    return this.adapter.getJournal(id, query);
  }

  /**
   * The governance log whole, ungated. Asks the adapter when it can answer,
   * as getStackRoster() does, and leaves it `after`: a cursor is read by
   * whoever minted it. See docs/spec/journal.md § The governance log.
   */
  async getGovernanceLog(query: DeepReadonly<GovernanceLogQuery> = {}): Promise<GovernanceLogPage> {
    this.assertOpen();
    if (this.adapter.getGovernanceLog) {
      assertGovernanceLogLimit(query.limit);
      return this.adapter.getGovernanceLog(query);
    }
    assertValidGovernanceLogQuery(query);
    const roster = await this.getStackRoster();
    if (!roster) throw noRosterRefusal();
    const journal = await this.getJournal(roster.id);
    return pageOf(await loadGovernanceLog(this, roster.id, journal), query);
  }

  async getVersion(
    id: RecordId,
    version: number,
    opts: DeepReadonly<ExpectationOptions> = {},
  ): Promise<RecordVersion | null> {
    this.assertOpen();
    await this.checkHistoryFamily(id, opts);
    return this.adapter.getVersion(id, version);
  }

  /** An untyped history read has no use for the record, so only a typed one reads it. */
  private async checkHistoryFamily(
    id: RecordId,
    opts: DeepReadonly<ExpectationOptions>,
  ): Promise<void> {
    if (opts[EXPECTATION]) checkFamily(await this.requireRecord(id), opts);
  }

  /**
   * Restore a record to a previous version by creating a new version —
   * never rewrites history. The snapshot is validated against its own
   * stored typeId, and puts back `content` and `typeId` alone: a snapshot
   * carries nothing else. See docs/spec/versioning.md § Restore semantics.
   */
  async restoreVersion(
    id: RecordId,
    version: number,
    opts: DeepReadonly<IfVersionOptions & ActorOptions & ExpectationOptions> = {},
  ): Promise<StackRecord> {
    this.assertOpen();
    const existing = await this.requireRecord(id);
    // A snapshot is validated against its own stored Type, never the
    // record's current one, so only the family is held to the expectation:
    // the record's here, and the snapshot's once it is read.
    checkFamily(existing, opts);
    assertNotSuccession(existing.typeId);
    this.refuseIfDeleted(existing);
    this.checkIfVersion(existing, opts.ifVersion);

    const target = await this.adapter.getVersion(id, version);
    if (!target) {
      throw new StackNotFoundError(`Version ${version} not found for record "${id}"`);
    }
    checkSnapshotFamily(id, target, opts);

    const type = await this.getTypeCached(target.typeId);
    if (!type) {
      throw new StackBadRequestError(`Unknown type: "${target.typeId}"`);
    }

    const errors = typedContentErrors(target.typeId, target.content, type.schema);
    if (errors.length > 0) {
      throw new StackValidationError(errors);
    }

    // Restoring is a write like any other, so it owes the checks every
    // content write pays. See docs/spec/versioning.md § Restore semantics.
    await checkContentWrite(this, this.delegationVerifier, target.typeId, target.content, existing);

    // A restore adds no containment edge and takes none away, so there is
    // no cycle for it to close and nothing for the destination checks to
    // gate. See docs/spec/versioning.md § Restore semantics.
    const change = new PendingChange('restore', {
      actor: normalizeActor(opts.actor),
      previousTypeId: existing.typeId,
    });
    const restored = await this.adapter.restoreVersion(id, version, {
      ...this.writeOptions(existing, opts),
      journal: change.journal,
    });
    this.announce(change, restored);
    return restored;
  }

  /**
   * Commit a per-record migration with caller-supplied content. Create-shaped
   * at the destination and update-shaped over the record, so it owes both
   * sets of integrity checks. See docs/spec/data-model.md § Type migrations.
   */
  async commitMigration(
    id: RecordId,
    toTypeId: TypeId,
    content: DeepReadonly<Record<string, unknown>>,
    opts: DeepReadonly<IfVersionOptions & ActorOptions> = {},
  ): Promise<StackRecord> {
    this.assertOpen();
    const existing = await this.requireRecord(id);
    this.checkIfVersion(existing, opts.ifVersion);
    return this.commitMigrationChecked(existing, toTypeId, content, opts);
  }

  /**
   * The checked migration write behind commitMigration() and migrateAll(),
   * taking the record in hand so a batch pass needs no re-read. A Migration
   * function is held to the same checks as a request body: app code is no
   * trust boundary here.
   */
  private async commitMigrationChecked(
    existing: StackRecord,
    toTypeId: TypeId,
    input: Record<string, unknown>,
    opts: IfVersionOptions & ActorOptions = {},
  ): Promise<StackRecord> {
    const id = existing.id;
    assertNotSuccession(existing.typeId);
    assertNotSuccession(toTypeId);

    const type = await this.getTypeCached(toTypeId);
    if (!type) {
      throw new StackBadRequestError(`Unknown type: "${toTypeId}". Call defineType() first.`);
    }
    const content = dropAbsentFields(input, type.schema);

    const errors = [
      ...validateReservedKeys(content),
      ...validateContentKeys(content),
      ...typedContentErrors(toTypeId, content, type.schema),
    ];
    if (errors.length > 0) {
      throw new StackValidationError(errors);
    }

    assertContentSize(content, this.capabilities.limits.contentBytes, 'Content');

    const fromFamily = baseIdOf(existing.typeId);
    const toFamily = baseIdOf(toTypeId);

    // Only create() stamps a group's first `admin`, so a record migrated
    // *into* `_group` would have an empty roster. Version-to-version within
    // the family keeps its roster. See docs/spec/data-model.md § Type migrations.
    if (toFamily === SYSTEM_TYPES.GROUP && fromFamily !== SYSTEM_TYPES.GROUP) {
      throw new StackConflictError(
        'Cannot migrate a record into _group: a group’s admin roster is stamped at creation. ' +
          'Create the group instead.',
      );
    }

    await checkContentWrite(this, this.delegationVerifier, toTypeId, content, existing);

    const change = new PendingChange('migrate', {
      actor: normalizeActor(opts.actor),
      previousTypeId: existing.typeId,
    });
    const migrated = await this.adapter.commitMigration(id, toTypeId, content, {
      ...this.writeOptions(existing, opts),
      journal: change.journal,
    });
    this.announce(change, migrated);
    return migrated;
  }

  // -------------------------------------------------------
  // Attachments
  // -------------------------------------------------------

  /**
   * Store bytes and create their `_attachment@1` metadata record, returning
   * it: `content.fileId` addresses the bytes, `id` the metadata. Uses the
   * adapter's atomic putAttachmentWithMetadata() where there is one.
   * See docs/spec/wire-format.md § Attachments.
   */
  async putAttachment(
    data: Uint8Array,
    opts: DeepReadonly<PutAttachmentOptions>,
  ): Promise<StackRecord & { content: AttachmentContent }> {
    this.assertOpen();
    assertAttachmentSize(data.byteLength, this.capabilities.limits.attachmentBytes);
    if (this.adapter.putAttachmentWithMetadata) {
      // The metadata record is written inside the adapter, so create()
      // never sees it and this is the only place it can be announced.
      const record = await this.adapter.putAttachmentWithMetadata(data, opts);
      // The one emission with no journal half of its own: the far side
      // wrote the record, so it appended the entry in that same write: a
      // server is the only writer of its own durable tiers. See
      // docs/spec/journal.md § The entry set is the event set.
      this.announce(new PendingChange('create'), record);
      return record as StackRecord & { content: AttachmentContent };
    }
    const fileId = await this.adapter.putBlob(data);
    return this.create<AttachmentContent>(
      `${SYSTEM_TYPES.ATTACHMENT}@1`,
      attachments.uploadContent(fileId, data, opts),
      { appId: opts.appId },
    );
  }

  async getAttachment(fileId: FileId): Promise<Uint8Array> {
    this.assertOpen();
    return this.adapter.getBlob(fileId);
  }

  /**
   * Every `_attachment` record describing `fileId`, earliest-recorded first.
   * Not on StackClient: it presents an access decision already made, which
   * a scoped version would only check a second, different way. See
   * docs/spec/attachments.md § Finding a `fileId`'s metadata records.
   */
  async getAttachmentRecords(
    fileId: FileId,
  ): Promise<(StackRecord & { content: AttachmentContent })[]> {
    this.assertOpen();
    const results = await queryAllPages((q) => this.query(q), {
      filter: {
        baseId: SYSTEM_TYPES.ATTACHMENT,
        ...EVERY_RECORD,
        ...(filtersContent(this.capabilities) && { content: { fileId } }),
      },
    });
    return results
      .filter((r) => (r.content as AttachmentContent).fileId === fileId)
      .sort(compareRecordedAttachments) as (StackRecord & {
      content: AttachmentContent;
    })[];
  }

  /**
   * Delete an attachment's bytes and every _attachment metadata record for
   * it, family-wide. Throws StackConflictError if any record in the stack
   * still references the file, StackNotFoundError if neither metadata
   * records nor bytes exist.
   */
  async deleteAttachment(fileId: FileId, opts: DeepReadonly<ActorOptions> = {}): Promise<void> {
    this.assertOpen();
    let deletedRecords: StackRecord[];
    if (this.adapter.deleteUnreferencedAttachmentRecords) {
      // Purged inside the adapter's own transaction, so these never reach
      // delete() and are announced here instead — from the records it
      // hands back, which are the last copies that will ever exist.
      deletedRecords = await this.adapter.deleteUnreferencedAttachmentRecords(
        fileId,
        SYSTEM_TYPES.ATTACHMENT,
      );
      const at = new Date();
      for (const record of deletedRecords) {
        this.announce(
          new PendingChange('purge', { actor: normalizeActor(opts.actor) }),
          record,
          at,
        );
      }
    } else {
      deletedRecords = await attachments.deleteUnreferencedAttachmentRecordsFallback(
        this,
        fileId,
        opts,
      );
    }

    if (!deletedRecords.length) {
      try {
        await this.adapter.getBlob(fileId);
      } catch {
        throw new StackNotFoundError(`Attachment not found: "${fileId}"`);
      }
    }

    await this.adapter.deleteBlob(fileId);
  }

  /**
   * Sweep for attachment bytes unreachable from any record — live or
   * soft-deleted — and delete bytes + metadata. Deletion goes through
   * deleteAttachment(), so a file re-referenced by sweep time is skipped,
   * not a failure. See docs/spec/attachments.md § Garbage collection.
   */
  async collectAttachmentGarbage(
    opts: DeepReadonly<CollectAttachmentGarbageOptions & ActorOptions> = {},
  ): Promise<CollectAttachmentGarbageResult> {
    this.assertOpen();
    return attachments.collectAttachmentGarbage(this, this.listBlobs, opts);
  }

  // -------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------

  /**
   * Observe every change made through this Stack, unfiltered. Async so a
   * remote stack resolves once its feed is live, making subscribe-then-query
   * gap-free. See docs/spec/events.md § Subscribing.
   */
  async subscribe(
    handler: (change: RecordChange) => void,
    opts: DeepReadonly<SubscribeOptions> = {},
  ): Promise<Unsubscribe> {
    this.assertOpen();
    if (this.adapter.writers === 'shared' && !this.relaysChanges) {
      throw new StackBadRequestError(
        'subscribe() cannot be served: others write this stack, and its adapter has no ' +
          "subscribeChanges() to relay their changes, so a stream of this client's own writes " +
          'would pass for the whole. Connect to a server that advertises a change feed, or ' +
          'poll query().',
      );
    }
    assertSinceUsable(opts.since, this.relaysChanges);
    assertValidBaseIdFilter(opts.filter);
    const unsubscribe = this.changes.subscribe(handler, opts);
    let stopRelay: Unsubscribe | undefined;
    try {
      stopRelay = await this.openRelay(handler, opts);
    } catch (err) {
      // The local half is already registered, and a failed subscribe()
      // must leave nothing behind for the caller to unsubscribe from.
      unsubscribe();
      throw err;
    }
    return () => {
      unsubscribe();
      stopRelay?.();
    };
  }

  /**
   * Ask the adapter to relay changes made elsewhere, if it can. One relay
   * per subscription, carrying its filter to the far end, which holds the
   * records that filter needs. See docs/spec/events.md § Where events come
   * from.
   */
  private async openRelay(
    handler: (change: RecordChange) => void,
    opts: DeepReadonly<SubscribeOptions>,
  ): Promise<Unsubscribe | undefined> {
    if (!this.adapter.subscribeChanges) return undefined;
    const delivery = new RelayDelivery(handler, opts);
    const stop = await this.adapter.subscribeChanges(
      {
        ...(opts.filter !== undefined && { filter: opts.filter }),
        ...(opts.since !== undefined && { since: opts.since }),
        ...(opts.includeRecords !== undefined && { includeRecords: opts.includeRecords }),
        ...(opts.onError !== undefined && { onError: opts.onError }),
        ...(opts.onReset !== undefined && { onReset: opts.onReset }),
      },
      (change) => delivery.deliver(change),
    );
    return () => {
      delivery.close();
      void stop();
    };
  }

  /** Whether a relay can be opened; whether one is needed is `writers`. */
  private get relaysChanges(): boolean {
    return typeof this.adapter.subscribeChanges === 'function';
  }

  /**
   * Flush pending writes to the underlying storage. A no-op for adapters
   * that commit on every call (SQLite, the API adapter); meaningful for
   * ones that buffer, and for checkpointing a stack that stays open —
   * close() covers the teardown case on its own.
   */
  async flush(): Promise<void> {
    this.assertOpen();
    await this.adapter.flush?.();
  }

  /**
   * Flush, then release any resources the adapter holds (connections, file
   * handles, lock files). A failed flush still releases them before it
   * propagates: an unwritable stack must not also leak a lock file.
   * See docs/spec/adapters.md § Lifecycle.
   */
  async close(): Promise<void> {
    if (this.closed) return;
    // Marked closed up front so a failed flush can't leave the stack
    // half-open and invite a second close() onto an already-closed adapter.
    // Flushes through the adapter directly, past the now-tripped guard.
    this.closed = true;
    this.changes.closeAll();
    try {
      await this.adapter.flush?.();
    } finally {
      await this.adapter.close?.();
    }
  }

  /** Throws once close() has run. */
  private assertOpen(): void {
    if (this.closed) throw new UseAfterCloseError();
  }

  // -------------------------------------------------------
  // Grants
  // -------------------------------------------------------

  /**
   * Create a `_grant` authorizing `grantee` to take `actions` on `baseId`'s
   * family. An app's `-own` is read as the bare verb when it acts for
   * someone, so grant it the types it needs, not the narrowest-looking
   * suffix. See docs/spec/access-control.md § Type-level grants.
   */
  async grantType(
    baseId: BaseId,
    grant: DeepReadonly<TypeGrant>,
  ): Promise<StackRecord & { content: GrantContent }> {
    this.assertOpen();
    return typeGrants.grantType(this, baseId, grant);
  }

  /**
   * List `_grant` records: all of them, or those `grantType()` would have
   * written for the same grantee. The `entity` arm instead lists what
   * currently applies to that entity, so it is not a preview of what
   * `revokeType()` would withdraw. See docs/spec/access-control.md § Listing
   * and revoking.
   */
  async listTypeGrants(
    query?: DeepReadonly<GrantQuery>,
  ): Promise<(StackRecord & { content: GrantContent })[]> {
    this.assertOpen();
    return typeGrants.listTypeGrants(this, query);
  }

  /**
   * The inverse of grantType(): soft-deletes the matching `_grant` records,
   * grantee and actions matched exactly, and returns them. Matching nothing
   * is not an error, so re-running a revocation stays safe.
   * See docs/spec/access-control.md § Listing and revoking.
   */
  async revokeType(
    baseId: BaseId,
    grant: DeepReadonly<TypeGrant>,
  ): Promise<(StackRecord & { content: GrantContent })[]> {
    this.assertOpen();
    return typeGrants.revokeType(this, baseId, grant);
  }

  // -------------------------------------------------------
  // App installs
  // -------------------------------------------------------

  /**
   * What applying `manifest` for the key `did` would change, for the owner
   * to review before installApp(). Writes nothing. Refuses outright what no
   * approval could make valid: a type outside the app's own namespace and
   * the commons, a request the grant rules refuse, or a `did` already
   * registered to a different app. See docs/spec/apps.md § Plan, then apply.
   */
  async planInstall(
    submitted: DeepReadonly<AppManifest>,
    opts: DeepReadonly<{ did: EntityId }>,
  ): Promise<InstallPlan> {
    this.assertOpen();
    return apps.planInstall(this, submitted, opts);
  }

  /**
   * Apply an approved manifest: its types, the key's `_app` card, the
   * `_install` Record and every linked key's grants — refused with
   * StackConflictError unless it still plans to `opts.fingerprint`, the
   * plan the owner approved. See docs/spec/apps.md § Plan, then apply.
   */
  async installApp(
    manifest: DeepReadonly<AppManifest>,
    opts: DeepReadonly<InstallAppOptions>,
  ): Promise<StackRecord & { content: InstallContent }> {
    this.assertOpen();
    return apps.installApp(this, manifest, opts);
  }

  /**
   * Withdraw every grant an install produced and soft-delete it. The app's
   * records and `_app` cards stay: the data is the owner's, and the cards
   * are what its records' attribution resolves through. Returns the
   * install's tombstone. See docs/spec/apps.md § Uninstalling.
   */
  async uninstallApp(appId: AppId): Promise<StackRecord & { content: InstallContent }> {
    this.assertOpen();
    return apps.uninstallApp(this, appId);
  }

  // -------------------------------------------------------
  // Private helpers
  // -------------------------------------------------------

  /**
   * Fast-fail for the ifVersion precondition using the already-fetched
   * record. The adapter re-checks atomically at write time (the source of
   * truth for concurrent writers) — this just skips validation and
   * snapshotting work when the mismatch is already visible.
   */
  private checkIfVersion(existing: StackRecord, ifVersion: number | undefined): void {
    if (ifVersion === undefined || existing.version === ifVersion) return;
    throw new StackVersionConflictError(
      `Record "${existing.id}" is at version ${existing.version}, expected ${ifVersion}`,
      existing.id,
      ifVersion,
      existing.version,
    );
  }

  /**
   * The options every version-bumping adapter write carries — precondition,
   * prior-state snapshot and actor — taken together so a new verb cannot
   * omit one. See docs/spec/versioning.md § Version history.
   */
  private writeOptions(existing: StackRecord, opts: IfVersionOptions & ActorOptions) {
    return {
      ifVersion: opts.ifVersion,
      snapshot: this.buildVersionSnapshot(existing),
      actor: normalizeActor(opts.actor),
    };
  }

  /**
   * A record's prior state for the version it is about to leave: `content`
   * and the `typeId` it is read under, which only a snapshot keeps. The
   * journal keeps everything else. See docs/spec/versioning.md § Version
   * history.
   */
  private buildVersionSnapshot(record: StackRecord): RecordVersion {
    return {
      version: record.version,
      typeId: record.typeId,
      content: record.content,
      updatedAt: record.updatedAt,
      ...(record.createdBy && { createdBy: record.createdBy }),
      ...(record.updatedBy && { updatedBy: record.updatedBy }),
    };
  }
}

/** Every registered version of the named families, as concrete TypeIds. */
function typeIdsOfFamilies(
  types: DeepReadonly<StackType[]>,
  baseIds: DeepReadonly<string[]>,
): TypeId[] {
  return types.filter((t) => baseIds.includes(t.baseId)).map((t) => t.id);
}
