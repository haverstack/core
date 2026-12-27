import { describe, test, expect } from 'vitest';
import {
  exportDidPrivateKeyJwk,
  generateDidKeypair,
  importDidPrivateKeyJwk,
  signWithDid,
  verifyDidSignature,
} from '@haverstack/core/did';
import { RecoveryError, didFromSeed, keypairFromSeed, seedFromPrivateKey } from '../src/index.js';

const payload = new TextEncoder().encode('payload');

describe('seeds', () => {
  test("a seed's keypair carries the seed's DID and signs as it", async () => {
    const seed = crypto.getRandomValues(new Uint8Array(32));
    const { did, privateKey, publicKey } = await keypairFromSeed(seed);
    expect(did).toBe(await didFromSeed(seed));
    const signature = await signWithDid(privateKey, payload);
    expect(await verifyDidSignature(did, signature, payload)).toBe(true);
    expect(
      await crypto.subtle.verify('Ed25519', publicKey, Uint8Array.from(signature), payload),
    ).toBe(true);
  });

  test('RFC 8032 test 1: the seed is the standard private key', async () => {
    const seed = Buffer.from(
      '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60',
      'hex',
    );
    const { publicKey } = await keypairFromSeed(seed);
    expect(Buffer.from(await crypto.subtle.exportKey('raw', publicKey)).toString('hex')).toBe(
      'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a',
    );
  });

  test('a keypair core generated survives the trip through its seed', async () => {
    const { did, privateKey } = await generateDidKeypair();
    const seed = await seedFromPrivateKey(privateKey);
    expect(seed).toHaveLength(32);
    expect(await didFromSeed(seed)).toBe(did);
  });

  test("a seed's private key persists through core's JWK helpers", async () => {
    const seed = crypto.getRandomValues(new Uint8Array(32));
    const { privateKey } = await keypairFromSeed(seed);
    const restored = await importDidPrivateKeyJwk(await exportDidPrivateKeyJwk(privateKey));
    expect(await seedFromPrivateKey(restored)).toEqual(seed);
  });

  test('a seed of another length, and a key with no seed, are refused', async () => {
    await expect(keypairFromSeed(new Uint8Array(31))).rejects.toThrow(RecoveryError);
    const { publicKey } = await generateDidKeypair();
    await expect(seedFromPrivateKey(publicKey)).rejects.toThrow(RecoveryError);
  });
});
