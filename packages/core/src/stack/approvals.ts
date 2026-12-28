/**
 * Approvals
 * -------------------------------------------------------
 * Whether a Group has approved a change its charter puts to a rule. The
 * requester approves by asking; everyone else by a ballot on one commons
 * poll. Read through the unscoped Stack, since a tally may not depend on
 * which ballots the requester can see.
 *
 * See docs/spec/charters.md § Approvals.
 */

import { charterOptionId, meetsRule, standingActions } from '../charters.js';
import type { CharterChange } from '../charters.js';
import { Lazy } from '../lazy.js';
import { filtersContent } from '../query-validation.js';
import { queryAllPages } from './reads.js';
import { entitiesHolding, rosterInForce, rosterMoves } from './rosters.js';
import type { CharterRecord, GroupRoster } from './rosters.js';
import type { DeepReadonly, EntityId, StackRecord } from '../types/index.js';
import type { Stack } from './stack.js';

/** The commons types approvals are carried by. See docs/commons/poll.md. */
const POLL_TYPE_ID = 'org.haverstack/poll@1';
const VOTE_TYPE_ID = 'org.haverstack/vote@1';

type PollContent = { options: { id: string }[]; method?: string; scoreMax?: number };
type VoteContent = { pollId: string; choices: { optionId: string; score: number }[] };

/**
 * Whether any rule the charter has for `change` is met with `requester`
 * making it. A rule is only open to someone it counts, and polls are read
 * only when the requester alone doesn't meet one.
 */
export async function isApproved(
  stack: Stack,
  group: GroupRoster,
  charter: CharterRecord,
  change: DeepReadonly<CharterChange>,
  requester: EntityId,
): Promise<boolean> {
  const roster = (await rosterInForce(stack, group, charter)).value;
  const polls = new Lazy(() => loadApprovers(stack, group, change));
  for (const rule of charter.content.rules) {
    if (rule.action !== change.action) continue;
    const electors = entitiesHolding(roster, rule.by);
    if (!electors.has(requester)) continue;
    if (meetsRule(rule, 1, electors.size)) return true;
    for (const approvers of await polls.get()) {
      const approving = [...electors].filter((e) => e === requester || approvers.has(e));
      if (meetsRule(rule, approving.length, electors.size)) return true;
    }
  }
  return false;
}

/**
 * Who approves `change` on each poll that can: one about the Group,
 * offering the change, and opened since the Group last made it — so
 * carrying a change out spends every poll that approved it.
 */
async function loadApprovers(
  stack: Stack,
  group: GroupRoster,
  change: DeepReadonly<CharterChange>,
): Promise<Set<EntityId>[]> {
  const optionId = charterOptionId(group.id, change);
  const polls = await queryAllPages((q) => stack.query(q), {
    filter: {
      typeId: POLL_TYPE_ID,
      relatedTo: { target: { kind: 'record', recordId: group.id } },
      includeUnlisted: true,
    },
  });
  if (polls.length === 0) return [];
  const lastMade = await lastMadeAt(stack, group, change);

  const approvers: Set<EntityId>[] = [];
  for (const poll of polls) {
    const { options, method, scoreMax = 1 } = poll.content as PollContent;
    if (method !== 'approval' || !Number.isInteger(scoreMax) || scoreMax < 1) continue;
    if (!options.some(({ id }) => id === optionId)) continue;
    if (poll.createdAt.getTime() <= lastMade) continue;

    const counted = new Set<EntityId>();
    for (const [voter, ballot] of await standingBallots(stack, poll.id)) {
      if (!lastWrittenBy(stack, ballot, voter)) continue;
      const entry = (ballot.content as VoteContent).choices.find(
        ({ optionId: id, score }) =>
          id === optionId && Number.isInteger(score) && score >= 0 && score <= scoreMax,
      );
      if (entry && entry.score > 0) counted.add(voter);
    }
    approvers.push(counted);
  }
  return approvers;
}

/** When the Group's journal last records this change, or -Infinity if it never has. */
async function lastMadeAt(
  stack: Stack,
  group: GroupRoster,
  { action, entityId }: DeepReadonly<CharterChange>,
): Promise<number> {
  const journal = await stack.getJournal(group.id);
  const made =
    entityId === undefined
      ? journal.filter(({ ops }) => (ops as string[]).includes(action))
      : rosterMoves(entityId, group, journal)
          .moves.filter(({ before, after }) => standingActions(before, after).includes(action))
          .map(({ entry }) => entry);
  return made.at(-1)?.at.getTime() ?? -Infinity;
}

/** Each voter's one ballot on a poll: their first. See docs/commons/poll.md § Counting methods. */
async function standingBallots(stack: Stack, pollId: string): Promise<Map<EntityId, StackRecord>> {
  const votes = await queryAllPages((q) => stack.query(q), {
    filter: {
      typeId: VOTE_TYPE_ID,
      includeUnlisted: true,
      ...(filtersContent(stack.capabilities) && { content: { pollId } }),
    },
  });
  const ballots = new Map<EntityId, StackRecord>();
  const cast = votes
    .filter((v) => (v.content as VoteContent).pollId === pollId)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));
  for (const vote of cast) {
    const voter = vote.createdBy?.subjectId;
    if (voter !== undefined && !ballots.has(voter)) ballots.set(voter, vote);
  }
  return ballots;
}

/**
 * Whether a ballot reads as its voter last left it. Anyone who may update
 * the family can edit another's ballot, and an app acting for a member
 * holds none of their standing on a roster, so neither can approve for them.
 */
function lastWrittenBy(stack: Stack, ballot: StackRecord, voter: EntityId): boolean {
  const by = ballot.updatedBy;
  return (
    by?.subjectId === voter &&
    (by.principalId === undefined || by.principalId === stack.ownerEntityId)
  );
}
