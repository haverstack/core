/**
 * Naming a successor
 * -------------------------------------------------------
 * A did:key can't rotate, so an identity commits to a successor key when it
 * is created, and that key later names the identity's new DID. Both are
 * ordinary delegations of SUCCEED_COMMAND, so `[commitment, succession]` is
 * a chain validateChain() accepts, from the old DID to the new one.
 * See docs/spec/identity.md § Successor commitment.
 */

import type { DeepReadonly } from '@haverstack/core';
import type { Delegation } from './delegation.js';
import { SUCCEED_COMMAND } from './haverstack.js';
import { issueDelegation, type DelegationSigner } from './issue.js';

export type SuccessorCommitmentOptions = {
  identity: DelegationSigner;
  /** An Ed25519 did:key whose private key is kept offline. Not checked. */
  successorDid: string;
};

/** The identity's delegation to its successor key, which never expires. */
export const issueSuccessorCommitment = ({
  identity,
  successorDid,
}: DeepReadonly<SuccessorCommitmentOptions>): Promise<Delegation> =>
  issueDelegation({
    issuer: identity,
    subject: identity.did,
    audience: successorDid,
    cmd: SUCCEED_COMMAND,
    exp: null,
  });

export type SuccessionOptions = {
  /** The key the identity's commitment names. */
  successor: DelegationSigner;
  identityDid: string;
  newDid: string;
  /** Unix seconds. Defaults to never expiring. */
  exp?: number;
};

/** The successor key's delegation to the DID that succeeds the identity. */
export const issueSuccession = ({
  successor,
  identityDid,
  newDid,
  exp,
}: DeepReadonly<SuccessionOptions>): Promise<Delegation> =>
  issueDelegation({
    issuer: successor,
    subject: identityDid,
    audience: newDid,
    cmd: SUCCEED_COMMAND,
    exp: exp ?? null,
  });
