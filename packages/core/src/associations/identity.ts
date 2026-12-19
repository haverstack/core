/**
 * Association identity and edits
 * -------------------------------------------------------
 * When two associations are the same one, what a list of edits leaves
 * behind, and what it moved. Identity is asked by every layer that touches
 * an association — the no-op decision, the journal's delta, an adapter
 * applying edits, the feed — so they answer it with one comparison and
 * can never disagree. See docs/spec/data-model.md § Associations.
 */

import type {
  Association,
  AssociationChange,
  AssociationEdit,
  AuthorityAssociation,
  DataAssociation,
  Grantee,
  RelationshipTarget,
} from '../types/index.js';
import type { DeepReadonly } from '../types/deep-readonly.js';

/**
 * Association identity — what a remove edit matches and a repeat add
 * collides with; the SQLite adapter's primary key. An attachment's
 * `attachmentRecordId` annotates a reference rather than naming one, so it
 * is outside; a group grantee's `role` names a different set of people, so
 * it is inside. See docs/spec/data-model.md § Associations.
 */
export function associationKey(a: Association): string | undefined {
  // No key, so never "the same one": naming a malformed association is
  // validateAssociation()'s job, which this must reach without throwing.
  if (!a) return undefined;
  const arm =
    a.kind === 'attachment'
      ? [a.fileId]
      : a.kind === 'relationship'
        ? targetParts(a.target)
        : a.kind === 'permission'
          ? granteeParts(a.grantee)
          : [];
  return arm && JSON.stringify([a.kind, a.label, ...arm]);
}

/** Whether two associations are the same one — see associationKey(). */
export function associationEqual(a: Association, b: Association): boolean {
  const key = associationKey(a);
  return key !== undefined && key === associationKey(b);
}

/**
 * A grantee's identity, per arm. `role` is required, so there is no
 * absent-means-any spelling to normalize.
 */
function granteeParts(g: Grantee): unknown[] | undefined {
  if (g?.kind === 'entity') return [g.kind, g.entityId];
  if (g?.kind === 'group') return [g.kind, g.groupId, g.role];
  return undefined;
}

export function granteeEqual(a: Grantee, b: Grantee): boolean {
  const parts = granteeParts(a);
  return parts !== undefined && JSON.stringify(parts) === JSON.stringify(granteeParts(b));
}

/** A target's identity, per arm — an absent `stackUrl` is this stack, as an empty one is. */
function targetParts(t: RelationshipTarget): unknown[] | undefined {
  if (t?.kind === 'record') return [t.kind, t.recordId, t.stackUrl ?? ''];
  if (t?.kind === 'entity') return [t.kind, t.entityId];
  if (t?.kind === 'external') return [t.kind, t.ns, t.id];
  return undefined;
}

/** Structural equality per target arm — what a remove edit matches on. */
export function targetEqual(a: RelationshipTarget, b: RelationshipTarget): boolean {
  const parts = targetParts(a);
  return parts !== undefined && JSON.stringify(parts) === JSON.stringify(targetParts(b));
}

/**
 * Identity plus every annotation outside it, so a write that only re-points
 * an attachment association's `attachmentRecordId` still counts as a
 * change. Identity alone decides which stored association a write lands on;
 * this decides whether it says anything new.
 */
export function associationIdentical(a: Association, b: Association): boolean {
  if (!associationEqual(a, b)) return false;
  if (a.kind === 'attachment' && b.kind === 'attachment') {
    return (a.attachmentRecordId ?? '') === (b.attachmentRecordId ?? '');
  }
  return true;
}

/**
 * An association's identity alone, its annotation dropped — what a change
 * event reports for an association that's gone, as a `purged` frame names
 * a destroyed record without repeating its content.
 * See docs/spec/events.md § The event shape.
 */
function stripAssociationAnnotation(association: Association): Association {
  if (association.kind !== 'attachment') return association;
  const { attachmentRecordId: _attachmentRecordId, ...identity } = association;
  return identity as Association;
}

/** The association kinds that carry authority. Every other kind is data. */
const AUTHORITY_ASSOCIATION_KINDS: DeepReadonly<AuthorityAssociation['kind'][]> = [
  'permission',
  'anyone',
];

/**
 * Whether an association carries authority rather than data — the partition
 * `StackRecord.permissions` and `StackRecord.associations` project, and the
 * line the association verbs refuse to cross.
 * See docs/spec/access-control.md § Record-level permissions.
 */
export function isAuthorityAssociation(
  a: DeepReadonly<Association>,
): a is DeepReadonly<AuthorityAssociation> {
  return (AUTHORITY_ASSOCIATION_KINDS as DeepReadonly<string[]>).includes(a.kind);
}

/**
 * What replacing a record's set with `after` moves, one tagged edit each.
 * An entry matching an existing identity displaced it: a `repoint`,
 * carrying the prior association in full as `previous` — the only place
 * an overwritten `attachmentRecordId` survives.
 * See docs/spec/journal.md § The entry.
 */
export function associationDelta(
  before: DeepReadonly<Association[]>,
  after: DeepReadonly<Association[]>,
): AssociationChange[] {
  const changes: AssociationChange[] = after
    .filter((a) => !before.some((b) => associationIdentical(a, b)))
    .map((association) => {
      const previous = before.find((b) => associationEqual(b, association));
      return previous
        ? ({ op: 'repoint', association, previous } as const)
        : ({ op: 'add', association } as const);
    });
  return changes.concat(
    before
      .filter((b) => !after.some((a) => associationEqual(a, b)))
      .map((association) => ({ op: 'remove', association })),
  );
}

/**
 * Whether two sets hold the same elements, annotations included, in any
 * order — what an element-set write's `expectSet` is compared by.
 */
export function sameAssociationSet(
  a: DeepReadonly<Association[]>,
  b: DeepReadonly<Association[]>,
): boolean {
  return associationDelta(a, b).length === 0;
}

/**
 * The two flat lists a change frame carries, derived from the tagged list.
 * The feed reports what is true now, so a `repoint` appears only under its
 * new value and a `remove` by identity alone — the prior state the journal
 * keeps has no place on a notification. The data half alone: `reshare` is
 * what announces an ACL move. See docs/spec/events.md § The event shape.
 */
export function feedAssociationDelta(changes: AssociationChange[]): {
  added: DataAssociation[];
  removed: DataAssociation[];
} {
  const added: DataAssociation[] = [];
  const removed: DataAssociation[] = [];
  for (const c of changes) {
    if (c.op === 'remove') {
      const identity = stripAssociationAnnotation(c.association);
      if (!isAuthorityAssociation(identity)) removed.push(identity);
    } else if (!isAuthorityAssociation(c.association)) {
      added.push(c.association);
    }
  }
  return { added, removed };
}

/** The elements an edit list adds. */
export function addsOf(edits: DeepReadonly<AssociationEdit[]>): Association[] {
  return edits.flatMap((e) => (e.op === 'add' ? [e.association] : []));
}

/**
 * The set a list of edits leaves behind, an add landing on an identity
 * already held in place. See docs/spec/adapters.md § Editing associations.
 */
export function applyAssociationEdits(
  current: Association[],
  changes: DeepReadonly<AssociationEdit[]>,
): Association[] {
  let next = current.filter(
    (a) => !changes.some((c) => c.op === 'remove' && associationEqual(c.association, a)),
  );
  for (const c of changes) {
    if (c.op !== 'add') continue;
    next = next.some((a) => associationEqual(a, c.association))
      ? next.map((a) => (associationEqual(a, c.association) ? c.association : a))
      : [...next, c.association];
  }
  return next;
}
