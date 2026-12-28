/**
 * Rosters as they stand
 * -------------------------------------------------------
 * What a `_group`'s associations confer now. An `admin` entry confers
 * admin standing until the term its Group's charter sets runs out, and
 * `member` after, so every reader of a roster that decides authority reads
 * it here rather than off the Record. Terms are counted from the roster's
 * own journal, which rosterMoves() replays.
 *
 * See docs/spec/charters.md § Terms and docs/spec/identity.md § Group.
 */

import { groupRoleFromAssociations, isGroupRecord, rosterEntryEntity } from '../access.js';
import { queryAllPages } from './reads.js';
import { SYSTEM_TYPES } from '../types/index.js';
import type { Stack } from './stack.js';
import type {
  CharterContent,
  ConfigContent,
  DataAssociation,
  DeepReadonly,
  EntityId,
  GroupRole,
  RecordId,
  RecordJournalEntry,
  StackRecord,
} from '../types/index.js';

export type CharterRecord = StackRecord & { content: CharterContent };

/** Every live charter, keyed by the Group it names. */
export type Charters = ReadonlyMap<RecordId, CharterRecord>;

/** A value read off rosters, and when a term running out next changes it. */
export type InForce<T> = { value: T; until: number };

/** The part of a stored `_group` its standing is read from. */
export type GroupRoster = Pick<StackRecord, 'id' | 'createdAt' | 'associations'>;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Every live `_charter`, read as loadGrantRecords() reads grants: unlisted
 * ones count, deleted ones don't. See docs/spec/charters.md.
 */
export async function loadCharters(stack: Stack): Promise<Charters> {
  const records = await queryAllPages((q) => stack.query(q), {
    filter: { typeId: `${SYSTEM_TYPES.CHARTER}@1`, includeUnlisted: true },
  });
  return new Map((records as CharterRecord[]).map((r) => [r.content.groupId, r]));
}

/** `entityId`'s standing before the roster's journal begins, and either side of each entry. */
export type RosterMoves = {
  initial: GroupRole | null;
  moves: { entry: RecordJournalEntry; before: GroupRole | null; after: GroupRole | null }[];
};

/**
 * Replay how `entityId` stood on a roster. `roster` is read before
 * `journal`, so what it holds stands wherever no entry moved it.
 */
export function rosterMoves(
  entityId: EntityId,
  roster: Pick<StackRecord, 'associations'>,
  journal: RecordJournalEntry[],
): RosterMoves {
  const movesIn = (entry: RecordJournalEntry) =>
    (entry.associations ?? []).flatMap(({ op, association }) =>
      rosterEntryEntity(association) === entityId
        ? [{ role: association.label as GroupRole, held: op !== 'remove' }]
        : [],
    );
  const apply = (role: GroupRole, holds: boolean) => (holds ? held.add(role) : held.delete(role));
  const standing = (): GroupRole | null =>
    held.has('admin') ? 'admin' : held.has('member') ? 'member' : null;

  // A create's entry names no associations, so what the roster began with is
  // read back from the first move of each role, or from how it stands now.
  const held = new Set(
    (roster.associations ?? [])
      .filter((a) => rosterEntryEntity(a) === entityId)
      .map((a) => a.label as GroupRole),
  );
  for (const { role, held: added } of journal.flatMap(movesIn).reverse()) apply(role, !added);

  const initial = standing();
  const moves = journal.map((entry) => {
    const before = standing();
    for (const { role, held: added } of movesIn(entry)) apply(role, added);
    return { entry, before, after: standing() };
  });
  return { initial, moves };
}

/**
 * A Group's associations with each `admin` entry past its term read as
 * `member`. A term runs from when the entity last became an admin, or from
 * when the charter was written if that is later.
 * See docs/spec/charters.md § Terms.
 */
export async function rosterInForce(
  stack: Stack,
  group: GroupRoster,
  charter: CharterRecord | undefined,
): Promise<InForce<DataAssociation[]>> {
  const associations = group.associations ?? [];
  const days = charter?.content.adminTermDays;
  if (!charter || days === undefined) return { value: associations, until: Infinity };

  const journal = await stack.getJournal(group.id);
  const now = Date.now();
  let until = Infinity;
  const value = associations.map((association) => {
    const entityId = rosterEntryEntity(association);
    if (entityId === null || association.label !== 'admin') return association;
    const named = rosterMoves(entityId, group, journal)
      .moves.reverse()
      .find(({ before, after }) => before !== 'admin' && after === 'admin');
    const since = Math.max(
      (named?.entry.at ?? group.createdAt).getTime(),
      charter.createdAt.getTime(),
    );
    const ends = since + days * DAY_MS;
    if (now >= ends) return { ...association, label: 'member' };
    until = Math.min(until, ends);
    return association;
  });
  return { value, until };
}

/**
 * The associations in force on the stack's own roster, or null when
 * `_config` names none. A designated Record that is not a live `_group`
 * names nobody, so it reads as an empty roster, never as no roster. See
 * docs/spec/identity.md § The stack's own roster.
 */
export async function loadStackRoster(
  stack: Stack,
  charters: () => Promise<Charters>,
): Promise<InForce<DataAssociation[] | null>> {
  const config = await stack.get(SYSTEM_TYPES.CONFIG);
  const rosterId = (config?.content as ConfigContent | undefined)?.rosterId;
  if (rosterId === undefined) return { value: null, until: Infinity };
  const roster = await stack.get(rosterId);
  if (!roster || !isGroupRecord(roster)) return { value: [], until: Infinity };
  return rosterInForce(stack, roster, (await charters()).get(roster.id));
}

/**
 * The role `entityId` holds on every roster that holds it, keyed by group
 * id — the one reading of which rosters reach an entity. A roster is a
 * live `_group`'s relationships: a Record outside the family or a deleted
 * Group reaches nobody, and unlisted ones count, as for grants. See
 * docs/spec/access-control.md § Record-level permissions.
 */
export async function loadRosterRoles(
  stack: Stack,
  entityId: EntityId,
  charters: () => Promise<Charters>,
): Promise<InForce<Map<RecordId, GroupRole>>> {
  const groups = await queryAllPages((q) => stack.query(q), {
    filter: {
      baseId: SYSTEM_TYPES.GROUP,
      relatedTo: { target: { kind: 'entity', entityId } },
      includeUnlisted: true,
    },
  });
  const value = new Map<RecordId, GroupRole>();
  let until = Infinity;
  for (const group of groups) {
    let role = groupRoleFromAssociations(group.associations, entityId);
    if (role === 'admin') {
      const roster = await rosterInForce(stack, group, (await charters()).get(group.id));
      role = groupRoleFromAssociations(roster.value, entityId);
      until = Math.min(until, roster.until);
    }
    if (role) value.set(group.id, role);
  }
  return { value, until };
}

/** Who holds `role` on a roster, an admin counting as a member. */
export function entitiesHolding(
  associations: DeepReadonly<DataAssociation[]>,
  role: GroupRole,
): Set<EntityId> {
  return new Set(
    associations.flatMap((a) => {
      const entityId = rosterEntryEntity(a);
      return entityId !== null && (role === 'member' || a.label === 'admin') ? [entityId] : [];
    }),
  );
}
