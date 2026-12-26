/**
 * Canned reads over a stack
 * -------------------------------------------------------
 * The internal call sites that need every match rather than a page —
 * grant checks, attachment cleanup, DID resolution — expressed once. Most
 * take the query function to run against, so the same read serves an
 * unscoped `Stack` and a permission-filtered `ScopedStack` without either
 * knowing which it got; the `_app` and `_install` reads must see past
 * deletion and listing, so they take the unscoped `Stack` itself. Also the
 * page-size bounds both classes' query() applies.
 *
 * None of these is a public API.
 */

import { groupRoleFromAssociations, isGroupRecord } from '../access.js';
import type { RecordResolver } from '../access.js';
import { StackBadRequestError } from '../errors.js';
import { filtersContent } from '../query-validation.js';
import { EVERY_RECORD, SYSTEM_TYPES } from '../types/index.js';
import type { Stack } from './stack.js';
import type {
  AppContent,
  ConfigContent,
  DataAssociation,
  EntityContent,
  EntityId,
  GrantContent,
  GroupRole,
  InstallContent,
  RevocationContent,
  SuccessionContent,
  QueryResult,
  RecordId,
  StackQuery,
  StackRecord,
} from '../types/index.js';

/**
 * Walks `cursor` to exhaustion for the internal call sites that need every
 * match (grant checks, attachment cleanup) — query() itself always
 * paginates. Throws StackBadRequestError past `max` rather than silently
 * truncating a runaway scan. Not a public API.
 */
export async function queryAllPages(
  run: (query: StackQuery) => Promise<QueryResult>,
  query: StackQuery,
  max = QUERY_ALL_MAX,
): Promise<StackRecord[]> {
  const records: StackRecord[] = [];
  let cursor = query.cursor;
  do {
    const page = await run({ ...query, cursor });
    records.push(...page.records);
    if (records.length > max) {
      throw new StackBadRequestError(
        `queryAllPages: exceeded max of ${max} records without exhausting the cursor`,
      );
    }
    cursor = page.cursor ?? undefined;
  } while (cursor);
  return records;
}

/** Safety cap for queryAllPages() — generous for personal-stack scale. */
const QUERY_ALL_MAX = 10_000;

/**
 * Cursor-walks `run(query)` looking for the first record matching
 * `predicate`, short-circuiting on a match. Same bounded-scan discipline
 * as queryAllPages(): a match past page one is still found, and a
 * non-terminating scan throws StackBadRequestError.
 */
export async function findFirstMatch(
  run: (query: StackQuery) => Promise<QueryResult>,
  query: StackQuery,
  predicate: (record: StackRecord) => boolean | Promise<boolean>,
  max = QUERY_ALL_MAX,
): Promise<StackRecord | undefined> {
  let cursor = query.cursor;
  let totalFetched = 0;
  do {
    const page = await run({ ...query, cursor });
    totalFetched += page.records.length;
    if (totalFetched > max) {
      throw new StackBadRequestError(
        `findFirstMatch: exceeded max of ${max} records without exhausting the cursor`,
      );
    }
    for (const record of page.records) {
      if (await predicate(record)) return record;
    }
    cursor = page.cursor ?? undefined;
  } while (cursor);
  return undefined;
}

/**
 * The `_entity` card claiming `did`, soft-deleted ones included, read as
 * stored through the unscoped Stack: matched on its content, which a
 * tombstone no longer carries. Unlisted cards count only when
 * `includeUnlisted` is set, which ScopedStack sets for the owner acting
 * alone. Behind Stack.getEntityByDid() and ScopedStack.getEntityByDid(),
 * which gates and presents what this finds. See docs/spec/identity.md
 * § DID bindings.
 */
export async function lookupEntityByDid(
  stack: Stack,
  did: EntityId,
  includeUnlisted: boolean,
): Promise<StackRecord | null> {
  const record = await findFirstMatch(
    (q) => stack.query(q),
    {
      filter: {
        baseId: SYSTEM_TYPES.ENTITY,
        includeDeleted: true,
        ...(includeUnlisted && { includeUnlisted: true }),
        ...(filtersContent(stack.capabilities) && { content: { did } }),
      },
    },
    (r) => (r.content as EntityContent).did === did,
  );
  return record ?? null;
}

/**
 * The `_app` card claiming `did`, deleted and unlisted included — the
 * binding rules make it single-valued. Takes the unscoped Stack, since no
 * scoped view may read past deletion and listing for everyone.
 * See docs/spec/identity.md § DID bindings.
 */
export function findAppCardByDid(stack: Stack, did: EntityId): Promise<StackRecord | undefined> {
  return findFirstMatch(
    (q) => stack.query(q),
    {
      filter: {
        baseId: SYSTEM_TYPES.APP,
        ...EVERY_RECORD,
        ...(filtersContent(stack.capabilities) && { content: { did } }),
      },
    },
    (r) => (r.content as AppContent).did === did,
  );
}

/**
 * Every `_install` Record, deleted and unlisted included — a deleted
 * install keeps its claims. Takes the unscoped Stack, as findAppCardByDid().
 */
export async function loadInstallRecords(
  stack: Stack,
): Promise<(StackRecord & { content: InstallContent })[]> {
  const records = await queryAllPages((q) => stack.query(q), {
    filter: { baseId: SYSTEM_TYPES.INSTALL, ...EVERY_RECORD },
  });
  return records as (StackRecord & { content: InstallContent })[];
}

/**
 * The CID every live `_revocation` names, read the way loadGrantRecords()
 * reads grants: unlisted ones count, deleted ones don't.
 * See docs/spec/access-control.md § Revoking a delegation.
 */
export async function loadRevokedCids(
  run: (query: StackQuery) => Promise<QueryResult>,
): Promise<ReadonlySet<string>> {
  const records = await queryAllPages(run, {
    filter: { typeId: `${SYSTEM_TYPES.REVOCATION}@1`, includeUnlisted: true },
  });
  return new Set(records.map((r) => (r.content as RevocationContent).cid));
}

/**
 * Every live `_succession`, as each `from` mapped to its `to`, read as
 * loadRevokedCids() reads revocations. See docs/spec/identity.md § Succession.
 */
export async function loadSuccessions(
  run: (query: StackQuery) => Promise<QueryResult>,
): Promise<ReadonlyMap<EntityId, EntityId>> {
  const records = await queryAllPages(run, {
    filter: { typeId: `${SYSTEM_TYPES.SUCCESSION}@1`, includeUnlisted: true },
  });
  return new Map(
    records.map((r) => {
      const { from, to } = r.content as SuccessionContent;
      return [from, to];
    }),
  );
}

/**
 * The `_succession` naming `did` on one side, deleted ones included, since a
 * deleted one keeps its claim as a card does. Takes the unscoped Stack, as
 * findAppCardByDid(). See docs/spec/identity.md § Succession.
 */
export async function findSuccession(
  stack: Stack,
  side: 'from' | 'to',
  did: EntityId,
): Promise<(StackRecord & { content: SuccessionContent }) | undefined> {
  const record = await findFirstMatch(
    (q) => stack.query(q),
    {
      filter: {
        baseId: SYSTEM_TYPES.SUCCESSION,
        ...EVERY_RECORD,
        ...(filtersContent(stack.capabilities) && { content: { [side]: did } }),
      },
    },
    (r) => (r.content as SuccessionContent)[side] === did,
  );
  return record as (StackRecord & { content: SuccessionContent }) | undefined;
}

/**
 * The associations of the stack's own roster, or null when `_config` names
 * none. A designated Record that is not a live `_group` names nobody, so
 * it reads as an empty roster, never as no roster. `read` hides deleted
 * Records, as Stack.get() does. See docs/spec/identity.md
 * § The stack's own roster.
 */
export async function loadStackRoster(read: RecordResolver): Promise<DataAssociation[] | null> {
  const config = await read(SYSTEM_TYPES.CONFIG);
  const rosterId = (config?.content as ConfigContent | undefined)?.rosterId;
  if (rosterId === undefined) return null;
  const roster = await read(rosterId);
  return roster && isGroupRecord(roster) ? (roster.associations ?? []) : [];
}

/**
 * Every `_grant` Record, cursor-walked through an unscoped query: a grant
 * decides who may read, so it can't sit behind a read check. Unlisted ones
 * count, as listing decides nothing about what a grant confers; deleted
 * ones don't, as soft-deleting is revoking. See docs/spec/unlisted.md.
 */
export async function loadGrantRecords(
  run: (query: StackQuery) => Promise<QueryResult>,
): Promise<(StackRecord & { content: GrantContent })[]> {
  const records = await queryAllPages(run, {
    filter: { typeId: `${SYSTEM_TYPES.GRANT}@1`, includeUnlisted: true },
  });
  return records as (StackRecord & { content: GrantContent })[];
}

/**
 * The role `entityId` holds on every roster that holds it, keyed by group
 * id — the one reading of which rosters reach an entity. A roster is a
 * live `_group`'s relationships: a Record outside the family or a deleted
 * Group reaches nobody, and unlisted ones count, as for grants above. See
 * docs/spec/access-control.md § Record-level permissions.
 */
export async function loadRosterRoles(
  run: (query: StackQuery) => Promise<QueryResult>,
  entityId: EntityId,
): Promise<Map<RecordId, GroupRole>> {
  const groups = await queryAllPages(run, {
    filter: {
      baseId: SYSTEM_TYPES.GROUP,
      relatedTo: { target: { kind: 'entity', entityId } },
      includeUnlisted: true,
    },
  });
  const roles = new Map<RecordId, GroupRole>();
  for (const group of groups) {
    const role = groupRoleFromAssociations(group.associations, entityId);
    if (role) roles.set(group.id, role);
  }
  return roles;
}
