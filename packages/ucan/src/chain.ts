/**
 * Delegation chains
 * -------------------------------------------------------
 * A chain runs from its subject to the principal holding it: the first
 * delegation is issued by the subject itself, and each one's audience
 * issues the next. Validating it checks what the chain is: every link's
 * signature and the links between them. Whether it holds at a moment —
 * its time bounds, and whether a link was revoked — is the caller's, who
 * owns the clock and the revocations, so the bounds are reported, not
 * enforced. Whether the chain authorizes a particular command and
 * arguments is asked of a validated chain by authorizes(), since one
 * chain answers many.
 *
 * Powerline delegations (`sub: null`) are refused. A stack grants through
 * its own records rather than by receiving delegations, so a chain always
 * names its subject outright.
 */

import { commandCovers } from './command.js';
import { parseDidKey, stripFragment, type IssuerKey } from './did-key.js';
import type { Delegation } from './delegation.js';
import { UcanError } from './errors.js';
import { evaluatePolicy, type IpldValue } from './policy.js';
import { verifySignature } from './signature.js';

export type ChainOptions = {
  /** The key behind a DID that isn't a did:key, or null if it can't be resolved. */
  resolveKey?: (did: string) => Promise<IssuerKey | null>;
};

export type ValidChain = {
  /** The DID the chain is about, and whose authority it carries. */
  subject: string;
  /** The DID the last delegation names: who may act under the chain. */
  audience: string;
  /** Latest `nbf` in the chain, in Unix seconds, or null if no link has one. */
  notBefore: number | null;
  /** Earliest `exp` in the chain, in Unix seconds, or null if no link expires. */
  expiresAt: number | null;
  delegations: readonly Delegation[];
};

const issuerKey = async (did: string, options: ChainOptions): Promise<IssuerKey> => {
  const key = parseDidKey(did) ?? (await options.resolveKey?.(stripFragment(did))) ?? null;
  if (!key) throw new UcanError('unsupported', `Cannot resolve a key for issuer "${did}".`);
  return key;
};

/** Validate a chain given root first: the subject's own delegation, then each one it led to. */
export const validateChain = (
  chain: readonly Delegation[],
  options: ChainOptions = {},
): Promise<ValidChain> => checkChain(chain, options, null);

/**
 * validateChain(), remembering in `verified` the CIDs whose signatures it
 * checked against a did:key, whose key never changes. A key resolved any
 * other way is checked every time, since its DID's keys can rotate.
 */
export const checkChain = async (
  chain: readonly Delegation[],
  options: ChainOptions,
  verified: Set<string> | null,
): Promise<ValidChain> => {
  if (chain.length === 0) throw new UcanError('misaligned', 'A delegation chain cannot be empty.');

  const root = chain[0]!;
  if (root.sub === null || stripFragment(root.iss) !== stripFragment(root.sub)) {
    throw new UcanError('misaligned', 'The first delegation must be issued by its subject.');
  }
  const subject = stripFragment(root.sub);

  let notBefore: number | null = null;
  let expiresAt: number | null = null;
  for (let i = 0; i < chain.length; i++) {
    const link = chain[i]!;
    if (link.sub === null) {
      throw new UcanError('misaligned', 'Powerline delegations (sub: null) are not accepted.');
    }
    if (stripFragment(link.sub) !== subject) {
      throw new UcanError('misaligned', 'Every delegation in a chain must name the same subject.');
    }
    if (i > 0 && stripFragment(chain[i - 1]!.aud) !== stripFragment(link.iss)) {
      throw new UcanError(
        'misaligned',
        `Delegation ${i} is not issued by its predecessor's audience.`,
      );
    }
    if (!verified?.has(link.cid)) {
      const key = await issuerKey(link.iss, options);
      if (key.alg !== link.alg) {
        throw new UcanError(
          'signature',
          `Delegation ${link.cid} is signed with the wrong algorithm.`,
        );
      }
      if (!verifySignature(link.alg, key.publicKey, link.signature, link.signedBytes)) {
        throw new UcanError('signature', `Delegation ${link.cid} has an invalid signature.`);
      }
      if (parseDidKey(link.iss)) verified?.add(link.cid);
    }

    if (link.nbf !== undefined) notBefore = Math.max(notBefore ?? link.nbf, link.nbf);
    if (link.exp !== null) expiresAt = Math.min(expiresAt ?? link.exp, link.exp);
  }

  return {
    subject,
    audience: stripFragment(chain[chain.length - 1]!.aud),
    notBefore,
    expiresAt,
    delegations: chain,
  };
};

/**
 * Whether a validated chain authorizes `cmd` with `args`: every delegation
 * in it must prove the command and accept the arguments, since each link
 * can only narrow what the one before it gave.
 */
export const authorizes = (chain: ValidChain, cmd: string, args: IpldValue): boolean =>
  chain.delegations.every((d) => commandCovers(d.cmd, cmd) && evaluatePolicy(d.policy, args));
