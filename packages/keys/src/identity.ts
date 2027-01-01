/**
 * An identity, from creation to succession
 * -------------------------------------------------------
 * Three keys, each with one job: the identity key is written down and signs
 * delegations to devices, the successor key is written down and signs only a
 * succession, and a device key stays in its store. Every authority between
 * them is a UCAN delegation, and every written-down key a SLIP-39 phrase set.
 * See docs/spec/identity.md § Successor commitment and docs/spec/recovery.md.
 */

import { copy } from '@haverstack/core';
import type { DeepReadonly } from '@haverstack/core';
import { generateDidKeypair } from '@haverstack/core/did';
import type { DidKeypair } from '@haverstack/core/did';
import { didCredentialFromKeypair } from '@haverstack/core/wire';
import type { DidCredential } from '@haverstack/core/wire';
import {
  RECORD_COMMAND,
  issueDelegation,
  issueSuccession,
  issueSuccessorCommitment,
} from '@haverstack/ucan';
import type { Delegation } from '@haverstack/ucan';
import { credentialFromStore } from './key-store.js';
import type { KeyStore } from './key-store.js';
import { fromRecoveryPhrases, toRecoveryPhrases } from './recovery.js';
import { keypairFromSeed, seedFromPrivateKey } from './seed.js';

const WHOLE = { threshold: 1, shares: 1 };

export type DelegatedDevice = {
  /** Signs with the device key, which stays in the store. */
  credential: DidCredential;
  /**
   * The identity's delegation of every record verb to the device. It names no
   * families, so a session's chain needs a further link that does.
   */
  delegation: Delegation;
};

export type CreatedIdentity = {
  did: string;
  /** Names the successor key, as `aud`. Not secret, and a succession needs it. */
  commitment: Delegation;
  device: DelegatedDevice;
  /** The identity key, 1-of-1. */
  identityPhrases: string[];
  /** The successor key: 1-of-1, or the split `shares` asked for. */
  recoveryPhrases: string[];
};

export type CreateIdentityOptions = {
  store: KeyStore;
  /** A name the store already holds is refused with `KeyStoreError` (`key-exists`). */
  deviceName: string;
  /** How to split the successor key. Defaults to 1-of-1. */
  shares?: { threshold: number; shares: number };
};

export type DelegateDeviceOptions = {
  identityPhrases: string[];
  store: KeyStore;
  /** A name the store already holds is refused with `KeyStoreError` (`key-exists`). */
  deviceName: string;
  /** The identity's DID. Without it, another key's phrases are not noticed. */
  expectedDid?: string;
};

export type RecoverIdentityOptions = {
  /** The recovery kit, or exactly as many shares as their threshold. */
  phrases: string[];
  commitment: Delegation;
  newDid: string;
  /** Unix seconds. Defaults to never expiring. */
  exp?: number;
};

const delegateTo = async (
  identity: DidKeypair,
  store: KeyStore,
  deviceName: string,
): Promise<DelegatedDevice> => {
  await store.create(deviceName);
  const credential = await credentialFromStore(store, deviceName);
  const delegation = await issueDelegation({
    issuer: didCredentialFromKeypair(identity),
    subject: identity.did,
    audience: credential.did,
    cmd: RECORD_COMMAND,
    exp: null,
  });
  return { credential, delegation };
};

/**
 * Create an identity whose key is kept offline, commit it to a successor, and
 * delegate to this device. The phrases are returned once and stored nowhere:
 * show them to be written down, then drop them.
 */
export const createIdentity = async ({
  store,
  deviceName,
  shares = WHOLE,
}: DeepReadonly<CreateIdentityOptions>): Promise<CreatedIdentity> => {
  const identity = await generateDidKeypair();
  const successor = await generateDidKeypair();
  const identityPhrases = toRecoveryPhrases(await seedFromPrivateKey(identity.privateKey), WHOLE);
  const recoveryPhrases = toRecoveryPhrases(await seedFromPrivateKey(successor.privateKey), shares);
  const commitment = await issueSuccessorCommitment({
    identity: didCredentialFromKeypair(identity),
    successorDid: successor.did,
  });
  // Last, so that a refused split leaves no key behind to block the retry.
  const device = await delegateTo(identity, store, deviceName);
  return { did: identity.did, commitment, device, identityPhrases, recoveryPhrases };
};

/** Delegate to another device, or to a new key on this one, with the identity key's phrases. */
export const delegateDevice = async ({
  identityPhrases,
  store,
  deviceName,
  expectedDid,
}: DeepReadonly<DelegateDeviceOptions>): Promise<DelegatedDevice> => {
  const seed = await fromRecoveryPhrases(identityPhrases, { expectedDid });
  return delegateTo(await keypairFromSeed(seed), store, deviceName);
};

/**
 * Name the DID that succeeds an identity, signed by the successor key its
 * commitment names. Returns `[commitment, succession]`, which `newDid`
 * presents to `succeed()`. The old identity key is not rebuilt.
 */
export const recoverIdentity = async ({
  phrases,
  commitment,
  newDid,
  exp,
}: DeepReadonly<RecoverIdentityOptions>): Promise<Delegation[]> => {
  const seed = await fromRecoveryPhrases(phrases, { expectedDid: commitment.aud });
  const succession = await issueSuccession({
    successor: didCredentialFromKeypair(await keypairFromSeed(seed)),
    identityDid: commitment.iss,
    newDid,
    exp,
  });
  return [copy(commitment), succession];
};
