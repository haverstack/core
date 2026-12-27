/**
 * @haverstack/keys
 * -------------------------------------------------------
 * Key custody for the parts a person handles: creating an identity, writing
 * its keys down and rebuilding them. Core stores no private key (docs/spec/identity.md); this
 * package is one replaceable answer to where one goes, and what it writes
 * is readable without it (docs/spec/recovery.md). A key that stays on one
 * device goes in a store instead: @haverstack/keys/store.
 */

export { createIdentity, delegateDevice, recoverIdentity } from './identity.js';
export type {
  CreateIdentityOptions,
  CreatedIdentity,
  DelegateDeviceOptions,
  DelegatedDevice,
  RecoverIdentityOptions,
} from './identity.js';
export { toRecoveryPhrases, fromRecoveryPhrases } from './recovery.js';
export { keypairFromSeed, didFromSeed, seedFromPrivateKey } from './seed.js';
export { RecoveryError } from './errors.js';
export type { RecoveryErrorCode } from './errors.js';
