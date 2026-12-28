/**
 * Charters
 * -------------------------------------------------------
 * What a `_charter` Record may say, and how a write to a Group reads
 * against it: the actions a rule can name, which of them a roster edit
 * takes, and whether a number of approvals meets a rule. Pure; the reads
 * that count approvals are in stack/approvals.ts, and the gate asking for
 * them is ScopeAuthority's.
 *
 * See docs/spec/charters.md.
 */

import { groupRoleFromAssociations, rosterEntryEntity } from './access.js';
import { associationDelta } from './associations/identity.js';
import { isValidIdFormat } from './id.js';
import { baseIdOf } from './schema.js';
import { CHARTER_ACTIONS, SYSTEM_TYPES } from './types/index.js';
import type { ValidationError } from './validate.js';
import type {
  CharterAction,
  CharterContent,
  CharterRule,
  DataAssociation,
  DeepReadonly,
  EntityId,
  GroupRole,
  RecordId,
  TypeId,
} from './types/index.js';

/** One change a rule can govern. `entityId` is whose standing moves, absent for the Group itself. */
export type CharterChange = { action: CharterAction; entityId?: EntityId };

/** What one write does to a Group, as its charter sees it. */
export type GroupWrite = {
  changes: CharterChange[];
  /** Whether it also moves something no rule can name, which takes a Group's admin. */
  other: boolean;
};

/**
 * The `optionId` a ballot approves a change by. It names the change whole,
 * so a ballot says what it approves whatever is later done to the poll.
 * See docs/spec/charters.md § Approvals.
 */
export function charterOptionId(
  groupId: RecordId,
  { action, entityId }: DeepReadonly<CharterChange>,
): string {
  return [action, groupId, ...(entityId === undefined ? [] : [entityId])].join(':');
}

/** The actions that take someone from one standing to another: an admin is also a member. */
export function standingActions(before: GroupRole | null, after: GroupRole | null) {
  const actions: CharterAction[] = [];
  if (before === null && after !== null) actions.push('add-member');
  if (before !== null && after === null) actions.push('remove-member');
  if (before !== 'admin' && after === 'admin') actions.push('add-admin');
  if (before === 'admin' && after !== 'admin') actions.push('remove-admin');
  return actions;
}

/** What replacing a Group's associations with `after` does to it. */
export function rosterWrite(
  before: DeepReadonly<DataAssociation[]>,
  after: DeepReadonly<DataAssociation[]>,
): GroupWrite {
  const entities = new Set<EntityId>();
  let other = false;
  for (const { association } of associationDelta(before, after)) {
    const entityId = rosterEntryEntity(association);
    if (entityId === null) other = true;
    else entities.add(entityId);
  }
  const changes: CharterChange[] = [];
  for (const entityId of entities) {
    const actions = standingActions(
      groupRoleFromAssociations(before, entityId),
      groupRoleFromAssociations(after, entityId),
    );
    if (actions.length === 0) other = true;
    changes.push(...actions.map((action) => ({ action, entityId })));
  }
  return { changes, other };
}

/** Whether `approvals` out of `electors` satisfies a rule. */
export function meetsRule(
  rule: DeepReadonly<CharterRule>,
  approvals: number,
  electors: number,
): boolean {
  return rule.count !== undefined
    ? approvals >= rule.count
    : rule.moreThan !== undefined && approvals > rule.moreThan * electors;
}

/** The rules a `_charter` holds its content to on top of the schema, asked on every write. */
export function validateCharter(typeId: TypeId, content: unknown): ValidationError[] {
  if (baseIdOf(typeId) !== SYSTEM_TYPES.CHARTER) return [];
  const { groupId, rules, adminTermDays } = content as Partial<
    Record<keyof CharterContent, unknown>
  >;
  const errors: ValidationError[] = [];
  // A value of the wrong kind is the schema's to refuse, here and below.
  if (typeof groupId === 'string' && !isValidIdFormat(groupId)) {
    errors.push({ path: 'groupId', message: `groupId "${groupId}" is not a record id` });
  }
  if (typeof adminTermDays === 'number' && !isPositiveInteger(adminTermDays)) {
    errors.push({ path: 'adminTermDays', message: 'Expected a positive whole number of days' });
  }
  if (Array.isArray(rules))
    rules.forEach((rule, i) => errors.push(...ruleErrors(rule, `rules[${i}]`)));
  return errors;
}

function ruleErrors(rule: Partial<CharterRule> | null, path: string): ValidationError[] {
  if (!rule || typeof rule !== 'object') return [];
  const errors: ValidationError[] = [];
  const { action, by, count, moreThan } = rule;
  if (typeof action === 'string' && !CHARTER_ACTIONS.includes(action)) {
    errors.push({ path: `${path}.action`, message: `Unknown charter action "${action}"` });
  }
  if (typeof by === 'string' && by !== 'member' && by !== 'admin') {
    errors.push({ path: `${path}.by`, message: 'Expected "member" or "admin"' });
  }
  if ((count === undefined) === (moreThan === undefined)) {
    errors.push({ path, message: 'A rule has exactly one of count and moreThan' });
  }
  if (typeof count === 'number' && !isPositiveInteger(count)) {
    errors.push({ path: `${path}.count`, message: 'Expected a positive whole number' });
  }
  if (typeof moreThan === 'number' && !(moreThan >= 0 && moreThan < 1)) {
    errors.push({
      path: `${path}.moreThan`,
      message: 'Expected a share from 0 up to, not including, 1',
    });
  }
  return errors;
}

const isPositiveInteger = (n: number): boolean => Number.isInteger(n) && n > 0;

/** `action` by one admin alone, or by more than half the members together. */
const adminOrMajority = (action: CharterAction): CharterRule[] => [
  { action, by: 'admin', count: 1 },
  { action, by: 'member', moreThan: 0.5 },
];

/**
 * Starting points for a charter, everything but the Group each would name.
 * See docs/spec/charters.md § Templates.
 */
export const CHARTER_TEMPLATES = {
  /** Two admins to remove anyone, name an admin or delete the Group. */
  twoAdmins: {
    rules: (['remove-member', 'remove-admin', 'add-admin', 'delete'] as const).map((action) => ({
      action,
      by: 'admin',
      count: 2,
    })),
  },
  /** A majority of members can replace an admin, whom admins can still replace alone. */
  recall: { rules: [...adminOrMajority('remove-admin'), ...adminOrMajority('add-admin')] },
  /** An admin's standing lapses after a year unless admins or a majority of members renew it. */
  yearlyTerms: {
    rules: [...adminOrMajority('remove-admin'), ...adminOrMajority('add-admin')],
    adminTermDays: 365,
  },
} satisfies DeepReadonly<Record<string, Omit<CharterContent, 'groupId'>>>;
