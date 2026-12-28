/**
 * System family policies
 * -------------------------------------------------------
 * The rules a system family holds a scoped writer to on top of the
 * ordinary gates: who may write its Records at all, which content values
 * are the owner's alone to set, and what a create must already be able to
 * reach. One entry per family, read by every verb through the questions
 * below, so a rule reaches each verb that writes what it governs — create,
 * patchContent(), restoreVersion() and commitMigration() alike — rather
 * than only the ones that remembered to ask it.
 *
 * A family with no entry is ordinary. Grants on a family are refused
 * separately, at the write and at evaluation (UNGRANTABLE_SYSTEM_TYPES in
 * grants.ts), since a grant is not a scoped write.
 *
 * See docs/spec/access-control.md § Per-verb gates.
 */

import { baseIdOf } from '../schema.js';
import { bindingFieldsOf } from '../stack/field-rules.js';
import { SYSTEM_TYPES } from '../types/index.js';
import type { EntityId, TypeId } from '../types/index.js';

/**
 * Who may write a Record of a family, whatever its own `permissions` and
 * any grant say: anyone the ordinary write gate admits, the owner acting
 * alone, or the Group's admins and the owner.
 */
export type FamilyWriters = 'ordinary' | 'owner-alone' | 'group-managers';

/**
 * Content fields only the owner acting alone may set, and when: `any`
 * change, or only a value naming the owner's own DID. `orNamedBy` is a
 * content field whose DID may set them too, acting alone.
 */
type OwnerFieldRule = {
  fields: string[];
  when: 'any' | 'owner-did';
  orNamedBy?: string;
  message: string;
};

type FamilyPolicy = {
  writers: FamilyWriters;
  ownerFields?: OwnerFieldRule[];
  /**
   * A content field naming a file a non-owner create must already be able
   * to read through some other Record — see docs/spec/attachments.md
   * § Creating `_attachment@1` records directly.
   */
  createNamesFile?: string;
  /**
   * Whether `relationship` associations are a roster naming Entities
   * rather than references to readable Records, and so carry no
   * reference gate — see docs/spec/access-control.md § Reference-creation gating.
   */
  rosterAssociations?: boolean;
};

const ORDINARY: FamilyPolicy = { writers: 'ordinary' };

const POLICIES: ReadonlyMap<string, FamilyPolicy> = new Map<string, FamilyPolicy>([
  // Authority itself: see docs/spec/access-control.md § What a grant covers.
  [SYSTEM_TYPES.GRANT, { writers: 'owner-alone' }],
  [SYSTEM_TYPES.INSTALL, { writers: 'owner-alone' }],
  // See docs/spec/identity.md § The stack's own roster.
  [SYSTEM_TYPES.CONFIG, { writers: 'owner-alone' }],
  // See docs/spec/access-control.md § Revoking a delegation.
  [SYSTEM_TYPES.REVOCATION, { writers: 'owner-alone' }],
  // `Stack` refuses the owner too: see docs/spec/identity.md § Succession.
  [SYSTEM_TYPES.SUCCESSION, { writers: 'owner-alone' }],
  // See docs/spec/charters.md § Who writes one.
  [SYSTEM_TYPES.CHARTER, { writers: 'owner-alone' }],
  // Managed, not merely written: see docs/spec/identity.md § Group.
  [SYSTEM_TYPES.GROUP, { writers: 'group-managers', rosterAssociations: true }],
  // See docs/spec/identity.md § DID bindings.
  [
    SYSTEM_TYPES.APP,
    {
      writers: 'ordinary',
      ownerFields: [
        {
          fields: [...bindingFieldsOf(SYSTEM_TYPES.APP)],
          when: 'any',
          message: 'Only the stack owner may set an _app record’s did or appId',
        },
      ],
    },
  ],
  [
    SYSTEM_TYPES.ENTITY,
    {
      writers: 'ordinary',
      ownerFields: [
        {
          fields: ['did'],
          when: 'owner-did',
          message: 'Only the stack owner may claim the owner’s own did',
        },
        {
          fields: ['successor'],
          when: 'any',
          orNamedBy: 'did',
          message:
            'Only the stack owner, or the identity the card names, may set an _entity record’s successor',
        },
      ],
    },
  ],
  [SYSTEM_TYPES.ATTACHMENT, { writers: 'ordinary', createNamesFile: 'fileId' }],
]);

/** The policy a Record of `typeId` is held to. */
export const familyPolicy = (typeId: TypeId): FamilyPolicy =>
  POLICIES.get(baseIdOf(typeId)) ?? ORDINARY;

/**
 * The refusal a write owes when it moves content only the owner acting
 * alone may set, or null when it moves none. Compared value-wise between
 * `before` (absent at create) and `after`, so re-sending a value a Record
 * already holds claims nothing. `actingAs` is the requester's DID when it
 * acts alone, and null otherwise.
 */
export const ownerFieldRefusal = (
  typeId: TypeId,
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown>,
  ownerEntityId: EntityId,
  actingAs: EntityId | null,
): string | null => {
  const refusing = familyPolicy(typeId).ownerFields?.find(({ fields, when, orNamedBy }) => {
    if (orNamedBy !== undefined && after[orNamedBy] === actingAs) return false;
    return fields.some(
      (field) =>
        after[field] !== before?.[field] && (when === 'any' || after[field] === ownerEntityId),
    );
  });
  return refusing?.message ?? null;
};
