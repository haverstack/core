/**
 * The boundary with the SLIP-39 implementation
 * -------------------------------------------------------
 * The only module that names the library, so replacing it touches nothing
 * else. It speaks SLIP-39 in general, any passphrase and any secret length,
 * which is what lets the official test vectors run through the same code as a
 * recovery. The profile recovery material uses is recovery.ts's to apply.
 */

import { combineMnemonics, generateMnemonics, ShamirError } from 'shamir-mnemonic-ts';
import { RecoveryError } from './errors.js';
import type { RecoveryErrorCode } from './errors.js';

const refusalCode = ({ code, details }: ShamirError): RecoveryErrorCode | null => {
  switch (code) {
    case 'INVALID_WORD':
    case 'MNEMONIC_TOO_SHORT':
    case 'INVALID_MNEMONIC_LENGTH':
    case 'INVALID_CHECKSUM':
    case 'INVALID_PADDING':
    case 'GROUP_THRESHOLD_EXCEEDS_GROUP_COUNT':
      return 'invalid-phrase';
    case 'EMPTY_MNEMONICS':
    case 'INSUFFICIENT_GROUPS':
      return 'too-few-shares';
    case 'WRONG_GROUP_COUNT':
      return 'too-many-shares';
    case 'WRONG_MEMBER_COUNT':
      return Number(details.provided) < Number(details.expected)
        ? 'too-few-shares'
        : 'too-many-shares';
    // Two splits share an identifier once in 32,768, and are then told apart
    // by a clashing share or by the digest of the rebuilt secret.
    case 'PARAMETERS_MISMATCH':
    case 'MIXED_MNEMONIC_SETS':
    case 'CONFLICTING_SHARE':
    case 'SHARE_LENGTH_MISMATCH':
    case 'INVALID_DIGEST':
      return 'mixed-shares';
    case 'INVALID_THRESHOLD':
    case 'INVALID_SHARE_COUNT':
    case 'THRESHOLD_EXCEEDS_SHARE_COUNT':
    case 'TOO_MANY_SHARES':
    case 'MEMBER_THRESHOLD_ONE_NOT_ALLOWED':
      return 'invalid-split';
    default:
      return null;
  }
};

const refusing = <T>(run: () => T): T => {
  try {
    return run();
  } catch (error) {
    const code = error instanceof ShamirError ? refusalCode(error) : null;
    if (code === null) throw error;
    throw new RecoveryError(code, (error as ShamirError).message, { cause: error });
  }
};

/** Split a secret into one group of `shares` phrases, any `threshold` of which rebuild it. */
export const split = (
  secret: Uint8Array,
  threshold: number,
  shares: number,
  passphrase: string,
): string[] => {
  const master = Buffer.from(secret);
  try {
    return refusing(() => generateMnemonics(1, [[threshold, shares]], master, passphrase))[0]!;
  } finally {
    master.fill(0);
  }
};

/** Rebuild the secret a set of phrases holds. */
export const combine = (phrases: Iterable<string>, passphrase: string): Uint8Array => {
  const master = refusing(() => combineMnemonics(phrases, passphrase));
  const secret = Uint8Array.from(master);
  master.fill(0);
  return secret;
};
