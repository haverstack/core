/**
 * The engine-independent half of a SQLite-backed StackRecordAdapter: the
 * capability declaration and the delegation of all twenty-three
 * StackRecordAdapter methods onto SharedSqlRecordLogic. Every method here
 * is a forward with no engine-specific content, so an adapter that owns a
 * SqlExecutor already knows how to answer all of them.
 *
 * What a concrete adapter is left to supply is exactly what differs
 * between bindings: constructing the database handle, applying the
 * schema, and its own lifecycle (flush/close) — hence those two being the
 * only abstract members.
 *
 * Lives in record.js's barrel rather than index.js's, so an adapter that
 * imports it never pulls in token-logic.ts's `node:crypto` — see the note
 * at the top of record.ts.
 */

import type {
  JournalQuery,
  VersionsQuery,
  RecordJournalEntry,
  StackType,
  TypeId,
  BaseId,
  FileId,
  RecordVersion,
  StackRecord,
  QueryResult,
  AssociationEdit,
  AuthorityAssociation,
  DataAssociation,
  StackCapabilities,
  ConfigContent,
  DeepReadonly,
} from '@haverstack/core';
import type {
  AdapterQuery,
  StackRecordAdapter,
  AspectWriteOptions,
  ElementWriteOptions,
  JournalOptions,
  MutateOptions,
  Reach,
  RecordHistory,
  StoreWriters,
} from '@haverstack/core/adapter';
import { SYSTEM_TYPES } from '@haverstack/core';
import { trackWrites } from '@haverstack/core/adapter';
import type { SqlExecutor } from './executor.js';
import { SharedSqlRecordLogic } from './record-logic.js';

/**
 * What every engine running SharedSqlRecordLogic's query builder supports.
 * It describes the shared SQL, not the binding, so it is the same for each
 * of them — an engine whose SQLite build lacked FTS5 would override
 * `filter.search` rather than restate the whole declaration.
 */
export const SQLITE_RECORD_CAPABILITIES: StackCapabilities = {
  filter: {
    content: 'path',
    contentPresent: true,
    contentByType: true,
    search: true,
  },
  sort: {
    fields: ['createdAt', 'updatedAt', 'version'],
    contentField: true,
    contentFieldByType: true,
  },
  limits: {
    attachmentBytes: null,
    contentBytes: null,
  },
};

export abstract class SharedSqlRecordAdapter implements StackRecordAdapter {
  readonly capabilities: StackCapabilities = SQLITE_RECORD_CAPABILITIES;

  /** Held rather than queried, so it answers after close(). */
  private owner: string;

  /** Each engine holds its database for one process; see docs/spec/adapters.md § Concurrency & storage ownership. */
  readonly writers: StoreWriters = 'owner';

  private readonly record: SharedSqlRecordLogic;

  /** Moved by every write method; see head(). */
  private readonly written = trackWrites(this);

  protected constructor(exec: SqlExecutor, config: ConfigContent) {
    this.record = new SharedSqlRecordLogic({ exec });
    this.owner = config.ownerEntityId;
  }

  get ownerEntityId(): string {
    return this.owner;
  }

  async head(): Promise<string> {
    return this.written.read();
  }

  // -------------------------------------------------------
  // Records
  // -------------------------------------------------------

  createRecord(
    record: DeepReadonly<StackRecord>,
    opts?: DeepReadonly<JournalOptions>,
  ): Promise<StackRecord> {
    return this.record.createRecord(record, opts);
  }

  importRecord(
    record: DeepReadonly<StackRecord>,
    history: DeepReadonly<RecordHistory>,
  ): Promise<StackRecord> {
    return this.record.importRecord(record, history);
  }

  getRecord(id: string): Promise<StackRecord | null> {
    return this.record.getRecord(id);
  }

  async patchContent(
    id: string,
    patch: DeepReadonly<Record<string, unknown | null>>,
    opts?: DeepReadonly<MutateOptions>,
  ): Promise<StackRecord> {
    const record = await this.record.patchContent(id, patch, opts);
    if (id === SYSTEM_TYPES.CONFIG) this.owner = (record.content as ConfigContent).ownerEntityId;
    return record;
  }

  setParent(
    id: string,
    parentId: string | null,
    opts?: DeepReadonly<AspectWriteOptions>,
  ): Promise<StackRecord> {
    return this.record.setParent(id, parentId, opts);
  }

  setUnlisted(
    id: string,
    unlisted: boolean,
    opts?: DeepReadonly<AspectWriteOptions>,
  ): Promise<StackRecord> {
    return this.record.setUnlisted(id, unlisted, opts);
  }

  deleteRecord(
    id: string,
    opts?: DeepReadonly<{ purge?: boolean } & MutateOptions>,
  ): Promise<StackRecord | null> {
    return this.record.deleteRecord(id, opts);
  }

  undeleteRecord(id: string, opts?: DeepReadonly<MutateOptions>): Promise<StackRecord> {
    return this.record.undeleteRecord(id, opts);
  }

  restoreVersion(
    id: string,
    version: number,
    opts?: DeepReadonly<MutateOptions>,
  ): Promise<StackRecord> {
    return this.record.restoreVersion(id, version, opts);
  }

  commitMigration(
    id: string,
    toTypeId: TypeId,
    content: DeepReadonly<Record<string, unknown>>,
    opts?: DeepReadonly<MutateOptions>,
  ): Promise<StackRecord> {
    return this.record.commitMigration(id, toTypeId, content, opts);
  }

  queryRecords(query: DeepReadonly<AdapterQuery>): Promise<QueryResult> {
    return this.record.queryRecords(query);
  }

  queryReadable(
    query: DeepReadonly<AdapterQuery>,
    reach: DeepReadonly<Reach>,
  ): Promise<QueryResult> {
    return this.record.queryReadable(query, reach);
  }

  deleteUnreferencedAttachmentRecords(
    fileId: FileId,
    metadataBaseId: BaseId,
  ): Promise<StackRecord[]> {
    return this.record.deleteUnreferencedAttachmentRecords(fileId, metadataBaseId);
  }

  // -------------------------------------------------------
  // Versions
  // -------------------------------------------------------

  getVersions(id: string, query?: DeepReadonly<VersionsQuery>): Promise<RecordVersion[]> {
    return this.record.getVersions(id, query);
  }

  getVersion(id: string, version: number): Promise<RecordVersion | null> {
    return this.record.getVersion(id, version);
  }

  // -------------------------------------------------------
  // Change journal
  // -------------------------------------------------------

  getJournal(id: string, query?: DeepReadonly<JournalQuery>): Promise<RecordJournalEntry[]> {
    return this.record.getJournal(id, query);
  }

  // -------------------------------------------------------
  // Types
  // -------------------------------------------------------

  saveType(type: DeepReadonly<StackType>): Promise<void> {
    return this.record.saveType(type);
  }

  getType(id: TypeId): Promise<StackType | null> {
    return this.record.getType(id);
  }

  listTypes(): Promise<StackType[]> {
    return this.record.listTypes();
  }

  // -------------------------------------------------------
  // Associations and permissions
  // -------------------------------------------------------

  editAssociations(
    id: string,
    edits: DeepReadonly<AssociationEdit[]>,
    opts?: DeepReadonly<ElementWriteOptions<DataAssociation>>,
  ): Promise<StackRecord> {
    return this.record.editAssociations(id, edits, opts);
  }

  setAssociations(
    id: string,
    associations: DeepReadonly<DataAssociation[]>,
    opts?: DeepReadonly<ElementWriteOptions<DataAssociation>>,
  ): Promise<StackRecord> {
    return this.record.setAssociations(id, associations, opts);
  }

  editAccess(
    id: string,
    edits: DeepReadonly<AssociationEdit[]>,
    opts?: DeepReadonly<ElementWriteOptions<AuthorityAssociation>>,
  ): Promise<StackRecord> {
    return this.record.editAccess(id, edits, opts);
  }

  setAccess(
    id: string,
    permissions: DeepReadonly<AuthorityAssociation[]>,
    opts?: DeepReadonly<ElementWriteOptions<AuthorityAssociation>>,
  ): Promise<StackRecord> {
    return this.record.setAccess(id, permissions, opts);
  }

  // -------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------

  abstract flush(): Promise<void>;
  abstract close(): Promise<void>;
}
