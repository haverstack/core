/**
 * The governance log
 * -------------------------------------------------------
 * The changes made to who governs a stack, read back for the people they
 * govern: the designated roster's journal, the journals of the grants
 * naming it, and each change of the designation itself. A view over
 * journals that already exist, written against Stack's reads alone, so it
 * stores nothing and there is nothing here for an admin to skip or edit.
 *
 * Stack.getGovernanceLog() serves it whole; ScopedStack.getGovernanceLog()
 * keeps the entries membershipOf() covers.
 *
 * See docs/spec/journal.md § The governance log.
 */

import { groupRoleFromAssociations } from '../access.js';
import { StackBadRequestError, StackNotFoundError } from '../errors.js';
import { matchesGrantTarget } from '../grants.js';
import { assertWindowInteger } from '../query-validation.js';
import { bumpsVersion } from '../record-changes.js';
import { queryAllPages } from './reads.js';
import { EVERY_RECORD, SYSTEM_TYPES } from '../types/index.js';
import type { Stack } from './stack.js';
import type {
  Association,
  ConfigContent,
  DeepReadonly,
  EntityId,
  GovernanceLogEntry,
  GovernanceLogPage,
  GovernanceLogQuery,
  GrantContent,
  GroupRole,
  RecordId,
  RecordJournalEntry,
  StackRecord,
} from '../types/index.js';

/** One refusal for no roster and for one the requester may not learn of. */
export const noRosterRefusal = (): StackNotFoundError =>
  new StackNotFoundError('This stack has no governance log: `_config` designates no roster.');

/**
 * Every governance change on a stack whose roster is `rosterId`, in log
 * order. `journal` is that roster's, read once by the caller, so the entries
 * served and the membership periods filtering them come from the same read.
 */
export async function loadGovernanceLog(
  stack: Stack,
  rosterId: RecordId,
  journal: RecordJournalEntry[],
): Promise<GovernanceLogEntry[]> {
  const namesRoster = (content: unknown): boolean =>
    content !== undefined &&
    matchesGrantTarget(content as GrantContent, { kind: 'group', groupId: rosterId, role: 'any' });
  const rosterIdOf = (content: unknown) => (content as ConfigContent | undefined)?.rosterId;

  const roster = journal.map((entry) => ({ recordId: rosterId, entry }));
  const config = await entriesWhere(
    stack,
    SYSTEM_TYPES.CONFIG,
    (before, after) => rosterIdOf(before) !== rosterIdOf(after),
  );
  const grants = await queryAllPages((q) => stack.query(q), {
    filter: { baseId: SYSTEM_TYPES.GRANT, ...EVERY_RECORD },
  });
  const granted: GovernanceLogEntry[] = [];
  for (const grant of grants) {
    // A grantee can be edited, so a grant past its first version may have
    // named the roster before.
    if (grant.version === 1 && !namesRoster(grant.content)) continue;
    granted.push(
      ...(await entriesWhere(
        stack,
        grant.id,
        (before, after) => namesRoster(before) || namesRoster(after),
      )),
    );
  }
  return [...roster, ...config, ...granted].sort((a, b) => compareKeys(keyOf(a), keyOf(b)));
}

/**
 * The entries of `id`'s journal that `matters` accepts, asked of the
 * content each write found and the content it left. The journal is read
 * first, so the content read after it reaches every version it names.
 */
async function entriesWhere(
  stack: Stack,
  id: RecordId,
  matters: (before: unknown, after: unknown) => boolean,
): Promise<GovernanceLogEntry[]> {
  const journal = await stack.getJournal(id);
  const record = await stack.get(id, { includeDeleted: true });
  const contents = new Map<number, unknown>();
  if (record) contents.set(record.version, record.content);
  for (const { version, content } of await stack.getVersions(id)) contents.set(version, content);
  return journal
    .filter(({ ops, version }) =>
      matters(contents.get(bumpsVersion(ops) ? version - 1 : version), contents.get(version)),
    )
    .map((entry) => ({ recordId: id, entry }));
}

/**
 * Which entries fall within the periods `entityId` was on the roster, or
 * null for someone who never was. The roster's own entries are placed by
 * `seq`, which is exact; the rest by `at`, both ends included. `roster` is
 * read before `journal`, so what it holds stands wherever no entry moved it.
 * See docs/spec/journal.md § Who sees which entries.
 */
export function membershipOf(
  entityId: EntityId,
  roster: StackRecord,
  journal: RecordJournalEntry[],
): ((logged: GovernanceLogEntry) => boolean) | null {
  const roleOn = (a: Association): GroupRole | null =>
    a.kind === 'relationship' ? groupRoleFromAssociations([a], entityId) : null;
  const movesIn = (entry: RecordJournalEntry) =>
    (entry.associations ?? []).flatMap(({ op, association }) => {
      const role = roleOn(association);
      return role ? [{ role, held: op !== 'remove' }] : [];
    });

  // A create's entry names no associations, so what the roster began with is
  // read back from the first move of each role, or from how it stands now.
  const held = new Set((roster.associations ?? []).map(roleOn).filter((role) => role !== null));
  for (const { role, held: added } of journal.flatMap(movesIn).reverse()) {
    if (added) held.delete(role);
    else held.add(role);
  }

  const periods: { from: number; to: number }[] = [];
  const open = (from: Date) => periods.push({ from: from.getTime(), to: Infinity });
  if (held.size > 0) open(journal[0]?.at ?? roster.createdAt);
  const covered = new Set<number>();
  for (const entry of journal) {
    const before = held.size > 0;
    for (const { role, held: added } of movesIn(entry)) {
      if (added) held.add(role);
      else held.delete(role);
    }
    const after = held.size > 0;
    if (before || after) covered.add(entry.seq);
    if (!before && after) open(entry.at);
    if (before && !after) periods.at(-1)!.to = entry.at.getTime();
  }
  if (periods.length === 0) return null;

  return ({ recordId, entry }) => {
    if (recordId === roster.id) return covered.has(entry.seq);
    const at = entry.at.getTime();
    return periods.some(({ from, to }) => from <= at && at <= to);
  };
}

/** Where an entry falls in the log: when, then on which Record, then which of its entries. */
type LogKey = [at: number, recordId: RecordId, seq: number];

const keyOf = ({ recordId, entry }: GovernanceLogEntry): LogKey => [
  entry.at.getTime(),
  recordId,
  entry.seq,
];

const compareKeys = (a: LogKey, b: LogKey): number =>
  a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) || a[2] - b[2];

/**
 * A page of `entries`, which are in log order. The cursor names the last
 * entry's place rather than a count, so an entry appended between pages
 * moves no boundary.
 */
export function pageOf(
  entries: GovernanceLogEntry[],
  { after, limit }: DeepReadonly<GovernanceLogQuery>,
): GovernanceLogPage {
  const from = after === undefined ? null : decodeCursor(after);
  const rest = from ? entries.filter((e) => compareKeys(keyOf(e), from) > 0) : entries;
  const page = rest.slice(0, limit);
  const more = page.length < rest.length;
  return { entries: page, cursor: more ? btoa(JSON.stringify(keyOf(page.at(-1)!))) : null };
}

/** The log's window, refused as assertValidJournalQuery() refuses a journal's. */
export function assertValidGovernanceLogQuery(query: DeepReadonly<GovernanceLogQuery>): void {
  if (query.after !== undefined) decodeCursor(query.after);
  assertGovernanceLogLimit(query.limit);
}

export function assertGovernanceLogLimit(limit: number | undefined): void {
  assertWindowInteger(limit, 'governance log limit', 1);
}

function decodeCursor(cursor: string): LogKey {
  let key: unknown;
  try {
    key = JSON.parse(atob(cursor));
  } catch {
    key = null;
  }
  if (
    !Array.isArray(key) ||
    key.length !== 3 ||
    !Number.isInteger(key[0]) ||
    typeof key[1] !== 'string' ||
    !Number.isInteger(key[2])
  ) {
    throw new StackBadRequestError(`Invalid governance log cursor: malformed "${cursor}"`);
  }
  return key as LogKey;
}
