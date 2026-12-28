/**
 * Write invariants
 * -------------------------------------------------------
 * The integrity rules a Stack write owes whoever makes it — immutable
 * fields, DID and appId bindings, containment, attachment metadata and a
 * group's admin roster. They bind every requester, the stack owner
 * included, which is why they live beneath `ScopedStack`'s permission
 * gates rather than among them. Each reads unscoped: through the Stack it
 * is handed, or a by-id `read` straight from its adapter.
 */

import { hasGroupAdmin, isGroupRecord } from '../access.js';
import type { RecordResolver } from '../access.js';
import { ARGUMENTS_INVALID, StackConflictError, StackValidationError } from '../errors.js';
import { bindingsOf, immutableFieldsOf, isUnset } from './field-rules.js';
import type { BindingField } from './field-rules.js';
import { filtersContent } from '../query-validation.js';
import { associationIdentical } from '../associations/identity.js';
import { isValidIdFormat } from '../id.js';
import { validateRecordId } from './record-id.js';
import { baseIdOf } from '../schema.js';
import { base64urlDecode } from '../wire/auth.js';
import { findFirstMatch, findSuccession } from './reads.js';
import { EVERY_RECORD, SYSTEM_TYPES } from '../types/index.js';
import type { ValidationError } from '../validate.js';
import type {
  Association,
  AttachmentContent,
  DataAssociation,
  ConfigContent,
  DeepReadonly,
  DelegationVerifier,
  EntityContent,
  RecordId,
  StackRecord,
  TypeId,
  VerifiedDelegation,
} from '../types/index.js';
import type { Stack } from './stack.js';

// -------------------------------------------------------
// Content writes
// -------------------------------------------------------

/**
 * Every content integrity check create, patch, restore and migrate owe: a
 * change, judged against `prior` (absent on create), then claims, judged
 * against other records. A claim is asked only of a value not already held
 * in the destination family, so a claim check never finds the record itself.
 * See docs/spec/data-model.md § Immutable fields.
 */
export async function checkContentWrite(
  stack: Stack,
  verifyDelegation: DelegationVerifier | undefined,
  typeId: TypeId,
  content: Record<string, unknown>,
  prior?: StackRecord,
): Promise<void> {
  if (prior) checkImmutableFields(prior, content);

  const family = baseIdOf(typeId);
  const held =
    prior && baseIdOf(prior.typeId) === family ? (prior.content as Record<string, unknown>) : {};
  for (const { field, unique } of bindingsOf(family)) {
    if (!unique || content[field] === held[field]) continue;
    await checkBindingUnique(stack, family, field, content[field]);
  }
  if (
    family === SYSTEM_TYPES.ENTITY &&
    !isUnset(content.successor) &&
    content.successor !== held.successor
  ) {
    await checkSuccessorCommitment(stack, verifyDelegation, content as unknown as EntityContent);
  }
  if (
    family === SYSTEM_TYPES.ATTACHMENT &&
    (content.fileId !== held.fileId || content.mimeType !== held.mimeType)
  ) {
    await checkAttachmentMimeType(stack, content as unknown as AttachmentContent);
  }
  if (family === SYSTEM_TYPES.CONFIG && content.rosterId !== undefined) {
    await assertLiveGroup(stack, content.rosterId as RecordId, "the stack's roster");
  }
  if (family === SYSTEM_TYPES.CHARTER && content.groupId !== held.groupId) {
    await assertLiveGroup(stack, content.groupId as RecordId, 'the group a charter governs');
  }
  if (prior && isGroupRecord(prior) && family !== SYSTEM_TYPES.GROUP) {
    await assertNotStackRoster((id) => stack.get(id), prior.id, 'migrate');
  }
}

// -------------------------------------------------------
// Immutable fields
// -------------------------------------------------------

/**
 * Refuse a write that moves or clears an immutable field the record holds.
 * Only the family the record is in now is asked: a field of the family it
 * enters was never held, and arriving with one is a claim, not a change.
 */
function checkImmutableFields(existing: StackRecord, next: Record<string, unknown>): void {
  const family = baseIdOf(existing.typeId);
  const content = existing.content as Record<string, unknown>;
  for (const field of immutableFieldsOf(family)) {
    const held = content[field];
    if (isUnset(held) || next[field] === held) continue;
    throw new StackConflictError(`Cannot change ${family}.${field}: it is immutable once set.`);
  }
}

/**
 * Refuse a write to a `_succession` through any verb. It is Stack.succeed()'s
 * alone to write, so this binds the owner too.
 * See docs/spec/identity.md § Succession.
 */
export function assertNotSuccession(typeId: TypeId): void {
  if (baseIdOf(typeId) !== SYSTEM_TYPES.SUCCESSION) return;
  throw new StackConflictError(
    'A _succession record is written only by succeed(), and is never changed or deleted.',
  );
}

/**
 * assertNotSuccession() for a purge, which never reads the record it
 * destroys: the family is searched for `id` instead. Nothing slips in
 * between, since no record moves into or out of the family.
 */
export async function assertNotSuccessionId(stack: Stack, id: RecordId): Promise<void> {
  const record = await findFirstMatch(
    (q) => stack.query(q),
    { filter: { baseId: SYSTEM_TYPES.SUCCESSION, ...EVERY_RECORD } },
    (r) => r.id === id,
  );
  if (record) assertNotSuccession(record.typeId);
}

// -------------------------------------------------------
// Claims on stored values
// -------------------------------------------------------

/**
 * Refuse a second card claiming a value an Actor is resolved by. A
 * property of the set rather than the value, so no schema can say it.
 * Read-then-write: two racing creates can both pass.
 * See docs/spec/identity.md § DID bindings.
 */
async function checkBindingUnique(
  stack: Stack,
  family: string,
  field: BindingField,
  value: unknown,
): Promise<void> {
  if (isUnset(value)) return;

  const clash = await findFirstMatch(
    (q) => stack.query(q),
    {
      filter: {
        baseId: family,
        ...EVERY_RECORD,
        ...(filtersContent(stack.capabilities) && { content: { [field]: value } }),
      },
    },
    (r) => (r.content as Record<string, unknown>)[field] === value,
  );
  if (clash) {
    throw new StackConflictError(`Another ${family} record already claims the ${field} "${value}"`);
  }
}

/**
 * A card's `successor` is its own DID's commitment, and a commitment is all
 * it is: one link of the succession kind. Its time bounds and revocations
 * are for whoever acts on the succession. Succession is one-shot, so a DID
 * that has succeeded another commits to none.
 * See docs/spec/identity.md § Recording it on a card.
 */
async function checkSuccessorCommitment(
  stack: Stack,
  verifyDelegation: DelegationVerifier | undefined,
  { did, successor }: EntityContent,
): Promise<void> {
  const refuse = (why: string) => new StackConflictError(`Cannot set _entity.successor: ${why}.`);
  if (!verifyDelegation) throw refuse('this stack was opened without `verifyDelegation`');
  if (!did.startsWith('did:key:')) throw refuse('the did the card names is not a did:key');

  let verified: VerifiedDelegation;
  try {
    verified = await verifyDelegation([base64urlDecode(successor!)]);
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    throw refuse(`it does not validate as a delegation (${reason.replace(/\.$/, '')})`);
  }
  if (verified.kind !== 'succession') throw refuse('it does not name a successor');
  if (verified.cids.length !== 1) throw refuse('a commitment is a chain of exactly one link');
  if (verified.subjectId !== did) throw refuse('it is the commitment of a different identity');
  if (await findSuccession(stack, 'to', did)) {
    throw refuse('the did the card names has itself succeeded another identity');
  }
}

// -------------------------------------------------------
// Containment
// -------------------------------------------------------

/**
 * How far a `parentId` will walk a proposed ancestor chain before refusing
 * the move. Bounds the reads one call can cost; a hierarchy deeper than
 * this is beyond what `parentId` is for. See docs/spec/data-model.md
 * § Reparenting.
 */
const MAX_PARENT_DEPTH = 64;

/**
 * A caller-named `parentId` is a well-formed id of a record that exists —
 * format first, so a malformed one is a 400 naming the problem. A restore
 * names no destination and does not ask this.
 * See docs/spec/data-model.md § Reparenting.
 */
export async function assertParentExists(
  read: RecordResolver,
  id: string,
  parentId: string,
): Promise<void> {
  validateRecordId(parentId, 'parentId');
  if (!(await read(parentId))) {
    throw new StackConflictError(
      `Cannot parent record "${id}" to "${parentId}": no such record. A container has to ` +
        'exist when it is named.',
    );
  }
}

/**
 * Refuse an edge that would make a record its own ancestor. Walks with an
 * unscoped `read`, since links a requester cannot read could otherwise
 * close a cycle. Read-then-write, so racing moves can both pass.
 * See docs/spec/data-model.md § Reparenting.
 */
export async function assertNoParentCycle(
  read: RecordResolver,
  id: string,
  parentId: string,
): Promise<void> {
  let cursor: string | undefined = parentId;
  for (let depth = 0; cursor !== undefined; depth++) {
    if (cursor === id) {
      throw new StackConflictError(
        `Cannot parent record "${id}" to "${parentId}": it is a descendant of "${id}", ` +
          'and the move would make the record its own ancestor.',
      );
    }
    // The cap bounds work, and guarantees this terminates on a chain that
    // is already cyclic. It does not refuse the move: a chain this long is
    // past what the check can speak to, not evidence of a loop, and
    // refusing it would claim an invariant core does not maintain.
    if (depth >= MAX_PARENT_DEPTH) return;
    cursor = (await read(cursor))?.parentId;
  }
}

// -------------------------------------------------------
// Attachments
// -------------------------------------------------------

/**
 * mimeType belongs to the fileId: its first metadata record fixes it, and
 * a conflicting later one is refused — a clash with stored state, as a
 * binding's second claimant is. Best-effort against a racing first
 * upload; what survives the race is a deterministic winner. See
 * docs/spec/attachments.md § The `_attachment` record type.
 */
async function checkAttachmentMimeType(stack: Stack, content: AttachmentContent): Promise<void> {
  const { fileId, mimeType } = content;
  if (typeof fileId !== 'string') return; // schema validation already rejected this

  const existing = await stack.getAttachmentRecords(fileId);
  if (existing.length === 0) return;

  const establishedMimeType = existing[0].content.mimeType;
  if (mimeType !== establishedMimeType) {
    // Deliberately does not name the established mimeType — that would
    // confirm a guessed fileId's content type. See the anti-oracle rule
    // in docs/spec/attachments.md.
    throw new StackConflictError(
      'mimeType conflicts with the mimeType already established for this fileId',
    );
  }
}

/**
 * An `attachmentRecordId` must name an `_attachment` record for the same
 * `fileId`. Pointers already in `stored` are not re-asked, so restating an
 * association never fails for a record deleted since.
 * See docs/spec/attachments.md § Naming the upload a reference came from.
 */
export async function checkAttachmentAssociationPointers(
  read: RecordResolver,
  associations: DeepReadonly<Association[]> | undefined,
  stored: DeepReadonly<Association[]> = [],
): Promise<void> {
  const pointed = (associations ?? []).flatMap((association) =>
    association.kind === 'attachment' &&
    association.attachmentRecordId !== undefined &&
    !stored.some((a) => associationIdentical(a, association))
      ? [{ fileId: association.fileId, attachmentRecordId: association.attachmentRecordId }]
      : [],
  );
  // One round trip per pointer, taken together: a write carries a
  // whole association list, and each pointer is an independent read.
  const named = await Promise.all(
    pointed.map(({ attachmentRecordId }) => read(attachmentRecordId)),
  );

  pointed.forEach(({ fileId }, i) => {
    const record = named[i];
    const content = record?.content as AttachmentContent | undefined;
    if (
      record &&
      baseIdOf(record.typeId) === SYSTEM_TYPES.ATTACHMENT &&
      content?.fileId === fileId
    ) {
      return;
    }
    // One message for every way of failing, so this is no existence oracle
    // for records the caller cannot read. See docs/spec/attachments.md
    // § Creating `_attachment@1` records directly.
    throw new StackValidationError(
      [
        {
          path: 'attachmentRecordId',
          message: 'attachmentRecordId must name an `_attachment` record for this fileId',
        },
      ],
      ARGUMENTS_INVALID,
    );
  });
}

// -------------------------------------------------------
// Groups
// -------------------------------------------------------

/**
 * Refuse a write that would leave a `_group` Record with no `admin`, asked
 * of the roster the write would produce. An integrity rule, not a
 * permission, so it binds the stack owner too.
 * See docs/spec/identity.md § Group.
 */
export function assertGroupAdminRemains(
  record: StackRecord,
  next: DeepReadonly<DataAssociation[]>,
): void {
  if (!isGroupRecord(record)) return;
  if (hasGroupAdmin(next)) return;
  throw new StackConflictError(
    `Cannot leave group "${record.id}" without an admin: a _group record's roster keeps at ` +
      'least one `admin` relationship association. Name the incoming admin in the same write.',
  );
}

// -------------------------------------------------------
// The stack's own roster
// -------------------------------------------------------

/**
 * A `_config`'s `rosterId` is a well-formed record id, asked of its content
 * on every write. Whether it names a live `_group` is stored state, which
 * checkContentWrite() asks.
 */
export function validateRosterId(typeId: TypeId, content: unknown): ValidationError[] {
  if (baseIdOf(typeId) !== SYSTEM_TYPES.CONFIG) return [];
  const { rosterId } = content as Partial<ConfigContent>;
  // A non-string is the schema's to refuse.
  if (typeof rosterId !== 'string' || isValidIdFormat(rosterId)) return [];
  return [{ path: 'rosterId', message: `rosterId "${rosterId}" is not a record id` }];
}

/**
 * One refusal for a missing, soft-deleted and non-`_group` Record alike:
 * none of them carries a roster. See docs/spec/identity.md
 * § The stack's own roster.
 */
async function assertLiveGroup(stack: Stack, id: RecordId, as: string): Promise<void> {
  const record = await stack.get(id);
  if (record && isGroupRecord(record)) return;
  throw new StackConflictError(
    `Cannot name "${id}" as ${as}: it is not a live _group record in this stack.`,
  );
}

/**
 * Refuse a write that would leave `_config` naming a roster that is gone.
 * It binds the owner too, so whatever reads the designation can rely on it.
 * Read-then-write: a designation racing the write can still pass.
 * See docs/spec/identity.md § The stack's own roster.
 */
export async function assertNotStackRoster(
  read: RecordResolver,
  id: RecordId,
  verb: 'delete' | 'migrate',
): Promise<void> {
  const config = await read(SYSTEM_TYPES.CONFIG);
  if ((config?.content as ConfigContent | undefined)?.rosterId !== id) return;
  throw new StackConflictError(
    `Cannot ${verb} group "${id}": _config names it as the stack's own roster. ` +
      'Clear _config.rosterId first.',
  );
}
