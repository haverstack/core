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
 * A chain must name its families as a list, as a grant names one: each
 * link's policy is empty or constrains `.baseId` to listed values, with
 * `==` or an `or` of `==`, and at least one link constrains it. Any other
 * chain is refused, since what it allows can't be read as a list. Whether
 * what it names conveys anything is core's question, asked by the grant
 * rules, not this verifier's.
 *
 * One command sits outside that set: `/haverstack/identity/succeed`, by
 * which an identity names its successor. A chain of it is a succession
 * rather than a record delegation, and no chain is both.
 * See docs/spec/identity.md § Successor commitment.
 *
 * delegationVerifier() is what `Stack.open({ verifyDelegation })` takes:
 * core hands it each session's chain, once per operation.
 * See docs/spec/access-control.md § Signed delegations.
 */

import type {
  DeepReadonly,
  DelegationVerifier,
  RecordVerb,
  VerifiedDelegation,
} from '@haverstack/core';
import { commandCovers } from './command.js';
import type { Delegation } from './delegation.js';
import { UcanError } from './errors.js';
import type { Statement } from './policy.js';
import { checkChain, type ChainOptions } from './chain.js';
import { decodeDelegation } from './delegation.js';

/** Proves every record verb, and only those. */
export const RECORD_COMMAND = '/haverstack/record';

/** Names the audience as the identity succeeding the subject. */
export const SUCCEED_COMMAND = '/haverstack/identity/succeed';

export const recordCommand = (verb: RecordVerb): string => `${RECORD_COMMAND}/${verb}`;

const RECORD_VERBS: DeepReadonly<RecordVerb[]> = ['create', 'read', 'update', 'delete'];

/** The one family `==` names, or null for any other statement. */
const namedFamily = (statement: DeepReadonly<Statement>): string | null =>
  statement.op === '==' &&
  statement.selector.source === '.baseId' &&
  typeof statement.value === 'string'
    ? statement.value
    : null;

const notAList = (why: string): UcanError =>
  new UcanError('unsupported', `The delegation chain does not list its families: ${why}.`);

/** The families a link's policy names, or null when it constrains none. */
const linkFamilies = (link: DeepReadonly<Delegation>): Set<string> | null => {
  if (link.policy.length === 0) return null;
  const statement = link.policy[0]!;
  const named =
    link.policy.length !== 1
      ? []
      : statement.op === 'or'
        ? statement.statements.map(namedFamily)
        : [namedFamily(statement)];
  if (named.length === 0 || named.some((family) => family === null)) {
    throw notAList(`delegation ${link.cid}'s policy constrains something else`);
  }
  return new Set(named as string[]);
};

/** What a chain names: the families every constraining link lists, and the verbs every link covers. */
const named = (chain: DeepReadonly<Delegation[]>): { families: string[]; verbs: RecordVerb[] } => {
  const lists = chain.map(linkFamilies).filter((set): set is Set<string> => set !== null);
  if (lists.length === 0) throw notAList('no link names a family');
  return {
    families: [...lists[0]!].filter((family) => lists.every((set) => set.has(family))),
    verbs: RECORD_VERBS.filter((verb) =>
      chain.every((link) => commandCovers(link.cmd, recordCommand(verb))),
    ),
  };
};

/**
 * Whether a chain is a succession, refusing one that reaches SUCCEED_COMMAND
 * without being wholly that: mixed with another command, delegated through a
 * parent such as `/`, or narrowed by a policy.
 */
const isSuccession = (chain: DeepReadonly<Delegation[]>): boolean => {
  if (!chain.some((link) => commandCovers(link.cmd, SUCCEED_COMMAND))) return false;
  if (chain.every((link) => link.cmd === SUCCEED_COMMAND && link.policy.length === 0)) return true;
  throw new UcanError(
    'unsupported',
    `A delegation chain covering ${SUCCEED_COMMAND} must name exactly that in every link, with no policy.`,
  );
};

/** How many did:key signatures a verifier remembers, oldest dropped first. */
const SIGNATURE_CACHE_SIZE = 10_000;

/**
 * A DelegationVerifier for UCAN Delegation 1.0 chains: signatures, the
 * links from subject to audience, which kind of chain it is, and what a
 * record delegation names. Time bounds and revocation are core's, against
 * its own clock and Records. A did:key link's signature is checked once and
 * remembered by CID, as UCAN recommends, so revalidating on every operation
 * costs little. Pass the same `resolveKey` to didVerifier(), so the
 * handshake authenticates exactly the identities chains accept as issuers.
 */
export const delegationVerifier = (
  options: DeepReadonly<ChainOptions> = {},
): DelegationVerifier => {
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
    const read = {
      subjectId: valid.subject,
      principalId: valid.audience,
      notBefore: seconds(valid.notBefore),
      expiresAt: seconds(valid.expiresAt),
      cids: valid.delegations.map((d) => d.cid),
      issuers: valid.delegations.map((d) => d.iss),
    };
    return isSuccession(valid.delegations)
      ? { kind: 'succession', ...read }
      : { kind: 'record', ...read, ...named(valid.delegations) };
  };
};
