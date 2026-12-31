/**
 * Stack — Wire Request Bodies
 * -------------------------------------------------------
 * The JSON bodies of the endpoints core specifies but runs no server for:
 * the auth handshake, `POST /identity/succeed`, the per-aspect record
 * writes, `POST /types`, `POST /records/:id/migrate` and `POST /installs`.
 * Each parser names every key its endpoint defines, so a server refuses the
 * rest without keeping its own copy of the list — a copy that drifts the
 * first time core adds a field.
 *
 * The error split is the one `POST /records` makes: a body that is not an
 * object, carries a key its endpoint does not define, or lacks a field the
 * endpoint requires is not that request at all, so it is
 * `StackBadRequestError` (400). A known field whose value is the wrong
 * type is `StackValidationError` (422), which carries the field's path.
 * Beyond type, values are `Stack`'s to judge — a schema's legality, a
 * DID's form — so judging them here would let two answers drift.
 * See docs/spec/wire-format.md § Unrecognized input.
 */

import { ARGUMENTS_INVALID, StackBadRequestError, StackValidationError } from '../errors.js';
import type { DefineTypeOptions } from '../stack/client.js';
import { assertKnownKeys, validateAssociation } from '../associations/validation.js';
import { BASE64URL } from './auth.js';
import type { AppManifest } from '../install.js';
import type {
  AssociationEdit,
  AuthorityAssociation,
  DataAssociation,
  GrantAction,
  StackType,
  TypeId,
  TypeSchema,
} from '../types/index.js';
import type { DeepReadonly } from '../types/deep-readonly.js';

export function requireBody(body: unknown, label: string): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    throw new StackBadRequestError(`Invalid ${label}: expected an object`);
  return body as Record<string, unknown>;
}

/**
 * The refusal a present field earns when its value is the wrong shape.
 * `StackValidationError` because the failure names a field, and only that
 * class carries the path.
 */
export function fieldError(path: string, message: string): never {
  throw new StackValidationError([{ path, message }], ARGUMENTS_INVALID);
}

/** A body carrying only `keys`; anything else is refused rather than ignored. */
function requireKnownBody(
  body: unknown,
  keys: DeepReadonly<string[]>,
  label: string,
): Record<string, unknown> {
  const obj = requireBody(body, label);
  const unknown = Object.keys(obj).filter((key) => !keys.includes(key));
  if (unknown.length > 0)
    throw new StackBadRequestError(
      `Unknown key${unknown.length > 1 ? 's' : ''} in ${label}: ${unknown.join(', ')}`,
    );
  return obj;
}

function requiredString(body: Record<string, unknown>, key: string, label: string): string {
  const value = body[key];
  if (value === undefined) throw new StackBadRequestError(`Invalid ${label}: ${key} is required`);
  if (typeof value !== 'string') fieldError(key, `${key} must be a string`);
  return value;
}

function requiredObject(
  body: Record<string, unknown>,
  key: string,
  label: string,
): Record<string, unknown> {
  const value = body[key];
  if (value === undefined) throw new StackBadRequestError(`Invalid ${label}: ${key} is required`);
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    fieldError(key, `${key} must be an object`);
  return value as Record<string, unknown>;
}

// -------------------------------------------------------
// POST /auth/challenge, POST /auth/token
// -------------------------------------------------------

export type WireAuthChallengeRequest = { did: string };
export type WireAuthTokenRequest = {
  did: string;
  nonce: string;
  signature: string;
  /** A signed delegation chain to `did`, root first: base64url UCAN envelopes. */
  delegationChain?: string[];
};

/**
 * Parse a `POST /auth/challenge` body. Whether `did` is a DID this server
 * can verify is the handshake's `invalid_did`, not a parse failure.
 * See docs/spec/wire-format.md § The handshake.
 */
export function parseAuthChallengeBody(body: unknown): WireAuthChallengeRequest {
  const label = 'auth challenge body';
  const b = requireKnownBody(body, ['did'], label);
  return { did: requiredString(b, 'did', label) };
}

/**
 * Parse a `POST /auth/token` body. A subject is never named here: it comes
 * only from a signed `delegationChain`. Whether the server can verify one,
 * and whether it does, is the handshake's `invalid_delegation`, not a
 * parse failure, as at every endpoint whose availability is the server's.
 * See docs/spec/wire-format.md § The handshake.
 */
export function parseAuthTokenBody(body: unknown): WireAuthTokenRequest {
  const label = 'auth token body';
  const b = requireKnownBody(body, ['did', 'nonce', 'signature', 'delegationChain'], label);
  const chain = b.delegationChain === undefined ? undefined : delegationChainField(b);
  return {
    did: requiredString(b, 'did', label),
    nonce: requiredString(b, 'nonce', label),
    signature: requiredString(b, 'signature', label),
    ...(chain !== undefined && { delegationChain: chain }),
  };
}

// -------------------------------------------------------
// POST /identity/succeed
// -------------------------------------------------------

/** `[commitment, succession, ...]`, encoded as `/auth/token`'s chain is. */
export type WireSucceedRequest = { delegationChain: string[] };

/**
 * Parse a `POST /identity/succeed` body. Who presents the chain is the
 * session's subject, never named here, and whether the chain holds is
 * `succeed()`'s. See docs/spec/wire-format.md § Succession.
 */
export function parseSucceedBody(body: unknown): WireSucceedRequest {
  const label = 'succeed body';
  const b = requireKnownBody(body, ['delegationChain'], label);
  if (b.delegationChain === undefined)
    throw new StackBadRequestError(`Invalid ${label}: delegationChain is required`);
  return { delegationChain: delegationChainField(b) };
}

/** `delegationChain`: base64url envelopes, root first. */
function delegationChainField(b: Record<string, unknown>): string[] {
  const chain = b.delegationChain;
  if (
    !Array.isArray(chain) ||
    chain.length === 0 ||
    !chain.every((d) => typeof d === 'string' && BASE64URL.test(d))
  ) {
    fieldError('delegationChain', 'delegationChain must be a non-empty array of base64url strings');
  }
  return chain as string[];
}

// -------------------------------------------------------
// PATCH /records/:id/content, PATCH /entity/content
// -------------------------------------------------------

/**
 * Parse a content patch body: the bare patch, every key a content key.
 * Which keys the record's type declares is `patchContent()`'s to judge, so
 * an undeclared one is its 422 rather than a 400 here.
 * See docs/spec/wire-format.md § Content.
 */
export function parseContentPatchBody(body: unknown): Record<string, unknown | null> {
  return requireBody(body, 'content patch');
}

// -------------------------------------------------------
// PUT /records/:id/parent, PUT /records/:id/unlisted
// -------------------------------------------------------

/**
 * Parse a `PUT /records/:id/parent` body. `null` is the root, not a
 * removal spelling. See docs/spec/wire-format.md § Parent.
 */
export function parseParentBody(body: unknown): { parentId: string | null } {
  const label = 'parent body';
  const b = requireKnownBody(body, ['parentId'], label);
  const { parentId } = b;
  if (parentId === undefined)
    throw new StackBadRequestError(`Invalid ${label}: parentId is required`);
  if (parentId !== null && typeof parentId !== 'string')
    fieldError('parentId', 'parentId must be a string or null');
  return { parentId };
}

/** Parse a `PUT /records/:id/unlisted` body. See docs/spec/wire-format.md § Unlisted. */
export function parseUnlistedBody(body: unknown): { unlisted: boolean } {
  const label = 'unlisted body';
  const b = requireKnownBody(body, ['unlisted'], label);
  const { unlisted } = b;
  if (unlisted === undefined)
    throw new StackBadRequestError(`Invalid ${label}: unlisted is required`);
  if (typeof unlisted !== 'boolean') fieldError('unlisted', 'unlisted must be a boolean');
  return { unlisted };
}

// -------------------------------------------------------
// PUT /records/:id/associations, PUT /records/:id/permissions
// -------------------------------------------------------

/**
 * Parse a `PUT /records/:id/associations` body into the set
 * `setAssociations()` takes. Elements are `setAssociations()`'s to judge.
 * See docs/spec/wire-format.md § Associations.
 */
export function parseAssociationsBody(body: unknown): DataAssociation[] {
  return requiredList(body, 'associations', 'associations body') as DataAssociation[];
}

/**
 * Parse a `PUT /records/:id/permissions` body into the set `setAccess()`
 * takes; `[]` makes the record private. See docs/spec/wire-format.md § Permissions.
 */
export function parsePermissionsBody(body: unknown): AuthorityAssociation[] {
  return requiredList(body, 'permissions', 'permissions body') as AuthorityAssociation[];
}

function requiredList(body: unknown, key: string, label: string): unknown[] {
  const b = requireKnownBody(body, [key], label);
  const value = b[key];
  if (value === undefined) throw new StackBadRequestError(`Invalid ${label}: ${key} is required`);
  if (!Array.isArray(value)) fieldError(key, `${key} must be an array`);
  return value;
}

// -------------------------------------------------------
// POST /records/:id/associations, POST /records/:id/permissions
// -------------------------------------------------------

/**
 * Parse an association or permission edit body into the edits
 * `editAssociations()` and `editAccess()` take. `repoint` is something the journal records,
 * never something a caller sends, so it is refused with the other unknown
 * ops. Which surface an element belongs to is the endpoint's to judge.
 * See docs/spec/wire-format.md § Associations.
 */
export function parseAssociationEditsBody(body: unknown): AssociationEdit[] {
  const label = 'association edits body';
  const b = requireKnownBody(body, ['changes'], label);
  const changes = b.changes;
  if (changes === undefined)
    throw new StackBadRequestError(`Invalid ${label}: changes is required`);
  if (!Array.isArray(changes)) fieldError('changes', 'changes must be an array');
  if (changes.length === 0)
    throw new StackBadRequestError(`Invalid ${label}: changes names at least one edit`);
  return changes.map((raw: unknown, i) => {
    const path = `changes[${i}]`;
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
      fieldError(path, `${path} must be an object`);
    const edit = raw as Record<string, unknown>;
    assertKnownKeys(edit, ['op', 'association'], path);
    if (edit.op === 'repoint')
      throw new StackBadRequestError(
        `Invalid ${label}: ${path}.op: "repoint" is recorded by the journal, not requested. ` +
          "Send { op: 'add', association }: an add naming an attachment the record already holds re-points it in place.",
      );
    if (edit.op !== 'add' && edit.op !== 'remove')
      throw new StackBadRequestError(`Invalid ${label}: ${path}.op must be "add" or "remove"`);
    const association = requiredObject(edit, 'association', `${label} ${path}`);
    const errors = validateAssociation(association as never, `${path}.association`);
    if (errors.length > 0) throw new StackValidationError(errors, ARGUMENTS_INVALID);
    return { op: edit.op, association } as AssociationEdit;
  });
}

// -------------------------------------------------------
// POST /types
// -------------------------------------------------------

/**
 * Every key a wire Type carries — a `StackType`'s, so a new field fails to
 * compile here until it is listed. A client posts the whole Type, and the
 * derived keys are accepted and ignored since `defineType()` computes them.
 */
const WIRE_TYPE_KEYS: DeepReadonly<string[]> = Object.keys({
  id: true,
  baseId: true,
  version: true,
  name: true,
  schema: true,
  schemaHash: true,
  migratesFrom: true,
  createdAt: true,
} satisfies Record<keyof StackType, true>);

/**
 * Parse a `POST /types` body into the options `defineType()` takes.
 * `schema` passes through unexamined: its legality is `defineType()`'s to
 * report, field by field. See docs/spec/wire-format.md § Types.
 */
export function parseTypeBody(body: unknown): DefineTypeOptions {
  const label = 'type body';
  const b = requireKnownBody(body, WIRE_TYPE_KEYS, label);
  const id = requiredString(b, 'id', label);
  const name = requiredString(b, 'name', label);
  if (b.schema === undefined)
    throw new StackBadRequestError(`Invalid ${label}: schema is required`);
  const options: DefineTypeOptions = { id, name, schema: b.schema as TypeSchema };
  if (b.migratesFrom !== undefined) {
    if (typeof b.migratesFrom !== 'string')
      fieldError('migratesFrom', 'migratesFrom must be a string');
    options.migratesFrom = b.migratesFrom;
  }
  return options;
}

// -------------------------------------------------------
// POST /records/:id/migrate
// -------------------------------------------------------

/** The two arguments `commitMigration()` takes after the record id. */
export type WireMigrationRequest = { toTypeId: TypeId; content: Record<string, unknown> };

/**
 * Parse a `POST /records/:id/migrate` body. `content` is the whole
 * post-migration content, validated by `commitMigration()` against
 * `toTypeId`'s schema. See docs/spec/wire-format.md § Migration commit.
 */
export function parseMigrationBody(body: unknown): WireMigrationRequest {
  const label = 'migration body';
  const b = requireKnownBody(body, ['toTypeId', 'content'], label);
  return {
    toTypeId: requiredString(b, 'toTypeId', label),
    content: requiredObject(b, 'content', label),
  };
}

// -------------------------------------------------------
// POST /installs
// -------------------------------------------------------

/**
 * Parse a `POST /installs` body, `{ manifest }`, into the manifest
 * `planInstall()` takes. Each type is read as a `POST /types` body is.
 * Which families a manifest may define or migrate into, and which requests
 * the grant rules allow, are `planInstall()`'s to judge. See docs/spec/wire-format.md § Installs.
 */
export function parseInstallBody(body: unknown): AppManifest {
  const b = requireKnownBody(body, ['manifest'], 'install body');
  const m = requireKnownBody(
    requiredObject(b, 'manifest', 'install body'),
    ['appId', 'name', 'version', 'types', 'requests', 'migratesInto'],
    'manifest',
  );
  const manifest: AppManifest = {
    appId: nestedString(m, 'manifest', 'appId'),
    name: nestedString(m, 'manifest', 'name'),
    types: nestedArray(m, 'manifest', 'types').map((t, i) => {
      if (typeof t !== 'object' || t === null || Array.isArray(t))
        fieldError(`manifest.types[${i}]`, 'a type must be an object');
      return parseTypeBody(t);
    }),
    requests: nestedArray(m, 'manifest', 'requests').map((r, i) => {
      const path = `manifest.requests[${i}]`;
      if (typeof r !== 'object' || r === null || Array.isArray(r))
        fieldError(path, 'a request must be an object');
      const req = requireKnownBody(r, ['baseId', 'actions'], path);
      const actions = nestedArray(req, path, 'actions');
      actions.forEach((a, j) => {
        if (typeof a !== 'string')
          fieldError(`${path}.actions[${j}]`, 'an action must be a string');
      });
      return { baseId: nestedString(req, path, 'baseId'), actions: actions as GrantAction[] };
    }),
  };
  if (m.version !== undefined) {
    if (typeof m.version !== 'string') fieldError('manifest.version', 'version must be a string');
    manifest.version = m.version;
  }
  if (m.migratesInto !== undefined) {
    manifest.migratesInto = nestedArray(m, 'manifest', 'migratesInto').map((entry, i) => {
      const path = `manifest.migratesInto[${i}]`;
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry))
        fieldError(path, 'a migration must be an object');
      const move = requireKnownBody(entry, ['from', 'to'], path);
      return { from: nestedString(move, path, 'from'), to: nestedString(move, path, 'to') };
    });
  }
  return manifest;
}

/** A required string inside a nested object, its 422 naming the full path. */
function nestedString(obj: Record<string, unknown>, at: string, key: string): string {
  const value = obj[key];
  if (value === undefined) throw new StackBadRequestError(`Invalid ${at}: ${key} is required`);
  if (typeof value !== 'string') fieldError(`${at}.${key}`, `${key} must be a string`);
  return value;
}

/** A required array inside a nested object, its 422 naming the full path. */
function nestedArray(obj: Record<string, unknown>, at: string, key: string): unknown[] {
  const value = obj[key];
  if (value === undefined) throw new StackBadRequestError(`Invalid ${at}: ${key} is required`);
  if (!Array.isArray(value)) fieldError(`${at}.${key}`, `${key} must be an array`);
  return value;
}
