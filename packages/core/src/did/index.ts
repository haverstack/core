/**
 * @haverstack/core/did
 * -------------------------------------------------------
 * Key generation, custody and signing for did:key — the mandatory-floor
 * DID method (see docs/spec/identity.md). Audience: apps at first-run
 * keygen and key custody, and protocol implementers verifying signatures.
 */

export { InvalidDidError, generateDidKeypair, verifyDidSignature } from './did.js';
export type { DidKeypair } from './did.js';

// For a caller holding a public key it didn't get from generateDidKeypair(),
// such as @haverstack/keys rebuilding one from a seed.
export { didFromPublicKey } from './did.js';

// No in-repo caller: a server validates its configured owner DID with this
// at startup.
export { isValidDid } from './did.js';

// No in-repo caller: it exists for callers needing the did:key narrowing
// isValidDid()'s docstring points to — rejecting a method
// verifyDidSignature() cannot verify, without attempting one.
export { isValidDidKey } from './did.js';

// The key-custody journey root README.md § Key custody documents:
// exportDidPrivateKeyJwk() -> store -> importDidPrivateKeyJwk() ->
// signWithDid(). @haverstack/keys/node follows it for device keys.
export { signWithDid, exportDidPrivateKeyJwk, importDidPrivateKeyJwk } from './did.js';
