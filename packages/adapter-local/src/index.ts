/**
 * Haverstack — Local Adapter
 * -------------------------------------------------------
 * Convenience StackAdapter that combines NativeSQLiteRecordAdapter
 * (records, types, versions, associations) with DiskBlobAdapter
 * (binary attachments stored next to the DB). Bearer-token methods
 * are exposed too, as a convenience for server implementations, but
 * backed by a separate NativeTokenStore — see below.
 *
 * For most local use cases this is the only package you need.
 * If you want a different blob backend (e.g. S3), import
 * NativeSQLiteRecordAdapter and DiskBlobAdapter separately and
 * compose them with combineAdapters() from @haverstack/core/adapter.
 */

import { dirname, join } from 'path';
import type {
  JournalQuery,
  VersionsQuery,
  RecordJournalEntry,
  StackRecord,
  StackType,
  TypeId,
  BaseId,
  RecordVersion,
  Actor,
  QueryResult,
  AssociationEdit,
  RecordId,
  FileId,
  AuthorityAssociation,
  DataAssociation,
  StackCapabilities,
  DeepReadonly,
} from '@haverstack/core';
import type {
  AdapterQuery,
  StackAdapter,
  BlobInfo,
  BlobsQuery,
  StackBlobAdapter,
  AspectWriteOptions,
  ElementWriteOptions,
  JournalOptions,
  MutateOptions,
  Reach,
  RecordHistory,
  StoreWriters,
} from '@haverstack/core/adapter';
import { combinedHead } from '@haverstack/core/adapter';
import type { TokenSession, TokenInfo } from '@haverstack/core/wire';
import {
  NativeSQLiteRecordAdapter,
  NativeTokenStore,
  defaultTokenStorePath,
  type NativeSQLiteRecordAdapterOpenOptions,
} from '@haverstack/record-adapter-sqlite';
import { DiskBlobAdapter } from '@haverstack/blob-adapter-disk';

export {
  NativeSQLiteRecordAdapter,
  NativeTokenStore,
  defaultTokenStorePath,
} from '@haverstack/record-adapter-sqlite';
export type {
  NativeSQLiteRecordAdapterOpenOptions,
  OwnerEntityIdInput,
  StoreCreateMode,
  NativeTokenStoreOpenOptions,
} from '@haverstack/record-adapter-sqlite';
export type { TokenSession, TokenInfo } from '@haverstack/core/wire';
export { DiskBlobAdapter } from '@haverstack/blob-adapter-disk';
export type { DiskBlobAdapterOptions } from '@haverstack/blob-adapter-disk';

// -------------------------------------------------------
// Option types
// -------------------------------------------------------

/** Same shape as NativeSQLiteRecordAdapter's: LocalAdapter adds only blob storage. */
export type LocalAdapterOpenOptions = NativeSQLiteRecordAdapterOpenOptions;

// -------------------------------------------------------
// LocalAdapter
// -------------------------------------------------------

/**
 * Full StackAdapter backed by native SQLite (records) and the local
 * filesystem (blobs). Also exposes token management methods for server
 * implementations, backed by a NativeTokenStore in a separate sibling
 * file (`<path>.tokens`) — opened lazily on first use, so plain
 * single-app embedded use that never touches tokens never creates it.
 */
export class LocalAdapter implements StackAdapter {
  private tokenStore?: NativeTokenStore;

  private constructor(
    private readonly record: NativeSQLiteRecordAdapter,
    private readonly blob: StackBlobAdapter,
    private readonly dbPath: string,
    private readonly force: boolean | undefined,
  ) {}

  /**
   * Opens or creates the local stack at `opts.path` according to `opts.create`;
   * see NativeSQLiteRecordAdapter.open() for the modes and owner checks.
   */
  static async open(opts: DeepReadonly<LocalAdapterOpenOptions>): Promise<LocalAdapter> {
    const record = await NativeSQLiteRecordAdapter.open(opts);
    const blob = new DiskBlobAdapter({ dir: join(dirname(opts.path), 'attachments') });
    return new LocalAdapter(record, blob, opts.path, opts.force);
  }

  private async getTokenStore(): Promise<NativeTokenStore> {
    if (!this.tokenStore) {
      this.tokenStore = await NativeTokenStore.open({
        path: defaultTokenStorePath(this.dbPath),
        force: this.force,
      });
    }
    return this.tokenStore;
  }

  // -------------------------------------------------------
  // StackRecordAdapter
  // -------------------------------------------------------

  get capabilities(): StackCapabilities {
    return this.record.capabilities;
  }

  get ownerEntityId(): string {
    return this.record.ownerEntityId;
  }

  get writers(): StoreWriters {
    return this.record.writers;
  }

  async createRecord(
    record: DeepReadonly<StackRecord>,
    opts?: DeepReadonly<JournalOptions>,
  ): Promise<StackRecord> {
    return this.record.createRecord(record, opts);
  }

  async importRecord(
    record: DeepReadonly<StackRecord>,
    history: DeepReadonly<RecordHistory>,
  ): Promise<StackRecord> {
    return this.record.importRecord(record, history);
  }

  async getRecord(id: RecordId): Promise<StackRecord | null> {
    return this.record.getRecord(id);
  }

  async patchContent(
    id: RecordId,
    patch: DeepReadonly<Record<string, unknown | null>>,
    opts?: DeepReadonly<MutateOptions>,
  ): Promise<StackRecord> {
    return this.record.patchContent(id, patch, opts);
  }

  async setParent(
    id: RecordId,
    parentId: RecordId | null,
    opts?: DeepReadonly<AspectWriteOptions>,
  ): Promise<StackRecord> {
    return this.record.setParent(id, parentId, opts);
  }

  async setUnlisted(
    id: RecordId,
    unlisted: boolean,
    opts?: DeepReadonly<AspectWriteOptions>,
  ): Promise<StackRecord> {
    return this.record.setUnlisted(id, unlisted, opts);
  }

  async deleteRecord(
    id: RecordId,
    opts?: DeepReadonly<{ purge?: boolean } & MutateOptions>,
  ): Promise<StackRecord | null> {
    return this.record.deleteRecord(id, opts);
  }

  async undeleteRecord(id: RecordId, opts?: DeepReadonly<MutateOptions>): Promise<StackRecord> {
    return this.record.undeleteRecord(id, opts);
  }

  async queryRecords(query: DeepReadonly<AdapterQuery>): Promise<QueryResult> {
    return this.record.queryRecords(query);
  }

  async queryReadable(
    query: DeepReadonly<AdapterQuery>,
    reach: DeepReadonly<Reach>,
  ): Promise<QueryResult> {
    return this.record.queryReadable(query, reach);
  }

  async deleteUnreferencedAttachmentRecords(
    fileId: FileId,
    metadataBaseId: BaseId,
  ): Promise<StackRecord[]> {
    return this.record.deleteUnreferencedAttachmentRecords(fileId, metadataBaseId);
  }

  async editAssociations(
    id: RecordId,
    edits: DeepReadonly<AssociationEdit[]>,
    opts?: DeepReadonly<ElementWriteOptions<DataAssociation>>,
  ): Promise<StackRecord> {
    return this.record.editAssociations(id, edits, opts);
  }

  async setAssociations(
    id: RecordId,
    associations: DeepReadonly<DataAssociation[]>,
    opts?: DeepReadonly<ElementWriteOptions<DataAssociation>>,
  ): Promise<StackRecord> {
    return this.record.setAssociations(id, associations, opts);
  }

  async editAccess(
    id: RecordId,
    edits: DeepReadonly<AssociationEdit[]>,
    opts?: DeepReadonly<ElementWriteOptions<AuthorityAssociation>>,
  ): Promise<StackRecord> {
    return this.record.editAccess(id, edits, opts);
  }

  async setAccess(
    id: RecordId,
    permissions: DeepReadonly<AuthorityAssociation[]>,
    opts?: DeepReadonly<ElementWriteOptions<AuthorityAssociation>>,
  ): Promise<StackRecord> {
    return this.record.setAccess(id, permissions, opts);
  }

  async getJournal(
    id: RecordId,
    query?: DeepReadonly<JournalQuery>,
  ): Promise<RecordJournalEntry[]> {
    return this.record.getJournal(id, query);
  }

  async getVersions(id: RecordId, query?: DeepReadonly<VersionsQuery>): Promise<RecordVersion[]> {
    return this.record.getVersions(id, query);
  }

  async getVersion(id: RecordId, version: number): Promise<RecordVersion | null> {
    return this.record.getVersion(id, version);
  }

  async restoreVersion(
    id: RecordId,
    version: number,
    opts?: DeepReadonly<MutateOptions>,
  ): Promise<StackRecord> {
    return this.record.restoreVersion(id, version, opts);
  }

  async commitMigration(
    id: RecordId,
    toTypeId: TypeId,
    content: DeepReadonly<Record<string, unknown>>,
    opts?: DeepReadonly<MutateOptions>,
  ): Promise<StackRecord> {
    return this.record.commitMigration(id, toTypeId, content, opts);
  }

  async saveType(type: DeepReadonly<StackType>): Promise<void> {
    return this.record.saveType(type);
  }

  async getType(id: TypeId): Promise<StackType | null> {
    return this.record.getType(id);
  }

  async listTypes(): Promise<StackType[]> {
    return this.record.listTypes();
  }

  // -------------------------------------------------------
  // StackBlobAdapter
  // -------------------------------------------------------

  async putBlob(data: Uint8Array): Promise<FileId> {
    return this.blob.putBlob(data);
  }

  async getBlob(fileId: FileId): Promise<Uint8Array> {
    return this.blob.getBlob(fileId);
  }

  async deleteBlob(fileId: FileId): Promise<void> {
    return this.blob.deleteBlob(fileId);
  }

  /** DiskBlobAdapter always implements this — LocalAdapter always constructs one. */
  async listBlobs(query?: DeepReadonly<BlobsQuery>): Promise<BlobInfo[]> {
    return this.blob.listBlobs!(query);
  }

  /** One head for the database and the attachments beside it; DiskBlobAdapter has one too. */
  async head(): Promise<string> {
    return combinedHead(await this.record.head(), await this.blob.head!());
  }

  // -------------------------------------------------------
  // Tokens (server-implementation convenience, backed by a separate file)
  // -------------------------------------------------------

  async createToken(
    actor: DeepReadonly<Actor>,
    opts?: DeepReadonly<{ label?: string; expiresAt?: Date }>,
  ): Promise<{ id: string; token: string }> {
    const store = await this.getTokenStore();
    return store.createToken(actor, opts);
  }

  async lookupToken(token: string): Promise<TokenSession | null> {
    const store = await this.getTokenStore();
    return store.lookupToken(token);
  }

  async listTokens(): Promise<TokenInfo[]> {
    const store = await this.getTokenStore();
    return store.listTokens();
  }

  async revokeToken(id: string): Promise<void> {
    const store = await this.getTokenStore();
    return store.revokeToken(id);
  }

  // -------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------

  async flush(): Promise<void> {
    await this.record.flush?.();
    await this.blob.flush?.();
  }

  async close(): Promise<void> {
    await this.record.close?.();
    await this.blob.close?.();
    await this.tokenStore?.close();
  }
}

export { combineAdapters } from '@haverstack/core/adapter';
