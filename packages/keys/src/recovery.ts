/**
 * Recovery phrases
 * -------------------------------------------------------
 * A key a person writes down is a SLIP-39 phrase set with an empty
 * passphrase, holding the key's Ed25519 seed. See docs/spec/recovery.md.
 */

import type { DeepReadonly } from '@haverstack/core';
import { RecoveryError } from './errors.js';
import { assertSeed, didFromSeed } from './seed.js';
import { combine, split } from './slip39.js';

const PASSPHRASE = '';

/**
 * Write a seed as `shares` phrases, any `threshold` of which rebuild it.
 * 1-of-1 is a single phrase holding the whole key. Each call is a separate
 * split, and phrases from two splits never combine, even of the same seed.
 */
export const toRecoveryPhrases = (
  seed: Uint8Array,
  { threshold, shares }: DeepReadonly<{ threshold: number; shares: number }>,
): string[] => {
  assertSeed(seed);
  return split(seed, threshold, shares, PASSPHRASE);
};

/**
 * Rebuild a seed from exactly as many phrases as its threshold. Pass
 * `expectedDid` whenever it is known: SLIP-39 can't tell that a passphrase
 * was used, or which key a set holds, and only the DID can.
 */
export const fromRecoveryPhrases = async (
  phrases: DeepReadonly<string[]>,
  { expectedDid }: DeepReadonly<{ expectedDid?: string }> = {},
): Promise<Uint8Array> => {
  const seed = combine(phrases, PASSPHRASE);
  assertSeed(seed);
  if (expectedDid !== undefined) {
    const did = await didFromSeed(seed);
    if (did !== expectedDid) {
      throw new RecoveryError('wrong-key', `The phrases rebuild ${did}, not ${expectedDid}.`);
    }
  }
  return seed;
};
