import { createDecipheriv, createHash } from 'node:crypto';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { StackBadRequestError, StackValidationError } from '../src/errors.js';
import { generateId } from '../src/id.js';
import {
  SEALED_SCHEMA,
  SealedContentError,
  generateSealingKeyBytes,
  isSealedType,
  openContent,
  sealContent,
  sealingKeyFromBytes,
  sealingKeyId,
} from '../src/seal.js';
import type { SealedContentErrorCode, SealingKey } from '../src/seal.js';
import { Stack } from '../src/stack/stack.js';
import { MemoryAdapter } from '../src/testing.js';
import { typeHandle } from '../src/type-handle.js';

const Note = typeHandle({
  id: 'com.example.club/note@1',
  name: 'Note',
  schema: { text: { kind: 'text', required: true }, mood: { kind: 'string' } },
});
const SealedNote = typeHandle({
  id: 'com.example.club/sealed-note@1',
  name: 'Sealed note',
  schema: SEALED_SCHEMA,
});

// Key 00 01 .. 1f, record 0123456789ab.
const SAVED =
  'eyJhbGciOiJkaXIiLCJlbmMiOiJBMjU2R0NNIiwia2lkIjoiV3FqUFBSdkFQOG9ZYkFxQ3dNRXJoelRnLVF1YXotdkx4X2NlZjA3eWhPcyJ9..AAECAwQFBgcICQoL.PCCkfqaKsH_EJbWxk9lJX7DisgLHQ2YdWkXJp2kQcNdIdIzGjaJ99VrBB4zl90RdwDoM-Dj5zbVL8mooOs_XjZ9Ssh-9pQRbZ3beC5f7LNIa-agUEwdxFYA.1iLcqdHYwn9hSq_FPmDiaQ';

let bytes: Uint8Array;
let key: SealingKey;
let recordId: string;

beforeEach(async () => {
  bytes = generateSealingKeyBytes();
  key = await sealingKeyFromBytes(bytes);
  recordId = generateId();
});

const seal = (text: string, sealingKey = key) =>
  sealContent(sealingKey, { recordId, type: Note, content: { text } });

const refusal = async (run: Promise<unknown>): Promise<SealedContentErrorCode> => {
  const error = await run.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SealedContentError);
  return (error as SealedContentError).code;
};

describe('the format', () => {
  test('is a JWE any implementation opens with the key alone', async () => {
    const { sealed } = await seal('héllo');
    const [header, encryptedKey, iv, ciphertext, tag] = sealed.split('.') as [
      string,
      string,
      string,
      string,
      string,
    ];
    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({
      alg: 'dir',
      enc: 'A256GCM',
      kid: key.keyId,
    });
    expect(encryptedKey).toBe('');

    const decipher = createDecipheriv('aes-256-gcm', bytes, Buffer.from(iv, 'base64url'));
    decipher.setAAD(Buffer.from(header, 'ascii'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    const plaintext = decipher.update(ciphertext, 'base64url', 'utf8') + decipher.final('utf8');
    expect(JSON.parse(plaintext)).toEqual({
      recordId,
      typeId: Note.id,
      content: { text: 'héllo' },
    });
  });

  // A stored Record outlives the code that sealed it, so this literal never changes.
  test('content sealed at this format stays readable', async () => {
    const fixed = await sealingKeyFromBytes(Uint8Array.from({ length: 32 }, (_, i) => i));
    expect(
      await openContent([fixed], { recordId: '0123456789ab', content: { sealed: SAVED } }),
    ).toEqual({ typeId: Note.id, content: { text: 'saved' } });
  });

  test('a key id is the RFC 7638 thumbprint of the key', async () => {
    const jwk = `{"k":"${Buffer.from(bytes).toString('base64url')}","kty":"oct"}`;
    expect(await sealingKeyId(bytes)).toBe(createHash('sha256').update(jwk).digest('base64url'));
  });

  test('sealing the same content twice gives different ciphertext', async () => {
    expect(await seal('same')).not.toEqual(await seal('same'));
  });

  test('a key is 32 bytes', async () => {
    await expect(sealingKeyFromBytes(new Uint8Array(16))).rejects.toThrow(RangeError);
  });
});

describe('validation before sealing', () => {
  test('content its Type refuses is never encrypted', async () => {
    const encrypt = vi.fn(key.encrypt);
    const content = { text: 7 } as unknown as { text: string };
    await expect(
      sealContent({ ...key, encrypt }, { recordId, type: Note, content }),
    ).rejects.toThrow(StackValidationError);
    expect(encrypt).not.toHaveBeenCalled();
  });

  test('an absent field is left out, as a create leaves it out', async () => {
    const content = await sealContent(key, {
      recordId,
      type: Note,
      content: { text: 'a', mood: undefined },
    });
    expect((await openContent([key], { recordId, content })).content).toEqual({ text: 'a' });
  });

  test('a malformed record id is refused', async () => {
    await expect(
      sealContent(key, { recordId: '', type: Note, content: { text: 'a' } }),
    ).rejects.toThrow(StackBadRequestError);
  });
});

describe('opening', () => {
  test('picks the key the content names', async () => {
    const older = await sealingKeyFromBytes(generateSealingKeyBytes());
    const content = await seal('under the old key', older);
    const opened = await openContent([key, older], { recordId, content });
    expect(opened).toEqual({ typeId: Note.id, content: { text: 'under the old key' } });
  });

  test('without the key it names', async () => {
    const other = await sealingKeyFromBytes(generateSealingKeyBytes());
    const content = await seal('a');
    expect(await refusal(openContent([other], { recordId, content }))).toBe('unknown-key');
    expect(await refusal(openContent([], { recordId, content }))).toBe('unknown-key');
  });

  test("another Record's content", async () => {
    const content = await seal('a');
    expect(await refusal(openContent([key], { recordId: generateId(), content }))).toBe(
      'wrong-record',
    );
  });

  test.each([
    ['header', 0],
    ['nonce', 2],
    ['ciphertext', 3],
    ['tag', 4],
  ])('content whose %s was altered', async (_name, index) => {
    const parts = (await seal('a')).sealed.split('.');
    if (index === 0) {
      // Same members in another order: valid JSON, different authenticated bytes.
      const header = JSON.stringify({ kid: key.keyId, enc: 'A256GCM', alg: 'dir' });
      parts[0] = Buffer.from(header).toString('base64url');
    } else {
      const raw = Buffer.from(parts[index]!, 'base64url');
      raw[0]! ^= 1;
      parts[index] = raw.toString('base64url');
    }
    const content = { sealed: parts.join('.') };
    expect(await refusal(openContent([key], { recordId, content }))).toBe('not-authentic');
  });

  test('content that is not in the format', async () => {
    const [, ...rest] = (await seal('a')).sealed.split('.');
    const withHeader = (header: unknown) =>
      [Buffer.from(JSON.stringify(header)).toString('base64url'), ...rest].join('.');
    const good = { alg: 'dir', enc: 'A256GCM', kid: key.keyId };
    for (const sealed of [
      undefined,
      7,
      '',
      'a.b.c',
      '!.....',
      withHeader(null),
      withHeader({ ...good, alg: 'A256KW' }),
      withHeader({ ...good, enc: 'A128GCM' }),
      withHeader({ ...good, crit: ['exp'] }),
      withHeader({ alg: 'dir', enc: 'A256GCM' }),
    ]) {
      expect(await refusal(openContent([key], { recordId, content: { sealed } }))).toBe(
        'malformed',
      );
    }
  });

  test('a plaintext that is not in the format', async () => {
    for (const plaintext of [
      'not JSON',
      'null',
      '[]',
      JSON.stringify({ typeId: Note.id, content: {} }),
      JSON.stringify({ recordId, content: {} }),
      JSON.stringify({ recordId, typeId: Note.id }),
      JSON.stringify({ recordId, typeId: Note.id, content: [] }),
    ]) {
      // A key-holder's faulty client: it encrypts correctly, around the wrong thing.
      const faulty: SealingKey = {
        ...key,
        encrypt: (_plaintext, params) => key.encrypt(new TextEncoder().encode(plaintext), params),
      };
      const content = await seal('a', faulty);
      expect(await refusal(openContent([key], { recordId, content }))).toBe('malformed');
    }
  });

  test('a custody failure is reported as itself', async () => {
    const locked = { ...key, decrypt: () => Promise.reject(new Error('Keychain is locked')) };
    const content = await seal('a');
    await expect(openContent([locked], { recordId, content })).rejects.toThrow(
      'Keychain is locked',
    );
  });
});

describe('in a stack', () => {
  let stack: Stack;

  beforeEach(async () => {
    stack = await Stack.open(await MemoryAdapter.open({ ownerEntityId: 'did:key:owner' }));
    await stack.defineType(Note);
    await stack.defineType(SealedNote);
  });

  test('a sealed Type is recognized from its schema', async () => {
    const types = await stack.listTypes();
    expect(types.filter(isSealedType).map(({ id }) => id)).toEqual([SealedNote.id]);
  });

  test('a sealed Record is created, edited, read in history and restored as any other', async () => {
    const first = await seal('first');
    const created = await stack.create(SealedNote.id, first, { id: recordId });
    expect(JSON.stringify(created)).not.toContain('first');

    const edited = await stack.patchContent(recordId, await seal('second'), {
      ifVersion: created.version,
    });
    const open = (content: Record<string, unknown>) => openContent([key], { recordId, content });
    expect((await open(edited.content)).content).toEqual({ text: 'second' });

    const snapshot = await stack.getVersion(recordId, 1);
    expect((await open(snapshot!.content)).content).toEqual({ text: 'first' });
    const restored = await stack.restoreVersion(recordId, 1);
    expect((await open(restored.content)).content).toEqual({ text: 'first' });
  });

  test('plaintext is refused by a sealed Type', async () => {
    await expect(stack.create(SealedNote.id, { text: 'oops' })).rejects.toThrow(
      StackValidationError,
    );
  });
});
