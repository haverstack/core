/**
 * Stack errors — the error taxonomy
 * -------------------------------------------------------
 * Every error a Stack operation can raise, in one place. The hierarchy has
 * a single root so a server's error middleware can ask one question —
 * `instanceof StackError` — before serializing a wire body, and each
 * subclass carries its wire discriminator as an instance `code`.
 *
 * Several errors sit deliberately outside that root (UseAfterCloseError,
 * InvalidAdapterError, OwnerMismatchError, ElementSetMovedError, ScopeUnavailableError, and — in their own
 * modules — IdGenerationError, InvalidDidError, InvalidAuthChallengeError,
 * StoredVersionError and MisfitError): they report a local programming error, malformed
 * local input or an assembled topology, not a state a request can be in, so
 * no server ever responds with one.
 *
 * The `Stack` prefix is reserved for the taxonomy: a class named
 * `Stack…Error` extends StackError, and nothing else carries the prefix.
 */

import { baseIdOf, parseTypeId } from './schema.js';
import type { SchemaDriftViolation } from './schema.js';
import type { ValidationError } from './validate.js';
import type {
  DeepReadonly,
  EntityId,
  MissingCapability,
  StackRecord,
  TypeId,
} from './types/index.js';
import { own } from './own.js';

/**
 * The wire-protocol discriminator vocabulary, one code per Stack-domain
 * error class. Lives here rather than in @haverstack/wire-types because the
 * classes that carry these codes are defined here; wire-types re-exports it
 * as WireErrorCode. See docs/spec/wire-format.md § Wire error body.
 */
export type StackErrorCode =
  | 'bad_request'
  | 'permission'
  | 'not_found'
  | 'conflict'
  | 'version_conflict'
  | 'validation'
  | 'migration'
  | 'schema_drift'
  | 'payload_too_large'
  | 'timeout';

/**
 * Root of the taxonomy: `instanceof StackError` is the one question a
 * server's error middleware asks, and each subclass's `code` makes
 * serialization a lookup. Subclasses add no hierarchy, and keep their state
 * in plain fields. See docs/spec/wire-format.md § The taxonomy root.
 */
export abstract class StackError extends Error {
  abstract readonly code: StackErrorCode;
}

const CONTENT_INVALID = 'Content validation failed';
export const ARGUMENTS_INVALID = 'Invalid arguments';
export const SCHEMA_INVALID = 'Schema validation failed';

/**
 * `header` names what was validated — record content, or the arguments a
 * call was given — so a refusal of `editAssociations(id, [])` doesn't read as
 * a content failure. It is one line: the wire rebuilds it from the message's
 * first. Only the message varies: `code` is the contract.
 */
export class StackValidationError extends StackError {
  static readonly code = 'validation' as const;
  override readonly code = StackValidationError.code;
  readonly errors: ValidationError[];

  constructor(errors: DeepReadonly<ValidationError[]>, header: string = CONTENT_INVALID) {
    super(`${header}:\n` + errors.map((e) => `  ${e.path}: ${e.message}`).join('\n'));
    this.name = 'StackValidationError';
    this.errors = own<ValidationError[]>(errors);
  }
}

export class StackMigrationError extends StackError {
  static readonly code = 'migration' as const;
  override readonly code = StackMigrationError.code;
  constructor(message: string) {
    super(message);
    this.name = 'StackMigrationError';
  }
}

/** Thrown by ScopedStack when a requester lacks permission for the operation. */
export class StackPermissionError extends StackError {
  static readonly code = 'permission' as const;
  override readonly code = StackPermissionError.code;
  constructor(message: string) {
    super(message);
    this.name = 'StackPermissionError';
  }
}

/** Thrown when a record (or specific version) does not exist. */
export class StackNotFoundError extends StackError {
  static readonly code = 'not_found' as const;
  override readonly code = StackNotFoundError.code;
  constructor(message: string) {
    super(message);
    this.name = 'StackNotFoundError';
  }
}

/** Thrown when an operation cannot proceed due to a constraint violation (e.g. deleting an attachment that is still referenced). */
export class StackConflictError extends StackError {
  static readonly code = 'conflict' as const;
  override readonly code = StackConflictError.code;
  constructor(message: string) {
    super(message);
    this.name = 'StackConflictError';
  }
}

/**
 * The refusal a mutation of a soft-deleted record earns, from `Stack` or
 * from inside an adapter's aspect write: one message, wherever it is asked.
 * See docs/spec/versioning.md § Mutations are refused, not applied to a tombstone.
 */
export const softDeletedRefusal = (id: string): StackConflictError =>
  new StackConflictError(`Record "${id}" is soft-deleted; undelete it before mutating it.`);

/** The part of a record a migration's errors name: which one, and where it is stored. */
export type Migrating = Pick<StackRecord, 'id' | 'typeId'>;

const migrationContext = (record: Migrating, toId: TypeId): string =>
  `Record "${record.id}" could not be migrated from "${record.typeId}" to "${toId}"`;

/**
 * The refusal for a record no registered migration carries to `toId`, made
 * before anything runs: one message wherever it is asked, with the asking
 * site's `hint` after it. See docs/spec/data-model.md § Type migrations.
 */
export const unbridgedRefusal = (
  record: Migrating,
  toId: TypeId,
  hint?: string,
): StackMigrationError =>
  new StackMigrationError(
    `Record "${record.id}" is stored at "${record.typeId}", and no migration passed to ` +
      `Stack.open() carries it to "${toId}".` +
      (hint ? ` ${hint}` : ''),
  );

/**
 * The phrasing of a record stored past the version a reader works at: a
 * phrase, since `MisfitError`, outside the taxonomy, states it too.
 */
export const newerThan = (record: Migrating, thanId: TypeId): string =>
  `Record "${record.id}" is stored at "${record.typeId}", newer than "${thanId}"`;

/**
 * What stopped a record's registered migration, located once, where it
 * runs: a `StackError` keeps its class, anything else is stated as a
 * `StackMigrationError`, and either is restated naming the record and both
 * TypeIds. See docs/spec/data-model.md § Type migrations.
 */
export const locatedError = (thrown: unknown, record: Migrating, toId: TypeId): StackError => {
  const base =
    thrown instanceof StackError
      ? thrown
      : new StackMigrationError(thrown instanceof Error ? thrown.message : String(thrown));
  return restated(base, `${migrationContext(record, toId)}: ${base.message}`, thrown);
};

/**
 * A copy of `err` saying `message`, with its class and fields, `cause` as
 * its cause, and the trace of `cause` (or else `err`) under its own header.
 * See docs/spec/wire-format.md § The taxonomy root.
 */
const restated = (err: StackError, message: string, cause: unknown): StackError => {
  const trace = cause instanceof Error ? cause : err;
  const own = { writable: true, configurable: true };
  return Object.create(Object.getPrototypeOf(err), {
    ...Object.getOwnPropertyDescriptors(err),
    message: { ...own, value: message },
    stack: { ...own, value: locatedStack(trace, `${err.name}: ${message}`) },
    cause: { ...own, value: cause },
  }) as StackError;
};

/**
 * `trace`'s frames under `header`: `cause` serves code that follows it, but
 * a logger prints `stack` alone. V8 heads a stack with its error's name and
 * message, which is replaced; other engines list frames alone, which the
 * header goes above.
 */
const locatedStack = (trace: Error, header: string): string => {
  const stack = trace.stack ?? '';
  const ownHeader = `${trace.name}: ${trace.message}`;
  if (stack.startsWith(ownHeader)) return header + stack.slice(ownHeader.length);
  return stack ? `${header}\n${stack}` : header;
};

/**
 * Thrown when an `ifVersion` precondition doesn't match a record's current
 * version. Deliberately not a StackConflictError subtype — the two have
 * different recovery stories and HTTP statuses (409 vs. 412). See
 * docs/spec/versioning.md § Optimistic concurrency (`ifVersion`).
 */
export class StackVersionConflictError extends StackError {
  static readonly code = 'version_conflict' as const;
  override readonly code = StackVersionConflictError.code;
  constructor(
    message: string,
    readonly recordId: string,
    readonly expectedVersion: number,
    readonly actualVersion: number,
  ) {
    super(message);
    this.name = 'StackVersionConflictError';
  }
}

/**
 * A request structurally malformed — an undecodable cursor, a malformed
 * TypeId, unparseable search text — as opposed to StackValidationError's
 * well-formed request with invalid content. Naming an undefined type is
 * here, not `not_found`: no record was asked for, so none is missing.
 */
export class StackBadRequestError extends StackError {
  static readonly code = 'bad_request' as const;
  override readonly code = StackBadRequestError.code;
  constructor(
    message: string,
    /**
     * The declared capability the query needed and the adapter lacks, or
     * undefined when the query's own shape was wrong. A client reads it from
     * here rather than re-deriving it, so one rule has one answer.
     */
    public readonly capability?: MissingCapability,
  ) {
    super(message);
    this.name = 'StackBadRequestError';
  }
}

/**
 * Thrown when an attachment upload exceeds the adapter's declared
 * `limits.attachmentBytes` ceiling — checked client-side before any bytes
 * are sent; a server still enforces 413 authoritatively regardless. See
 * docs/spec/wire-format.md § Attachments.
 */
export class StackPayloadTooLargeError extends StackError {
  static readonly code = 'payload_too_large' as const;
  override readonly code = StackPayloadTooLargeError.code;
  constructor(message: string) {
    super(message);
    this.name = 'StackPayloadTooLargeError';
  }
}

/**
 * A server abandoned an operation for taking too long — in practice a
 * full-text search. Never produced in-process; it lets an app tell "too
 * expensive, narrow and retry" from `bad_request`'s "malformed".
 * See docs/spec/data-model.md § Capability-gated filters.
 */
export class StackTimeoutError extends StackError {
  static readonly code = 'timeout' as const;
  override readonly code = StackTimeoutError.code;
  constructor(message: string) {
    super(message);
    this.name = 'StackTimeoutError';
  }
}

/**
 * Thrown by defineType() when redefining an existing typeId with a schema
 * change beyond additive evolution. The remedy is a new version, never an
 * in-place redefinition. See docs/spec/data-model.md § Schema drift
 * detection.
 */
export class StackSchemaDriftError extends StackError {
  static readonly code = 'schema_drift' as const;
  override readonly code = StackSchemaDriftError.code;
  readonly violations: SchemaDriftViolation[];

  constructor(
    public readonly typeId: TypeId,
    violations: DeepReadonly<SchemaDriftViolation[]>,
  ) {
    super(
      `Schema drift detected for type "${typeId}": the stored schema and the new definition ` +
        `differ beyond additive evolution (new optional fields only). Bump the version instead ` +
        `of redefining "${typeId}" in place — e.g. defineType({ id: \`${baseIdOf(typeId)}@${(parseTypeId(typeId)?.version ?? 0) + 1}\`, ... }) plus a migration() passed to Stack.open().\n` +
        violations.map((v) => `  ${v.path || '(root)'}: ${v.message}`).join('\n'),
    );
    this.name = 'StackSchemaDriftError';
    this.violations = own<SchemaDriftViolation[]>(violations);
  }
}

/**
 * Thrown when a Stack or ScopedStack is used after close(). Deliberately
 * outside the StackError taxonomy, alongside IdGenerationError and
 * InvalidDidError: a caller holding a closed client is a local programming
 * error with no wire representation — no server ever responds with it.
 * See docs/spec/adapters.md § Lifecycle.
 */
export class UseAfterCloseError extends Error {
  constructor(message = 'This Stack has been closed.') {
    super(message);
    this.name = 'UseAfterCloseError';
  }
}

/**
 * Thrown when Stack.open() is handed an adapter that cannot back a stack.
 * Outside the StackError taxonomy for the same reason UseAfterCloseError is:
 * it reports a local setup mistake, not a state a request can be in.
 * See docs/spec.md § Stack initialization.
 */
export class InvalidAdapterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidAdapterError';
  }
}

/**
 * Thrown when a store is not owned by the owner expected of it: by an
 * adapter's open() given a plain-string `ownerEntityId`, and by copyStack()
 * when the store `create` returned is not the source's owner's. `where`
 * names the store; `actual` is undefined when a server reports no owner at
 * all. Outside the StackError taxonomy for the same reason as
 * InvalidAdapterError. See docs/spec/adapters.md § Construction.
 */
export class OwnerMismatchError extends Error {
  constructor(
    public readonly expected: EntityId,
    public readonly actual: EntityId | undefined,
    public readonly where: string,
  ) {
    super(
      actual
        ? `${where} is owned by "${actual}", not "${expected}".`
        : `${where} reports no owner, not "${expected}".`,
    );
    this.name = 'OwnerMismatchError';
  }
}

/**
 * Thrown by an adapter's open() when an existing store names a layout other
 * than the one the adapter reads: a store moves to a new layout only by
 * being copied into one. `actual` is undefined when the store names none.
 * Outside the StackError taxonomy for the same reason as OwnerMismatchError.
 * See docs/spec/adapters.md § Construction.
 */
export class FormatMismatchError extends Error {
  constructor(
    public readonly expected: number,
    public readonly actual: number | undefined,
    public readonly where: string,
  ) {
    super(
      actual === undefined
        ? `${where} names no format version, not ${expected}.`
        : `${where} is format version ${actual}, not ${expected}.`,
    );
    this.name = 'FormatMismatchError';
  }
}

/**
 * Thrown by an adapter's element-set write when the stored set no longer
 * matches the `expectSet` it was handed. Outside the StackError taxonomy:
 * Stack catches it and reads again, so no request ever answers with it.
 * See docs/spec/versioning.md § Element-set writes compare the set they read.
 */
export class ElementSetMovedError extends Error {
  constructor(public readonly recordId: string) {
    super(`Record "${recordId}"'s set changed since it was read`);
    this.name = 'ElementSetMovedError';
  }
}

/**
 * A scoped view asked of a stack that does not own its storage. A server
 * scopes every request to the session that opened it, so such a stack is
 * scoped by opening it with the session meant.
 * See docs/spec/access-control.md § Enforcement: Stack.asEntity().
 */
export class ScopeUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScopeUnavailableError';
  }
}

/**
 * A session's delegation chain does not validate: malformed, badly signed,
 * expired, revoked, or not from its subject to its principal. Thrown by
 * every operation of a view scoped to it. A server answers a bodyless
 * 401, so it carries no coded body and is not a StackError.
 * See docs/spec/wire-format.md § The taxonomy root.
 */
export class DelegationRefusedError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'DelegationRefusedError';
  }
}
