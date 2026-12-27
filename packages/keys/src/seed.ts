/**
 * Ed25519 seeds and the keypair forms core uses
 * -------------------------------------------------------
 * A seed is the 32-byte Ed25519 private key of RFC 8032, and everything else
 * about the key follows from it. Core holds a private key as a CryptoKey, so
 * these convert between the two. Web Crypto does the arithmetic and core
 * names the DID.
 */

import { didFromPublicKey, exportDidPrivateKeyJwk } from '@haverstack/core/did';
import type { DidKeypair } from '@haverstack/core/did';
import { base64urlDecode } from '@haverstack/core/wire';
import { RecoveryError } from './errors.js';

const SEED_LENGTH = 32;

/** The PKCS #8 header of an Ed25519 private key (RFC 8410 § 7). The seed follows it. */
const PKCS8_HEADER = [
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20,
];

export const assertSeed = (seed: Uint8Array): void => {
  if (seed.length !== SEED_LENGTH) {
    throw new RecoveryError(
      'invalid-seed',
      `An Ed25519 seed is ${SEED_LENGTH} bytes, not ${seed.length}.`,
    );
  }
};

/** The keypair of an extractable private key, whose public half and DID follow from it. */
export const keypairFromPrivateKey = async (privateKey: CryptoKey): Promise<DidKeypair> => {
  // Web Crypto derives a public key only as the `x` of an exported private one.
  const { kty, crv, x } = await exportDidPrivateKeyJwk(privateKey);
  const publicKey = await crypto.subtle.importKey('jwk', { kty, crv, x }, 'Ed25519', true, [
    'verify',
  ]);
  return { did: await didFromPublicKey(publicKey), publicKey, privateKey };
};

/** The keypair a seed stands for, in the form `generateDidKeypair()` returns. */
export const keypairFromSeed = async (seed: Uint8Array): Promise<DidKeypair> => {
  assertSeed(seed);
  const pkcs8 = Uint8Array.from([...PKCS8_HEADER, ...seed]);
  let privateKey: CryptoKey;
  try {
    privateKey = await crypto.subtle.importKey('pkcs8', pkcs8, 'Ed25519', true, ['sign']);
  } finally {
    pkcs8.fill(0);
  }
  return keypairFromPrivateKey(privateKey);
};

/** The did:key a seed stands for. */
export const didFromSeed = async (seed: Uint8Array): Promise<string> =>
  (await keypairFromSeed(seed)).did;

/**
 * The seed of a private key `generateDidKeypair()` or
 * `importDidPrivateKeyJwk()` returned. The key must be extractable, as
 * those are; Web Crypto refuses to export any other.
 */
export const seedFromPrivateKey = async (privateKey: CryptoKey): Promise<Uint8Array> => {
  const { crv, d } = await exportDidPrivateKeyJwk(privateKey);
  if (crv !== 'Ed25519' || d === undefined) {
    throw new RecoveryError('invalid-seed', 'Not an Ed25519 private key.');
  }
  return base64urlDecode(d);
};
