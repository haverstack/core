/**
 * Type-level grants
 * -------------------------------------------------------
 * The bodies of Stack.grantType(), listTypeGrants() and revokeType(), whose
 * doc comments describe the contract. Written against Stack's public API
 * alone. See docs/spec/access-control.md § Type-level grants.
 */

import {
  validateGrant,
  grantCoversGrantee,
  grantReach,
  matchesGrantTarget,
  sameActions,
  validateGrantTarget,
} from '../grants.js';
import { ARGUMENTS_INVALID, StackValidationError } from '../errors.js';
import { assertFamilyId } from '../query-validation.js';
import { loadGrantRecords } from './reads.js';
import { loadCharters, loadRosterRoles } from './rosters.js';
import { Lazy } from '../lazy.js';
import { SYSTEM_TYPES } from '../types/index.js';
import type { GrantQuery } from '../grants.js';
import type { BaseId, DeepReadonly, GrantContent, StackRecord, TypeGrant } from '../types/index.js';
import type { Stack } from './stack.js';

export async function grantType(
  stack: Stack,
  baseId: BaseId,
  grant: DeepReadonly<TypeGrant>,
): Promise<StackRecord & { content: GrantContent }> {
  validateGrantTarget(grant.grantee);
  const errors = validateGrant(baseId, grant.actions);
  if (errors.length > 0) throw new StackValidationError(errors, ARGUMENTS_INVALID);
  return stack.create<GrantContent>(`${SYSTEM_TYPES.GRANT}@1`, {
    baseId,
    actions: grant.actions,
    grantee: grant.grantee,
  });
}

export async function listTypeGrants(
  stack: Stack,
  query?: GrantQuery,
): Promise<(StackRecord & { content: GrantContent })[]> {
  if (query !== undefined) validateGrantTarget(query, true);
  const all = await loadGrantRecords((q) => stack.query(q));
  if (query === undefined) return all;
  if (query.kind !== 'entity') {
    return all.filter((r) => matchesGrantTarget(r.content, query));
  }

  // An entity query resolves group rosters, since a grant naming a group
  // the entity belongs to also currently applies to them. Shares
  // grantCoversGrantee() with the access checks, so a listing can't
  // disagree with them about who a grant covers.
  const rosters = new Lazy(async () => {
    const roles = await loadRosterRoles(stack, query.entityId, () => loadCharters(stack));
    return roles.value;
  });
  const result: (StackRecord & { content: GrantContent })[] = [];
  for (const r of all) {
    const covers = await grantCoversGrantee(r.content, query.entityId, {
      allowDefault: true,
      allowGroup: true,
      roles: () => rosters.get(),
    });
    if (covers) result.push(r);
  }
  return result;
}

export async function revokeType(
  stack: Stack,
  baseId: BaseId,
  grant: DeepReadonly<TypeGrant>,
): Promise<(StackRecord & { content: GrantContent })[]> {
  validateGrantTarget(grant.grantee);
  assertFamilyId(baseId, 'revokeType');
  const all = await loadGrantRecords((q) => stack.query(q));
  const matches = all.filter((r) => {
    const c = r.content;
    // Establishes the family and that `actions` is a list, so the exact
    // match below reads a real one. Matched against the stored list
    // rather than the reach, so a grant carrying an action this
    // vocabulary drops is not withdrawn by a target that omits it.
    const reach = grantReach(c);
    if (!reach || reach.familyId !== baseId) return false;
    if (!matchesGrantTarget(c, grant.grantee)) return false;
    return sameActions(c.actions, grant.actions);
  });
  for (const match of matches) await stack.delete(match.id);
  return matches;
}
