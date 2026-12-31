/**
 * @haverstack/core
 * -------------------------------------------------------
 * Core library for Haverstack — portable personal data stack.
 *
 * Exports the Stack class, the app/plugin-facing data types, and the
 * general-purpose utilities every caller needs. Audience-specific surfaces
 * live behind their own subpaths, and every export has exactly one home —
 * nothing here is repeated in a subpath, or the reverse:
 *   ./did      — key generation, custody and signing (did:key)
 *   ./wire     — the request encoding, auth handshake, token store and
 *                attachment-download policy shared by both sides of a
 *                client/server connection
 *   ./adapter  — the interfaces a storage adapter implements
 *   ./seal     — content encrypted before the host sees it
 *   ./testing  — the in-memory MemoryAdapter for tests
 * Storage adapters are published as separate packages — adapter-local,
 * adapter-api, record-adapter-sqlite, record-adapter-do-sqlite,
 * blob-adapter-disk and blob-adapter-s3, all under @haverstack/.
 */

// Core class and client interface
export { Stack } from './stack/stack.js';
export { ScopedStack } from './scoped-stack/scoped-stack.js';
export type {
  StackClient,
  CreateRecordOptions,
  BackdatableCreateRecordOptions,
  StackOptions,
  DefineTypeOptions,
  GetRecordOptions,
  DeleteRecordOptions,
  DeleteResult,
  CollectAttachmentGarbageOptions,
  CollectAttachmentGarbageResult,
  MigrateAllOptions,
} from './stack/client.js';
export type {
  AppManifest,
  InstallAppOptions,
  InstallPlan,
  InstallRequestResult,
  ForeignRequest,
  TypeChange,
} from './install.js';
export { isPlanEmpty } from './install.js';

// Type handles
export { typeHandle, migration } from './type-handle.js';
export type {
  MigrationBuilder,
  MigrationFields,
  DeclaredFields,
  Origin,
} from './migration-fields.js';
export type {
  TypeHandle,
  Migration,
  ContentOf,
  StoredContentOf,
  UnlistedValue,
} from './type-handle.js';

// Collections
export { MisfitError } from './collection.js';
export type {
  Collection,
  CollectionRecord,
  CollectionPage,
  CollectionQuery,
  CollectionChange,
  CollectionSubscribeOptions,
  CollectionVersion,
  CollectionVersions,
  ContentPatch,
  ContentPathOf,
  Misfit,
  SortableFieldOf,
  StoredContent,
  VersionMisfit,
} from './collection.js';

// The error taxonomy
export {
  StackError,
  StackValidationError,
  StackMigrationError,
  StackPermissionError,
  StackNotFoundError,
  StackConflictError,
  StackVersionConflictError,
  StackBadRequestError,
  StackSchemaDriftError,
  StackPayloadTooLargeError,
  StackTimeoutError,
} from './errors.js';
// Local errors outside the taxonomy — no wire representation, and no
// `Stack` prefix. See docs/spec/wire-format.md § The taxonomy root.
export {
  UseAfterCloseError,
  InvalidAdapterError,
  ScopeUnavailableError,
  DelegationRefusedError,
} from './errors.js';
export type { StackErrorCode } from './errors.js';

// Types
export type {
  RecordId,
  TypeId,
  BaseId,
  FileId,
  EntityId,
  AppId,
  AttachmentContent,
  StackRecord,
  RecordVersion,
  RecordJournalEntry,
  JournalQuery,
  GovernanceLogEntry,
  GovernanceLogPage,
  GovernanceLogQuery,
  VersionsQuery,
  Actor,
  ActorOptions,
  RecordVerb,
  VerifiedDelegation,
  VerifiedRecordDelegation,
  VerifiedSuccession,
  DelegationVerifier,
  Session,
  ChangeKind,
  ChangeOp,
  ChangeActor,
  RecordChange,
  ChangeFilter,
  SubscribeOptions,
  Unsubscribe,
  StackType,
  TypeSchema,
  FieldDef,
  ScalarFieldDef,
  EnumFieldDef,
  ArrayFieldDef,
  ObjectFieldDef,
  ScalarFieldKind,
  Association,
  TagAssociation,
  AttachmentAssociation,
  RelationshipAssociation,
  PermissionAssociation,
  Grantee,
  GroupRole,
  AnyoneAssociation,
  AuthorityAssociation,
  DataAssociation,
  AssociationChange,
  AssociationEdit,
  RelationshipTarget,
  RecordTarget,
  EntityTarget,
  ExternalTarget,
  StackQuery,
  RecordFilter,
  RelatedToFilter,
  AttachmentFilter,
  RelationshipTargetPattern,
  QuerySort,
  ContentArm,
  ContentSortKey,
  NativeSortField,
  QueryResult,
  DateRange,
  StackCapabilities,
  ContentFilterReach,
  MissingCapability,
  IfVersionOptions,
  EntityContent,
  AppContent,
  GroupContent,
  GrantAction,
  GrantContent,
  GrantGrantee,
  InstallContent,
  InstallMigration,
  InstallRequest,
  RevocationContent,
  SuccessionContent,
  CharterAction,
  CharterContent,
  CharterRule,
  TypeGrant,
  PutAttachmentOptions,
  ConfigContent,
  DeepReadonly,
} from './types/index.js';

export type { GrantQuery } from './grants.js';
export { CHARTER_TEMPLATES, charterOptionId } from './charters.js';
export type { CharterChange } from './charters.js';

export { SYSTEM_TYPES, NATIVE_SORT_FIELDS } from './types/index.js';

// Utilities

// No in-repo caller: client-minted IDs are the default per spec, and an app
// needing the ID before the write round-trips has to mint one itself.
export { generateId } from './id.js';
export { hashSchema, isCompatible } from './schema.js';
export type { SchemaDriftViolation } from './schema.js';
export type { ValidationError } from './validate.js';
export { applyMergePatch } from './merge.js';
export { copy } from './copy.js';
export { isAuthorityAssociation } from './associations/identity.js';
