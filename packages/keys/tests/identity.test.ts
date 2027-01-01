import { describe, expect, expectTypeOf, test } from 'vitest';
import { DelegationRefusedError, Stack } from '@haverstack/core';
import type { ReadonlyRejecters } from '@haverstack/core/testing';
import { MemoryAdapter } from '@haverstack/core/testing';
import { generateDidKeypair, verifyDidSignature } from '@haverstack/core/did';
import { base64urlEncode, didCredentialFromKeypair } from '@haverstack/core/wire';
import {
  RECORD_COMMAND,
  delegationVerifier,
  issueDelegation,
  validateChain,
} from '@haverstack/ucan';
import type { Delegation } from '@haverstack/ucan';
import type * as identityModule from '../src/identity.js';
import {
  createIdentity,
  delegateDevice,
  didFromSeed,
  fromRecoveryPhrases,
  recoverIdentity,
} from '../src/index.js';
import { KeyStoreError } from '../src/store.js';
import type { KeyStore, StoredKey } from '../src/store.js';

class MemoryKeyStore implements KeyStore {
  readonly keys = new Map<string, StoredKey>();

  async create(name: string): Promise<StoredKey> {
    const key = didCredentialFromKeypair(await generateDidKeypair());
    if (this.keys.has(name)) throw new KeyStoreError('key-exists', `"${name}" is taken.`);
    this.keys.set(name, key);
    return key;
  }

  async get(name: string): Promise<StoredKey | null> {
    return this.keys.get(name) ?? null;
  }

  async delete(name: string): Promise<void> {
    this.keys.delete(name);
  }
}

const create = async (shares?: { threshold: number; shares: number }) => {
  const store = new MemoryKeyStore();
  return { store, ...(await createIdentity({ store, deviceName: 'laptop', shares })) };
};
const newDid = async () => (await generateDidKeypair()).did;
const didOf = async (phrases: string[]) => didFromSeed(await fromRecoveryPhrases(phrases));
const bytesOf = (chain: Delegation[]) => chain.map(({ bytes }) => bytes);

describe('createIdentity()', () => {
  test('the commitment is a one-link succession from the identity to the key in the kit', async () => {
    const { did, commitment, recoveryPhrases } = await create();
    expect(recoveryPhrases).toHaveLength(1);
    expect(await delegationVerifier()([commitment.bytes])).toEqual({
      kind: 'succession',
      subjectId: did,
      principalId: await didOf(recoveryPhrases),
      notBefore: null,
      expiresAt: null,
      cids: [commitment.cid],
      issuers: [did],
    });
  });

  test('the identity phrase is a separate 1-of-1 set holding the identity key', async () => {
    const { did, identityPhrases, recoveryPhrases } = await create({ threshold: 2, shares: 3 });
    expect(identityPhrases).toHaveLength(1);
    expect(recoveryPhrases).toHaveLength(3);
    expect(await didOf(identityPhrases)).toBe(did);
  });

  test('the store holds the device key and no other', async () => {
    const { store, did, commitment, device } = await create();
    const held = [...store.keys].map(([name, key]) => [name, key.did]);
    expect(held).toEqual([['laptop', device.credential.did]]);
    expect([did, commitment.aud]).not.toContain(device.credential.did);
  });

  test('the device credential signs with the device key', async () => {
    const { credential } = (await create()).device;
    const payload = new TextEncoder().encode('payload');
    const signature = await credential.sign(payload);
    expect(await verifyDidSignature(credential.did, signature, payload)).toBe(true);
  });

  test('a taken device name is refused, and the stored key stays', async () => {
    const store = new MemoryKeyStore();
    const before = await store.create('laptop');
    await expect(createIdentity({ store, deviceName: 'laptop' })).rejects.toMatchObject({
      name: 'KeyStoreError',
      code: 'key-exists',
    });
    expect([...store.keys]).toEqual([['laptop', before]]);
  });

  test('a refused split leaves no key behind', async () => {
    const store = new MemoryKeyStore();
    await expect(
      createIdentity({ store, deviceName: 'laptop', shares: { threshold: 3, shares: 2 } }),
    ).rejects.toMatchObject({ code: 'invalid-split' });
    expect(store.keys.size).toBe(0);
  });
});

describe('a device delegation', () => {
  test('runs from the identity to the device, for the first device and a later one', async () => {
    const { did, device, identityPhrases } = await create();
    const store = new MemoryKeyStore();
    const later = await delegateDevice({ identityPhrases, store, deviceName: 'phone' });
    for (const { credential, delegation } of [device, later]) {
      expect(await validateChain([delegation])).toMatchObject({
        subject: did,
        audience: credential.did,
        expiresAt: null,
      });
    }
    expect([...store.keys].map(([name, key]) => [name, key.did])).toEqual([
      ['phone', later.credential.did],
    ]);
    expect(later.credential.did).not.toBe(device.credential.did);
  });

  test('a taken device name is refused, and the stored key stays', async () => {
    const { store, did, identityPhrases } = await create();
    const before = [...store.keys];
    await expect(
      delegateDevice({ identityPhrases, store, deviceName: 'laptop', expectedDid: did }),
    ).rejects.toMatchObject({ name: 'KeyStoreError', code: 'key-exists' });
    expect([...store.keys]).toEqual(before);
  });

  test("another key's phrases are refused before the store changes, given the expected DID", async () => {
    const { did, recoveryPhrases } = await create();
    const store = new MemoryKeyStore();
    await expect(
      delegateDevice({
        identityPhrases: recoveryPhrases,
        store,
        deviceName: 'phone',
        expectedDid: did,
      }),
    ).rejects.toMatchObject({ code: 'wrong-key' });
    expect(store.keys.size).toBe(0);
  });

  test('opens a session once the device adds a link naming families', async () => {
    const { did, device } = await create();
    const { credential, delegation } = device;
    const stack = await Stack.open(await MemoryAdapter.open({ ownerEntityId: did }), {
      verifyDelegation: delegationVerifier(),
    });
    const id = 'com.example.test/note@1';
    await stack.defineType({ id, name: 'Note', schema: { text: { kind: 'text' } } });
    const session = (chain: Delegation[]) =>
      stack.asActor({
        subjectId: did,
        principalId: credential.did,
        delegationChain: bytesOf(chain),
      });
    const families = await issueDelegation({
      issuer: credential,
      subject: did,
      audience: credential.did,
      cmd: RECORD_COMMAND,
      pol: [['==', '.baseId', 'com.example.test/note']],
      exp: null,
    });

    await expect(session([delegation]).query({})).rejects.toThrow(DelegationRefusedError);
    const note = await session([delegation, families]).create(id, { text: 'hello' });
    expect(note.createdBy).toEqual({ subjectId: did, principalId: credential.did });
  });
});

describe('recoverIdentity()', () => {
  test('the 1-of-1 kit gives a chain from the old identity to the new DID', async () => {
    const { did, commitment, recoveryPhrases } = await create();
    const to = await newDid();
    const chain = await recoverIdentity({ phrases: recoveryPhrases, commitment, newDid: to });
    expect(chain).toHaveLength(2);
    expect(chain[0]).toEqual(commitment);
    expect(await validateChain(chain)).toMatchObject({
      subject: did,
      audience: to,
      expiresAt: null,
    });
  });

  test('any k of n shares do too, and fewer are refused', async () => {
    const { did, commitment, recoveryPhrases } = await create({ threshold: 2, shares: 3 });
    const [a, b, c] = recoveryPhrases as [string, string, string];
    const to = await newDid();
    for (const phrases of [
      [a, b],
      [c, a],
      [b, c],
    ]) {
      const chain = await recoverIdentity({ phrases, commitment, newDid: to });
      expect(await validateChain(chain)).toMatchObject({ subject: did, audience: to });
    }
    await expect(recoverIdentity({ phrases: [a], commitment, newDid: to })).rejects.toMatchObject({
      code: 'too-few-shares',
    });
  });

  test('exp bounds the succession', async () => {
    const { commitment, recoveryPhrases } = await create();
    const exp = 1_900_000_000;
    const chain = await recoverIdentity({
      phrases: recoveryPhrases,
      commitment,
      newDid: await newDid(),
      exp,
    });
    expect((await validateChain(chain)).expiresAt).toBe(exp);
  });

  test('refuses phrases for any key the commitment does not name, the identity key included', async () => {
    const { commitment, identityPhrases } = await create();
    await expect(
      recoverIdentity({ phrases: identityPhrases, commitment, newDid: await newDid() }),
    ).rejects.toMatchObject({ code: 'wrong-key' });
  });

  test('a stack that recorded the commitment accepts the chain from the new identity', async () => {
    const { did, commitment, recoveryPhrases } = await create({ threshold: 2, shares: 3 });
    const stack = await Stack.open(await MemoryAdapter.open({ ownerEntityId: did }), {
      verifyDelegation: delegationVerifier(),
      ownerProfile: { name: 'Alice', successor: base64urlEncode(commitment.bytes) },
    });
    const to = await newDid();
    const chain = await recoverIdentity({
      phrases: recoveryPhrases.slice(0, 2),
      commitment,
      newDid: to,
    });
    const { content } = await stack.asActor({ subjectId: to }).succeed(bytesOf(chain));
    expect(content).toEqual({ from: did, to, commitment: commitment.cid });
    expect(await stack.getSuccession(did)).toEqual({ from: did, to });
  });
});

test('every identity function accepts readonly arguments', () => {
  expectTypeOf<ReadonlyRejecters<typeof identityModule>>().toEqualTypeOf<never>();
});
