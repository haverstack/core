/**
 * @haverstack/keys
 * -------------------------------------------------------
 * Key custody for the parts a person handles: writing a key down and
 * rebuilding it. Core stores no private key (docs/spec/identity.md); this
 * package is one replaceable answer to where one goes, and what it writes
 * is readable without it (docs/spec/recovery.md).
 */

export { toRecoveryPhrases, fromRecoveryPhrases } from './recovery.js';
export { keypairFromSeed, didFromSeed, seedFromPrivateKey } from './seed.js';
export { RecoveryError } from './errors.js';
export type { RecoveryErrorCode } from './errors.js';
