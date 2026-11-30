/**
 * Haverstack's commands, and the verifier a stack is opened with
 * -------------------------------------------------------
 * A delegation reaches a stack's records through four commands, one per
 * grant action, all under `/haverstack/record`: `create`, `read`, `update`
 * and `delete`, each invoked with the family it acts on as `{ baseId }`.
 * The set is closed, so a delegation of `/haverstack/record` never gains a
 * verb it wasn't signed for. There is no `-own`/`-any` split, since on the
 * principal's side of a request the two mean the same thing.
 *
 * A chain must name its families, as a grant does: each link's policy is
 * empty or constrains `.baseId` to listed values, with `==` or an `or` of
 * `==`, and at least one link constrains it. Any other policy, and a chain
 * reaching every family, is refused to act on, so what a delegation allows
 * is a list core reads without asking which families the stack defines.
 *
 * delegationVerifier() is what `Stack.open({ verifyDelegation })` takes:
 * core hands it each session's chain, once per operation, and each chain a
 * revocation names. See docs/spec/access-control.md § Signed delegations.
 */

import type { DelegationVerifier, RecordVerb, VerifiedDelegation } from '@haverstack/core';
import { commandCovers } from './command.js';
import type { Delegation } from './delegation.js';
import type { Statement } from './policy.js';
import { checkChain, type ChainOptions } from './chain.js';
import { decodeDelegation } from './delegation.js';
import { stripFragment } from './did-key.js';

/** Proves every record verb, and only those. */
export const RECORD_COMMAND = '/haverstack/record';

export const recordCommand = (verb: RecordVerb): string => `${RECORD_COMMAND}/${verb}`;

const RECORD_VERBS: readonly RecordVerb[] = ['create', 'read', 'update', 'delete'];

/** The one family `==` names, or null for any other statement. */
const namedFamily = (statement: Statement): string | null =>
  statement.op === '==' &&
  statement.selector.source === '.baseId' &&
  typeof statement.value === 'string'
    ? statement.value
    : null;

/** Families a link's policy names: none (null), a set, or `false` for a policy that doesn't list them. */
const linkFamilies = (link: Delegation): Set<string> | null | false => {
  if (link.policy.length === 0) return null;
  if (link.policy.length !== 1) return false;
  const statement = link.policy[0]!;
  const named =
    statement.op === 'or' ? statement.statements.map(namedFamily) : [namedFamily(statement)];
  if (named.length === 0 || named.some((family) => family === null)) return false;
  return new Set(named as string[]);
};

/**
 * The families every constraining link names, or null where the chain
 * doesn't name them as a grant does: no link constrains `.baseId`, or one
 * constrains it any other way. Core refuses such a chain to act on, and
 * reads no families from it to revoke.
 */
const chainFamilies = (chain: readonly Delegation[]): string[] | null => {
  const each = chain.map(linkFamilies);
  if (each.includes(false)) return null;
  const named = each.filter((set): set is Set<string> => set instanceof Set);
  if (named.length === 0) return null;
  return [...named[0]!].filter((family) => named.every((set) => set.has(family)));
};

/** How many did:key signatures a verifier remembers, oldest dropped first. */
const SIGNATURE_CACHE_SIZE = 10_000;

/**
 * A DelegationVerifier for UCAN Delegation 1.0 chains: signatures, the
 * links from subject to audience, and what the chain names. Time bounds and
 * revocation are core's, against its own clock and Records. A did:key
 * link's signature is checked once and remembered by CID, as UCAN
 * recommends, so revalidating on every operation costs little. Pass the
 * same `resolveKey` to didVerifier(), so the handshake authenticates
 * exactly the identities chains accept as issuers.
 */
export const delegationVerifier = (
  options: Pick<ChainOptions, 'resolveKey'> = {},
): DelegationVerifier => {
  const verified = new Set<string>();
  return async (chain): Promise<VerifiedDelegation> => {
    const valid = await checkChain(
      await Promise.all(chain.map((link) => decodeDelegation(new Uint8Array(link)))),
      { ...options, timeBounds: false },
      verified,
    );
    for (const cid of verified) {
      if (verified.size <= SIGNATURE_CACHE_SIZE) break;
      verified.delete(cid);
    }
    const seconds = (s: number | null | undefined) => (s == null ? null : new Date(s * 1000));
    return {
      subjectId: valid.subject,
      principalId: valid.audience,
      notBefore: seconds(valid.notBefore),
      expiresAt: seconds(valid.expiresAt),
      families: chainFamilies(valid.delegations),
      verbs: RECORD_VERBS.filter((verb) =>
        valid.delegations.every((link) => commandCovers(link.cmd, recordCommand(verb))),
      ),
      links: valid.delegations.map((d) => ({ cid: d.cid, issuerId: stripFragment(d.iss) })),
    };
  };
};
