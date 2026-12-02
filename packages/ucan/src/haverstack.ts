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
 * A chain must convey something, named as a grant names it: each link's
 * policy is empty or constrains `.baseId` to listed values, with `==` or
 * an `or` of `==`, at least one link constrains it, and some family and
 * some record verb survive every link. Any other chain is refused, so what
 * a delegation allows is a list core reads without asking which families
 * the stack defines.
 *
 * delegationVerifier() is what `Stack.open({ verifyDelegation })` takes:
 * core hands it each session's chain, once per operation.
 * See docs/spec/access-control.md § Signed delegations.
 */

import type { DelegationVerifier, RecordVerb, VerifiedDelegation } from '@haverstack/core';
import { commandCovers } from './command.js';
import type { Delegation } from './delegation.js';
import { UcanError } from './errors.js';
import type { Statement } from './policy.js';
import { checkChain, type ChainOptions } from './chain.js';
import { decodeDelegation } from './delegation.js';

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

const conveysNothing = (why: string): UcanError =>
  new UcanError('unsupported', `The delegation chain conveys nothing: ${why}.`);

/** The families a link's policy names, or null when it constrains none. */
const linkFamilies = (link: Delegation): Set<string> | null => {
  if (link.policy.length === 0) return null;
  const statement = link.policy[0]!;
  const named =
    link.policy.length !== 1
      ? []
      : statement.op === 'or'
        ? statement.statements.map(namedFamily)
        : [namedFamily(statement)];
  if (named.length === 0 || named.some((family) => family === null)) {
    throw conveysNothing(`delegation ${link.cid}'s policy does not list the families it allows`);
  }
  return new Set(named as string[]);
};

/** What a chain conveys: the families every constraining link names, and the verbs every link covers. */
const conveyed = (chain: readonly Delegation[]): { families: string[]; verbs: RecordVerb[] } => {
  const named = chain.map(linkFamilies).filter((set): set is Set<string> => set !== null);
  if (named.length === 0) throw conveysNothing('no link names a family');
  const families = [...named[0]!].filter((family) => named.every((set) => set.has(family)));
  if (families.length === 0) throw conveysNothing('no family is named by every link');
  const verbs = RECORD_VERBS.filter((verb) =>
    chain.every((link) => commandCovers(link.cmd, recordCommand(verb))),
  );
  if (verbs.length === 0) throw conveysNothing('no record verb is covered by every link');
  return { families, verbs };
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
export const delegationVerifier = (options: ChainOptions = {}): DelegationVerifier => {
  const verified = new Set<string>();
  return async (chain): Promise<VerifiedDelegation> => {
    const valid = await checkChain(
      await Promise.all(chain.map((link) => decodeDelegation(new Uint8Array(link)))),
      options,
      verified,
    );
    for (const cid of verified) {
      if (verified.size <= SIGNATURE_CACHE_SIZE) break;
      verified.delete(cid);
    }
    const seconds = (s: number | null) => (s === null ? null : new Date(s * 1000));
    return {
      subjectId: valid.subject,
      principalId: valid.audience,
      notBefore: seconds(valid.notBefore),
      expiresAt: seconds(valid.expiresAt),
      ...conveyed(valid.delegations),
      cids: valid.delegations.map((d) => d.cid),
    };
  };
};
