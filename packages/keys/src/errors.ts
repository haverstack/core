/**
 * Why recovery material was refused. Outside the StackError hierarchy, like
 * core's InvalidDidError: rebuilding a key begins no Stack operation, so
 * there is no wire code or status to carry.
 */
export type RecoveryErrorCode =
  /** A phrase is not SLIP-39: an unknown word, a wrong length or a failed checksum. */
  | 'invalid-phrase'
  /** Fewer phrases than the threshold. */
  | 'too-few-shares'
  /** More phrases than the threshold. SLIP-39 combines exactly that many. */
  | 'too-many-shares'
  /** The phrases do not all come from one split. */
  | 'mixed-shares'
  /** The rebuilt key's did:key is not the expected one. */
  | 'wrong-key'
  /** Not a 32-byte Ed25519 seed, or a key that has none. */
  | 'invalid-seed'
  /** A threshold and share count SLIP-39 does not allow. */
  | 'invalid-split';

export class RecoveryError extends Error {
  readonly code: RecoveryErrorCode;

  constructor(code: RecoveryErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'RecoveryError';
    this.code = code;
  }
}

/** Why a key store refused. Outside the StackError hierarchy for the same reason. */
export type KeyStoreErrorCode =
  /** The store holds no key of that name. */
  | 'no-key'
  /** Something is already stored under the name, whether or not it is a valid key. */
  | 'key-exists'
  /** What the store holds under the name is not an Ed25519 private key. */
  | 'invalid-key';

export class KeyStoreError extends Error {
  readonly code: KeyStoreErrorCode;

  constructor(code: KeyStoreErrorCode, message: string) {
    super(message);
    this.name = 'KeyStoreError';
    this.code = code;
  }
}
